/**
 * Hybrid curriculum retrieval + reranking.
 *
 * Three independent signals are fused before the evidence reaches Gemini:
 *  1. Semantic  — Vectorize (bge-m3) cosine scores.
 *  2. Keyword   — BM25 over the loaded subject sources (markdown lessons,
 *                 CSV lesson titles, Vectorize chunk text) with Arabic
 *                 normalization and fuzzy (one-edit) token matching.
 *  3. Rank fuse — Reciprocal Rank Fusion of the two rankings.
 *
 * The reranker then boosts exact-phrase hits, lesson-title matches and the
 * lesson locked for this chat, and drops failed-OCR placeholder chunks.
 * Every evidence item keeps its source file, lesson title and page number.
 */
import type { LessonCatalogItem } from '../types';
import type { LoadedSubjectBundle } from './curriculum';
import type { RetrievedVectorChunk } from './vectorize';
import { isOcrPlaceholderText } from './vectorize';
import { expandStudentQuery, normalizeText, scoreTextMatch, tokenMatches } from '../utils/arabic';

export interface EvidenceItem {
  id: string;
  kind: 'vector' | 'lesson' | 'csv' | 'chapter';
  text: string;
  source: string;
  lessonTitle: string;
  page?: number;
  imagePath?: string;
  semanticScore: number;
  keywordScore: number;
  finalScore: number;
}

interface Candidate {
  id: string;
  kind: EvidenceItem['kind'];
  text: string;
  source: string;
  lessonTitle: string;
  page?: number;
  imagePath?: string;
  semantic: number;
  keyword: number;
}

const RRF_K = 60;

function tokenizeLoose(text: string): string[] {
  return normalizeText(text)
    .split(' ')
    .filter((t) => t.length >= 2);
}

/** BM25 (k1=1.4, b=0.75) with fuzzy fallback for misspelled tokens. */
export function bm25Scores(queryTokens: string[], docs: string[]): number[] {
  if (!docs.length) return [];
  const k1 = 1.4;
  const b = 0.75;
  const tokenized = docs.map(tokenizeLoose);
  const avgdl = tokenized.reduce((n, t) => n + t.length, 0) / Math.max(1, tokenized.length);
  const df = new Map<string, number>();
  for (const toks of tokenized) {
    for (const t of new Set(toks)) df.set(t, (df.get(t) || 0) + 1);
  }
  const N = docs.length;

  return tokenized.map((toks) => {
    const tf = new Map<string, number>();
    for (const t of toks) tf.set(t, (tf.get(t) || 0) + 1);
    const dl = Math.max(1, toks.length);
    let score = 0;
    for (const q of queryTokens) {
      let f = tf.get(q) || 0;
      if (!f) {
        for (const [t, n] of tf) {
          if (tokenMatches(t, q)) {
            f = n;
            break;
          }
        }
      }
      if (!f) continue;
      const n = df.get(q) || 1;
      const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
      score += (idf * f * (k1 + 1)) / (f + k1 * (1 - b + (b * dl) / Math.max(1, avgdl)));
    }
    return score;
  });
}

/** Reciprocal Rank Fusion of ranked id lists. */
export function rrfScores(rankings: string[][], k = RRF_K): Map<string, number> {
  const out = new Map<string, number>();
  for (const ranking of rankings) {
    ranking.forEach((id, rank) => {
      out.set(id, (out.get(id) || 0) + 1 / (k + rank + 1));
    });
  }
  return out;
}

function maxOf(values: number[]): number {
  return values.reduce((m, v) => (v > m ? v : m), 0) || 1;
}

// A page must come from a unique catalogue mapping. A similarity score
// only ranks text, it cannot establish provenance.
const lookupCache = new WeakMap<object,Map<string,LessonCatalogItem|null>>();
function matchCatalog(bundle: LoadedSubjectBundle | null, title: string) {
  const catalog = bundle?.pack.lessonCatalog || [];
  const hint = normalizeText(title);
  if (!hint) return;
  const key=bundle?.pack.lessonCatalog;
  let cache=key && lookupCache.get(key);
  if(!cache && key){cache=new Map();lookupCache.set(key,cache);}
  if(cache?.has(hint)) return cache.get(hint) || undefined;
  const exact = catalog.filter(item=> normalizeText(item.lessonPageName)===hint);
  if (exact.length===1) { cache?.set(hint,exact[0]); return exact[0]; }
  const page = /^(?:درس )?(?:صفحه|صفحة|pdf|page)\s*(\d+)$/.exec(hint);
  const hits = catalog.filter(item=>page ? item.sourcePages?.includes(Number(page[1])) || item.sourcePdfPage===Number(page[1])
    : normalizeText(item.lessonPageName.split('/').pop() || '')===hint);
  cache?.set(hint,hits.length===1?hits[0]:null);
  if (hits.length===1) return hits[0];
}

export function substantive(s: string) {
  const prose = s.replace(/!\[[^\]]*\]\([^)]*\)|https?:\/\/\S+|`?imgs\/\S+|رقم الصفحة في المصدر:\s*\d+/g,'').trim();
  return !isOcrPlaceholderText(s) && (prose.match(/[\p{L}\p{N}]/gu)?.length || 0) >= 8;
}

/**
 * Build the reranked evidence set for one pupil turn.
 * Falls back to whatever source is available when a layer is missing.
 */
export function buildRerankedEvidence(options: {
  query: string;
  vectorChunks?: RetrievedVectorChunk[] | null;
  bundle: LoadedSubjectBundle | null;
  lessonIndex?: number;
  topK?: number;
}): EvidenceItem[] {
  const { query, vectorChunks, bundle, lessonIndex } = options;
  const topK = options.topK ?? 6;
  const q = expandStudentQuery(query);
  const catalog = bundle?.pack.lessonCatalog ?? [];
  const selected = catalog.find(l=>l.index===lessonIndex);
  if (lessonIndex && !selected) return [];
  const candidates: Candidate[] = [];
  const lockedBodies: {text:string,page?:number}[] = [];
  const source = bundle?.entry.r2Key || '';
  const pageOf = (item?: typeof selected) => item?.sourcePages && item.sourcePages.length>1 ? undefined : item?.sourcePdfPage;

  const allowedPages = new Set(selected?.sourcePages?.length ? selected.sourcePages : selected?.sourcePdfPage?[selected.sourcePdfPage]:[]);
  const chapterNames = new Set([
    selected?.chapter, selected?.lessonPageName.split('|')[0].trim(), selected?.lessonPageName.split(':')[0].trim()
  ].filter((s):s is string=>!!s).map(normalizeText));
  for (const [i,chunk] of (bundle?.markdownChunks || []).entries()) {
    if(selected?.sourceMarkdown && chunk.file!==selected.sourceMarkdown) continue;
    const hit = chunk.page && selected ? (allowedPages.has(chunk.page) ? selected : undefined) :
      chunk.chapter && selected ? (chapterNames.has(normalizeText(chunk.title)) ||
        chapterNames.has(normalizeText(chunk.title.replace(/^الفصل\s+[^:]+:\s*/,''))) ? selected : undefined) :
      matchCatalog(bundle,chunk.title);
    if ((selected && hit !== selected) || !substantive(chunk.body)) continue;
    const section = chunk.body.split(/\n(?=##\s)/)[0];
    const page = chunk.chapter ? undefined : chunk.page ?? pageOf(hit);
    if (!chunk.chapter) lockedBodies.push({text:section.replace(/\r\n/g,'\n').normalize('NFKC'),page});
    const parts = section.match(/[\s\S]{1,1500}/g) || [];
    for (const [part,body] of parts.entries()) {
      if (!substantive(body)) continue;
      candidates.push({id:'m:'+i+':'+part,kind:chunk.chapter?'chapter':'lesson',text:body, source,
        lessonTitle:hit?.lessonPageName || chunk.title, page,imagePath:hit?.imagePath,semantic:0,keyword:0});
    }
  }
  if (selected && !lockedBodies.length && substantive(selected.lessonBodyText || '')) {
    lockedBodies.push({text:selected.lessonBodyText!,page:pageOf(selected)});
    candidates.push({id:'l:'+selected.index,kind:'lesson',text:selected.lessonBodyText!,source,
      lessonTitle:selected.lessonPageName,page:pageOf(selected),imagePath:selected.imagePath,semantic:0,keyword:0});
  }
  for (const chunk of (vectorChunks || []).slice(0,20)) {
    if (!bundle || (selected?.sourceMarkdown && !chunk.filePath.endsWith('/'+selected.sourceMarkdown)) || chunk.subjectPath!==bundle.entry.subjectPath || /\.csv$/i.test(chunk.filePath) ||
        !chunk.filePath.startsWith(source.replace(/\/+$/,'')+'/') || !substantive(chunk.text)) continue;
    const body=lockedBodies.find(b=>b.text.includes(chunk.text.trim().replace(/\r\n/g,'\n').normalize('NFKC')));
    if (selected && !body) continue;
    candidates.push({id:'v:'+chunk.id,kind:'vector',text:chunk.text,source:chunk.filePath,
      lessonTitle:selected?.lessonPageName || chunk.subject, page:body?.page,
      imagePath:selected?.imagePath,semantic:Number(chunk.score)||0,keyword:0});
  }
  // Titles and image paths are locators only. They never count as prose.
  for (const item of selected ? [selected] : catalog) {
    if (!item.imagePath) continue;
    candidates.push({id:'c:'+item.index,kind:'csv',text:item.lessonPageName,source,
      lessonTitle:item.lessonPageName,page:item.imagePage || pageOf(item),imagePath:item.imagePath,semantic:0,keyword:0});
  }

  if (!candidates.length) return [];

  const keyword = bm25Scores(q.tokens.slice(0,48), candidates.map((c) => c.text));
  keyword.forEach((s, i) => {
    candidates[i].keyword = s + (selected && candidates[i].kind === 'lesson' ? 0.25 : 0);
  });

  const semanticRanking = [...candidates]
    .filter((c) => c.semantic > 0)
    .sort((a, b) => b.semantic - a.semantic)
    .map((c) => c.id);
  const keywordRanking = [...candidates]
    .filter((c) => c.keyword > 0)
    .sort((a, b) => b.keyword - a.keyword)
    .map((c) => c.id);
  const rrf = rrfScores([semanticRanking, keywordRanking]);

  const semMax = maxOf(candidates.map((c) => c.semantic));
  const kwMax = maxOf(candidates.map((c) => c.keyword));
  const rrfMax = maxOf([...rrf.values()]);
  const needle = normalizeText(q.canonical);

  const scored = candidates
    .filter((c) => c.semantic > 0 || c.keyword > 0 || Boolean(selected))
    .map((c) => {
      const semN = c.semantic / semMax;
      const kwN = c.keyword / kwMax;
      const rrfN = (rrf.get(c.id) || 0) / rrfMax;

      let boost = 0;
      if (needle && normalizeText(c.text).includes(needle)) boost += 0.15;
      const titleScore = scoreTextMatch(q.canonical, c.lessonTitle);
      boost += Math.min(0.1, titleScore / 50);
      if (typeof lessonIndex === 'number' && lessonIndex > 0 && c.kind === 'csv') {
        const idx = Number(c.id.slice(2));
        if (idx === lessonIndex) boost += 0.1;
      }
      if (selected && c.kind==='chapter') boost += .05;
      if (selected && c.kind==='lesson' && c.page) boost += .12;
      const penalty = isOcrPlaceholderText(c.text) ? 1 : 0;

      const item: EvidenceItem = {
        id: c.id,
        kind: c.kind,
        text: c.text,
        source: c.source,
        lessonTitle: c.lessonTitle,
        page: c.page,
        imagePath: c.imagePath,
        semanticScore: Number(c.semantic.toFixed(4)),
        keywordScore: Number(c.keyword.toFixed(4)),
        finalScore: Number((0.45 * semN + 0.35 * kwN + 0.2 * rrfN + boost - penalty).toFixed(4)),
      };
      return item;
    })
    .filter((c) => c.finalScore > 0)
    .sort((a, b) => b.finalScore - a.finalScore);

  /* Deduplicate near-identical text and cap per book source. */
  const seen = new Set<string>();
  const perSource = new Map<string, number>();
  const out: EvidenceItem[] = [];
  for (const item of scored) {
    const fingerprint = item.text.normalize('NFKC').replace(/\s+/g,' ').trim().slice(0, 200);
    if (!fingerprint || seen.has(fingerprint)) continue;
    const sourceCount = perSource.get(item.source) || 0;
    if (sourceCount >= (selected ? topK : 3)) continue;
    seen.add(fingerprint);
    perSource.set(item.source, sourceCount + 1);
    out.push(item);
    if (out.length >= topK) break;
  }
  return out;
}

/** Confidence label for the evidence set (used by the prompt coverage rules). */
export function evidenceConfidence(evidence: EvidenceItem[]): 'strong' | 'partial' | 'weak' {
  evidence = evidence.filter(e => e.kind !== 'chapter' && e.kind !== 'csv' && substantive(e.text));
  if (!evidence.length) return 'weak';
  const best = evidence[0].finalScore;
  if (best >= 0.75 && evidence.length >= 2) return 'strong';
  if (best >= 0.45) return 'partial';
  return 'weak';
}
