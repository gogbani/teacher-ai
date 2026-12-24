/**
 * Cloudflare Vectorize RAG over the R2 `lessons` course tree.
 *
 * Live index: `lessons` (1024-d cosine, @cf/baai/bge-m3).
 * Metadata on each vector: grade, subject, source, type, chunk, lines, preview.
 * Full passage text is rehydrated from the R2 source object using `lines`.
 *
 * Embedding model: @cf/baai/bge-m3 (1024 dims, cosine, multilingual/Arabic) —
 * must match the Vectorize index dimensions. Never use English-only models
 * (e.g. bge-base-en-v1.5) for Arabic curriculum.
 */
import { retiredSource } from './editions';
import type { Env } from '../types';
import { lockForR2GradeFolder, normalizeText, r2GradeFolderForLock } from '../utils/arabic';
import {
  consumeIndexHistory,
  getIndexState,
  latestIndexHistory,
  restoreIndexState,
  saveIndexedFile,
} from './db';

export const EMBEDDING_MODEL = '@cf/baai/bge-m3';
export const EMBEDDING_DIMS = 1024;
export const VECTORIZE_TOP_K = 8;
/** Chat treats hits below this cosine score as a miss → real R2 retrieval. */
export const VECTORIZE_MIN_SCORE = 0.3;
const CHUNK_CHARS = 900;
const CHUNK_OVERLAP = 120;
const UPSERT_BATCH = 40;
const ARABIC_RE = /[\u0600-\u06FF]/;
/** D1 rows stay small: snapshots above this are not stored for rollback. */
const MAX_SNAPSHOT_BYTES = 1_750_000;

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export interface CurriculumChunkMeta {
  grade: string;
  subject: string;
  source: string;
  type: string;
  chunk: number;
  lines: string;
  preview: string;
  /** Compatibility aliases used by older prompt code. */
  stage?: string;
  className?: string;
  subjectPath?: string;
  filePath?: string;
  chunkIndex?: number;
  kind?: string;
  text?: string;
}

export interface RetrievedVectorChunk {
  id: string;
  score: number;
  text: string;
  subjectPath: string;
  filePath: string;
  stage: string;
  className: string;
  subject: string;
  chunkIndex: number;
  kind: string;
  grade: string;
  source: string;
  lines: string;
}

/* Repeated questions (same subject + wording) reuse the Vectorize result. */
const VECTOR_QUERY_CACHE_TTL_MS = 5 * 60 * 1000;
const VECTOR_QUERY_CACHE_MAX = 100;
const vectorQueryCache = new Map<string, { value: RetrievedVectorChunk[]; expiresAt: number }>();

function cacheVectorResults(
  key: string,
  value: RetrievedVectorChunk[],
): RetrievedVectorChunk[] {
  if (vectorQueryCache.size >= VECTOR_QUERY_CACHE_MAX) {
    const oldest = vectorQueryCache.keys().next().value;
    if (oldest) vectorQueryCache.delete(oldest);
  }
  vectorQueryCache.set(key, { value, expiresAt: Date.now() + VECTOR_QUERY_CACHE_TTL_MS });
  return value;
}

interface AiEmbedResponse {
  data?: number[][];
  shape?: number[];
}

function parseLessonKey(key: string): {
  grade: string;
  subject: string;
  fileName: string;
  subjectPath: string;
  stage: string;
  className: string;
} | null {
  const parts = key.split('/');
  if (parts.length !== 3) return null;
  const [grade, subject, fileName] = parts;
  if (!grade || !subject || !fileName) return null;
  if (fileName.startsWith('imgs')) return null;
  const lock = lockForR2GradeFolder(grade);
  const stage = lock?.stage || grade;
  const className = lock?.className || grade;
  return {
    grade,
    subject,
    fileName,
    stage,
    className,
    subjectPath: `${stage}/${className}/${subject}`,
  };
}

function sliceLines(body: string, lines: string): string {
  const m = String(lines || '').match(/^(\d+)\s*-\s*(\d+)$/);
  if (!m) return body.slice(0, 1400);
  const start = Math.max(1, Number(m[1]));
  const end = Math.max(start, Number(m[2]));
  const all = body.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').split('\n');
  return all.slice(start - 1, end).join('\n').trim();
}

/** True when a chunk is mostly failed-OCR placeholders / image metadata with no real prose. */
export function isOcrPlaceholderText(text: string): boolean {
  const s = (text || '').trim();
  if (!s) return true;
  if (s.includes('تعذّر استخراج نص واضح') || s.includes('تعذر استخراج نص واضح')) {
    /* Strip placeholder boilerplate, image paths, and headings; check if substantive prose remains. */
    const stripped = s
      .replace(/\*\([^)]*تعذ[ّ]?ر استخراج نص واضح[^)]*\)\*/g, '')
      .replace(/`?imgs\/[^\s`]+`?/g, '')
      .replace(/صورة درس من صفحة\s*\d+[^)\n]*/g, '')
      .replace(/رقم الصفحة في المصدر:\s*\d+/g, '')
      .replace(/###\s*\d+\.\s*درس صفحة\s*\d+/g, '')
      .replace(/[^\p{L}\u0600-\u06FF]+/gu, '');
    if (stripped.length < 80) return true;
  }
  return false;
}

/** Split long text into overlapping character windows. */
export function indexedPieces(body: string) {
  return chunkText(body).filter(p => !isOcrPlaceholderText(p));
}

export function chunkText(text: string, size = CHUNK_CHARS, overlap = CHUNK_OVERLAP): string[] {
  const cleaned = text.replace(/\r\n/g, '\n').normalize('NFKC').trim();
  if (!cleaned) return [];
  if (cleaned.length <= size) return [cleaned];
  const chunks: string[] = [];
  let start = 0;
  while (start < cleaned.length) {
    let end = Math.min(cleaned.length, start + size);
    if (end < cleaned.length) {
      const slice = cleaned.slice(start, end);
      const breakAt = Math.max(slice.lastIndexOf('\n\n'), slice.lastIndexOf('\n'), slice.lastIndexOf(' '));
      if (breakAt > size * 0.4) end = start + breakAt;
    }
    const piece = cleaned.slice(start, end).trim();
    if (piece) chunks.push(piece);
    if (end >= cleaned.length) break;
    start = Math.max(0, end - overlap);
  }
  return chunks;
}

/** True when text has a meaningful share of Arabic letters (curriculum guard). */
export function looksLikeArabic(text: string, minRatio = 0.25): boolean {
  const letters = [...text].filter((c) => /\p{L}/u.test(c) || ARABIC_RE.test(c));
  if (letters.length < 40) return false;
  const ar = letters.filter((c) => ARABIC_RE.test(c)).length;
  return ar / letters.length >= minRatio;
}

export async function embedTexts(env: Env, texts: string[]): Promise<number[][]> {
  if (!texts.length) return [];
  if (!EMBEDDING_MODEL.includes('bge-m3') && !/multilingual|arab/i.test(EMBEDDING_MODEL)) {
    throw new Error(
      `Refusing to embed with non-multilingual model ${EMBEDDING_MODEL}. Use @cf/baai/bge-m3 for Arabic.`,
    );
  }
  const result = (await (
    env.AI as {
      run: (
        m: string,
        i: { text: string | string[]; truncate_inputs?: boolean },
      ) => Promise<AiEmbedResponse>;
    }
  ).run(EMBEDDING_MODEL, { text: texts, truncate_inputs: true })) as AiEmbedResponse;
  const data = result?.data;
  if (!Array.isArray(data) || data.length !== texts.length) {
    throw new Error(`Embedding failed or size mismatch (got ${data?.length ?? 0}, expected ${texts.length}).`);
  }
  if (data[0] && data[0].length !== EMBEDDING_DIMS) {
    throw new Error(
      `Embedding dims ${data[0].length} != index dims ${EMBEDDING_DIMS} for ${EMBEDDING_MODEL}.`,
    );
  }
  return data;
}

export async function embedQuery(env: Env, query: string): Promise<number[]> {
  const [vec] = await embedTexts(env, [query.slice(0, 2000)]);
  return vec;
}

async function listLessonTextKeys(
  env: Env,
  subjectPathPrefix?: string,
): Promise<string[]> {
  const keys: string[] = [];
  let cursor: string | undefined;
  const trimmed = (subjectPathPrefix || '').trim().replace(/^\/+|\/+$/g, '');
  const parts = trimmed.split('/').filter(Boolean);
  let listPrefix = trimmed;
  if (parts.length >= 2) {
    const mapped = r2GradeFolderForLock(parts[0], parts[1]);
    if (mapped) listPrefix = parts[2] ? `${mapped}/${parts[2]}` : mapped;
  }
  do {
    const listed = await env.LESSONS_BUCKET.list({
      prefix: listPrefix || undefined,
      cursor,
      limit: 1000,
    });
    for (const obj of listed.objects) {
      const k = obj.key;
      if ((k.endsWith('.md') || k.endsWith('.csv')) && !k.includes('/imgs/') && !retiredSource(k)) {
        keys.push(k);
      }
    }
    cursor = listed.truncated ? listed.cursor : undefined;
  } while (cursor);
  if (keys.length || !trimmed) return keys;
  /* Prefix may be a lock path or Arabic variant — scan and filter. */
  const all = await listLessonTextKeys(env);
  const needle = normalizeText(trimmed);
  return all.filter((k) => {
    const parsed = parseLessonKey(k);
    if (!parsed) return false;
    return (
      normalizeText(k).includes(needle) ||
      normalizeText(parsed.subjectPath).includes(needle) ||
      normalizeText(parsed.grade).includes(needle)
    );
  });
}

async function vectorId(filePath: string, chunkIndex: number): Promise<string> {
  /* Vectorize hard-limits ids to 64 bytes — hash the path+chunk. */
  const raw = `${filePath}#${chunkIndex}`;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 64);
}

/**
 * Walk R2 lessons markdown/CSV files, embed chunks, upsert into Vectorize.
 * Returns progress stats.
 */
export async function indexCurriculumFromR2(
  env: Env,
  options: { maxFiles?: number; subjectPathPrefix?: string } = {},
): Promise<{
  ok: boolean;
  files: number;
  chunks: number;
  upserted: number;
  skipped: number;
  errors: string[];
}> {
  const maxFiles = options.maxFiles && options.maxFiles > 0 ? options.maxFiles : Infinity;
  const prefixFilter = (options.subjectPathPrefix || '').trim();
  let keys = await listLessonTextKeys(env, prefixFilter || undefined);
  keys = keys.slice(0, Number.isFinite(maxFiles) ? maxFiles : keys.length);

  let chunks = 0;
  let upserted = 0;
  let skipped = 0;
  const errors: string[] = [];
  let batch: VectorizeVector[] = [];
  let skippedNonArabic = 0;

  const flush = async () => {
    if (!batch.length) return;
    await env.VECTORIZE.upsert(batch);
    upserted += batch.length;
    batch = [];
  };

  for (const key of keys) {
    const parsed = parseLessonKey(key);
    if (!parsed) continue;
    try {
      const obj = await env.LESSONS_BUCKET.get(key);
      if (!obj) continue;
      const body = await obj.text();
      const isCsv = key.endsWith('.csv');
      const isEnglish = /الإنكليزية|الانكليزية|english/i.test(parsed.subject);

      /* Arabic curriculum files must look Arabic; English books stay indexed. */
      if (!isEnglish && !looksLikeArabic(body) && !isCsv) {
        skippedNonArabic++;
        errors.push(`${key}: skipped — content is not Arabic enough for curriculum index`);
        continue;
      }

      /* Incremental indexing: unchanged content is never re-embedded. */
      const contentHash = await sha256Hex(body);
      const prev = env.DB ? await getIndexState(env.DB, key).catch(() => null) : null;
      if (prev && prev.content_hash === contentHash) {
        skipped++;
        continue;
      }

      const pieces = indexedPieces(body);
      if (!pieces.length) continue;

      const snapshot=JSON.stringify({texts:pieces});
      if(new TextEncoder().encode(snapshot).length + pieces.length*68 > MAX_SNAPSHOT_BYTES) throw Error('Split oversized source before replacing its restorable version');
      const fileIds: string[] = [];
      for (let i = 0; i < pieces.length; i += 8) {
        const slice = pieces.slice(i, i + 8);
        const vectors = await embedTexts(env, slice);
        for (let j = 0; j < slice.length; j++) {
          const chunkIndex = i + j;
          const text = slice[j];
          const id = await vectorId(key, chunkIndex);
          fileIds.push(id);
          const meta: CurriculumChunkMeta = {
            grade: parsed.grade,
            subject: parsed.subject,
            source: key,
            type: isCsv ? 'csv' : 'md',
            chunk: chunkIndex,
            lines: '',
            preview: text.slice(0, 280),
            text: text.slice(0, 900),
          };
          batch.push({
            id,
            values: vectors[j],
            metadata: { ...meta },
          });
          chunks++;
          if (batch.length >= UPSERT_BATCH) await flush();
        }
      }
      await flush();

      /* New vectors are live: drop only the superseded ones (same path#chunk
         ids are reused, so never delete an id we just upserted), then record state. */
      if (prev) {
        let oldIds: string[] = [];
        try {
          oldIds = JSON.parse(prev.vector_ids || '[]') as string[];
        } catch {
          oldIds = [];
        }
        const stale = oldIds.filter((id) => !fileIds.includes(id));
        if (stale.length) {
          await env.VECTORIZE.deleteByIds(stale).catch((err) => {
            errors.push(`${key}: old vectors not deleted (${err instanceof Error ? err.message : err})`);
          });
        }
      }
      if (env.DB && fileIds.length) {

        await saveIndexedFile(env.DB, {
          r2Key: key,
          contentHash,
          vectorIds: fileIds,
          chunks: fileIds.length,
          snapshotJson: snapshot,
        });
      }
    } catch (err) {
      batch=[];
      errors.push(`${key}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  await flush();
  if (skippedNonArabic > 0 && chunks === 0) {
    errors.unshift(
      `Aborted subject: all ${skippedNonArabic} file(s) failed Arabic language check (model=${EMBEDDING_MODEL}).`,
    );
  }
  return {
    ok: errors.length === 0,
    files: keys.length,
    chunks,
    upserted,
    skipped,
    errors: errors.slice(0, 20),
  };
}

/**
 * Restore the previous indexed version of one file from its snapshot.
 * Re-embeds the old text, replaces the live vectors and updates the state.
 */
export async function rollbackIndexedFile(
  env: Env,
  r2Key: string,
): Promise<{ ok: boolean; restored?: number; error?: string }> {
  if (!env.DB) return { ok: false, error: 'DB binding missing.' };
  const parsed = parseLessonKey(r2Key);
  if (!parsed || retiredSource(r2Key)) return { ok: false, error: 'Not a curriculum source key.' };
  const hist = await latestIndexHistory(env.DB, r2Key);
  if (!hist) return { ok: false, error: 'No previous version stored for this file.' };
  if (!hist.snapshot_json) return { ok: false, error: 'Previous version has no restorable snapshot.' };

  let texts: string[] = [];
  try {
    texts = (JSON.parse(hist.snapshot_json) as { texts?: string[] }).texts || [];
  } catch {
    texts = [];
  }
  if (!texts.length) return { ok: false, error: 'Snapshot is empty.' };

  const isCsv = r2Key.endsWith('.csv');
  const ids: string[] = [];
  let batch: VectorizeVector[] = [];
  for (let i = 0; i < texts.length; i += 8) {
    const slice = texts.slice(i, i + 8);
    const vectors = await embedTexts(env, slice);
    for (let j = 0; j < slice.length; j++) {
      const chunkIndex = i + j;
      const id = await vectorId(r2Key, chunkIndex);
      ids.push(id);
      batch.push({
        id,
        values: vectors[j],
        metadata: {
          grade: parsed.grade,
          subject: parsed.subject,
          source: r2Key,
          type: isCsv ? 'csv' : 'md',
          chunk: chunkIndex,
          lines: '',
          preview: slice[j].slice(0, 280),
          text: slice[j].slice(0, 900),
        },
      });
    }
  }
  for(let i=0;i<batch.length;i+=UPSERT_BATCH) await env.VECTORIZE.upsert(batch.slice(i,i+UPSERT_BATCH));
  vectorQueryCache.clear();

  const current = await getIndexState(env.DB, r2Key);
  if (current) {
    let currentIds: string[] = [];
    try {
      currentIds = JSON.parse(current.vector_ids || '[]') as string[];
    } catch {
      currentIds = [];
    }
    const stale = currentIds.filter((id) => !ids.includes(id));
    if (stale.length) await env.VECTORIZE.deleteByIds(stale).catch(() => {});
  }

  await restoreIndexState(env.DB, {
    r2Key,
    contentHash: hist.content_hash,
    vectorIds: ids,
    chunks: ids.length,
    snapshotJson: hist.snapshot_json,
  });
  await consumeIndexHistory(env.DB, hist.id);
  return { ok: true, restored: ids.length };
}

/**
 * Embed the student question and return top-k curriculum passages.
 * Prefer filtering to the locked subjectPath when available.
 */
export async function queryCurriculumVectors(
  env: Env,
  options: {
    query: string;
    subjectPath?: string | null;
    stage?: string | null;
    className?: string | null;
    subject?: string | null;
    lessonTitle?: string | null;
    topK?: number;
  },
): Promise<RetrievedVectorChunk[]> {
  const q = (options.query || '').trim();
  if (!q) return [];
  if (!env.VECTORIZE || !env.AI) return [];

  const cacheKey = JSON.stringify({
    q: normalizeText(q),
    sp: options.subjectPath || '',
    st: options.stage || '',
    cl: options.className || '',
    sub: options.subject || '',
    lt: options.lessonTitle || '',
    k: options.topK ?? VECTORIZE_TOP_K,
  });
  const cached = vectorQueryCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.value;

  const topK = options.topK ?? VECTORIZE_TOP_K;
  const values = await embedQuery(env, q);

  const gradeFolder = r2GradeFolderForLock(options.stage, options.className);
  /* Student answers must never be retrieved outside the locked grade.
     No lock → no curriculum search at all. */
  if (!gradeFolder) return [];

  // Only grade is indexed for filtering. Match book, lesson and source locally.
  const result = await env.VECTORIZE.query(values, {
    topK: Math.max(topK, 12),
    returnMetadata: 'all',
    filter: { grade: gradeFolder },
  });

  /* Defence in depth: every hit must belong to the locked grade folder,
     even if the index ever returns something outside the filter. */
  const requestedLock = { stage: options.stage || '', className: options.className || '' };
  const finalMatches = (result.matches || []).filter((m) => {
    const meta = (m.metadata || {}) as Partial<CurriculumChunkMeta>;
    const grade = String(meta.grade || '');
    if (!grade || grade !== gradeFolder) return false;
    const lock = lockForR2GradeFolder(grade);
    return (
      !requestedLock.stage ||
      (lock &&
        normalizeText(lock.stage) === normalizeText(requestedLock.stage) &&
        normalizeText(lock.className) === normalizeText(requestedLock.className))
    );
  });

  const wantedSubject = normalizeText(
    options.subject || (options.subjectPath || '').split('/')[2] || '',
  );

  // Multiple hits can point into one book. Load and split that object once per turn.
  const sources = new Map<string,{body:string,pieces?:string[]}>();
  const mapped: RetrievedVectorChunk[] = [];
  for (const m of finalMatches) {
    const meta = (m.metadata || {}) as Partial<CurriculumChunkMeta>;
    const source = String(meta.source || meta.filePath || '');
    if(retiredSource(source) || source.endsWith('.csv'))continue;
    const grade = String(meta.grade || '');
    const subject = String(meta.subject || '');
    if (wantedSubject && subject && normalizeText(subject) !== wantedSubject) {
      const subjNorm = normalizeText(subject);
      if (!subjNorm.includes(wantedSubject) && !wantedSubject.includes(subjNorm)) continue;
    }
    const lock = lockForR2GradeFolder(grade);
    const lines = String(meta.lines || '');
    let text = String(meta.text || '').trim();
    /* Live index stores preview + line range; rehydrate the official R2 passage. */
    if (source && env.LESSONS_BUCKET) {
      try {
        let file=sources.get(source);
        if (!file) {
          const obj=await env.LESSONS_BUCKET.get(source);
          file={body:obj ? await obj.text() : ''};
          sources.set(source,file);
        }
        if (file.body) {
          const body=file.body;
          const hydrated = lines ? sliceLines(body, lines) : '';
          if (hydrated) text = hydrated;
          else {
            /* Metadata text can be stale after the R2 file changed: prefer
               the freshly read chunk from the current object. */
            const pieces = file.pieces ??= indexedPieces(body);
            text = (pieces[Number(meta.chunk ?? meta.chunkIndex ?? 0)] || text).slice(0, 1400);
          }
        }
      } catch {
        /* fall back to preview */
      }
    }
    if (!text) text = String(meta.preview || '').trim();
    if (!text || isOcrPlaceholderText(text)) continue;
    mapped.push({
      id: m.id,
      score: m.score ?? 0,
      text: text.slice(0, 1600),
      subjectPath: lock
        ? `${lock.stage}/${lock.className}/${subject}`
        : String(meta.subjectPath || ''),
      filePath: source,
      stage: lock?.stage || String(meta.stage || ''),
      className: lock?.className || String(meta.className || ''),
      subject,
      chunkIndex: Number(meta.chunk ?? meta.chunkIndex ?? 0),
      kind: String(meta.type || meta.kind || 'md'),
      grade,
      source,
      lines,
    });
  }

  const lessonNeedle = normalizeText(options.lessonTitle || '');
  if (lessonNeedle) {
    mapped.sort((a, b) => {
      const aHit = normalizeText(`${a.text} ${a.source}`).includes(lessonNeedle) ? 1 : 0;
      const bHit = normalizeText(`${b.text} ${b.source}`).includes(lessonNeedle) ? 1 : 0;
      if (aHit !== bHit) return bHit - aHit;
      return b.score - a.score;
    });
    const inZone = mapped.filter((chunk) =>
      normalizeText(`${chunk.text} ${chunk.source}`).includes(lessonNeedle),
    );
    if (inZone.length) {
      return cacheVectorResults(cacheKey, inZone.slice(0, topK));
    }
  }
  return cacheVectorResults(cacheKey, mapped.slice(0, topK));
}
