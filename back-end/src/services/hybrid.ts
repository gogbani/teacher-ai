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
import type { LoadedSubjectBundle } from './curriculum';
import type { RetrievedVectorChunk } from './vectorize';
import { isOcrPlaceholderText } from './vectorize';
import { expandStudentQuery, normalizeText, scoreTextMatch, tokenMatches } from '../utils/arabic';

export interface EvidenceItem {
  id: string;
  kind: 'vector' | 'lesson' | 'csv';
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

/** Resolve the CSV catalogue row that best explains a piece of text. */
function matchCatalog(
  bundle: LoadedSubjectBundle | null,
  text: string,
  titleHint?: string,
): { title: string; page?: number; imagePath?: string } | null {
  const catalog = bundle?.pack.lessonCatalog || [];
  if (!catalog.length) return null;
  const hint = normalizeText(titleHint || '');
  if (hint) {
    const exact = catalog.find((c) => normalizeText(c.lessonPageName) === hint);
    if (exact) {
      return {
        title: exact.lessonPageName,
        page: exact.sourcePdfPage,
        imagePath: exact.imagePath,
      };
    }
    /* Titles such as "درس صفحة 12" carry the page number directly: use it
       instead of guessing from text similarity. */
    const pageMatch = hint.match(/صفحه\s*(\d+)|pdf\s*(\d+)/);
    const pageNum = pageMatch ? Number(pageMatch[1] || pageMatch[2]) : 0;
    if (pageNum > 0) {
      const byPage = catalog.find((c) => Number(c.sourcePdfPage) === pageNum);
      if (byPage) {
        return {
          title: byPage.lessonPageName,
          page: byPage.sourcePdfPage,
          imagePath: byPage.imagePath,
        };
      }
    }
  }
  let best: { item: (typeof catalog)[number]; score: number } | null = null;
  const sample = text.slice(0, 1500);
  for (const item of catalog) {
    const s = scoreTextMatch(item.lessonPageName, sample);
    if (s > 0.6 && (!best || s > best.score)) best = { item, score: s };
  }
  return best
    ? {
        title: best.item.lessonPageName,
        page: best.item.sourcePdfPage,
        imagePath: best.item.imagePath,
      }
    : null;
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
  if (!q.tokens.length && !(vectorChunks || []).length) return [];

  const candidates: Candidate[] = [];

  for (const [i, chunk] of (vectorChunks || []).entries()) {
    const hit = matchCatalog(bundle, chunk.text, chunk.subject);
    candidates.push({
      id: `v:${chunk.id}`,
      kind: 'vector',
      text: chunk.text,
      source: chunk.filePath || chunk.source,
      lessonTitle: hit?.title || chunk.subject || '',
      page: hit?.page,
      imagePath: hit?.imagePath,
      semantic: Number(chunk.score) || 0,
    });
    if (i >= 20) break;
  }

  for (const chunk of bundle?.markdownChunks || []) {
    const hit = matchCatalog(bundle, chunk.body, chunk.title);
    candidates.push({
      id: `m:${chunk.index}`,
      kind: 'lesson',
      text: `${chunk.title}\n${chunk.body.slice(0, 2200)}`,
      source: bundle?.entry.r2Key || '',
      lessonTitle: hit?.title || chunk.title,
      page: hit?.page,
      imagePath: hit?.imagePath,
      semantic: 0,
    });
  }

  for (const item of (bundle?.pack.lessonCatalog || []).slice(0, 200)) {
    candidates.push({
      id: `c:${item.index}`,
      kind: 'csv',
      text: item.lessonPageName,
      source: bundle?.entry.r2Key || '',
      lessonTitle: item.lessonPageName,
      page: item.sourcePdfPage,
      imagePath: item.imagePath,
      semantic: 0,
    });
  }

  if (!candidates.length) return [];

  const keyword = bm25Scores(q.tokens, candidates.map((c) => c.text));
  keyword.forEach((s, i) => {
    candidates[i].keyword = s;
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
    .filter((c) => c.semantic > 0 || c.keyword > 0)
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
        if (Math.abs(idx - lessonIndex) <= 1) boost += 0.1;
      }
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
    const fingerprint = normalizeText(item.text).slice(0, 140);
    if (!fingerprint || seen.has(fingerprint)) continue;
    const sourceCount = perSource.get(item.source) || 0;
    if (sourceCount >= 3) continue;
    seen.add(fingerprint);
    perSource.set(item.source, sourceCount + 1);
    out.push(item);
    if (out.length >= topK) break;
  }
  return out;
}

/** Confidence label for the evidence set (used by the prompt coverage rules). */
export function evidenceConfidence(evidence: EvidenceItem[]): 'strong' | 'partial' | 'weak' {
  if (!evidence.length) return 'weak';
  const best = evidence[0].finalScore;
  if (best >= 0.75 && evidence.length >= 2) return 'strong';
  if (best >= 0.45) return 'partial';
  return 'weak';
}
