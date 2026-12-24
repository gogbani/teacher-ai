import { bioReader, editions, printedMap, retiredSource } from './editions';
import type {
  Env,
  LessonCatalogItem,
  MatchedLessonSource,
  PromptFilesIndex,
  PromptIndexEntry,
  SubjectPromptPack,
} from '../types';
import {
  GRADE_TO_R2,
  LEVEL_TO_STAGE,
  STAGE_LABELS,
  SUBJECT_SLUG_CANDIDATES,
  inferSubjectCategory,
  lockForR2GradeFolder,
  normalizeText,
  r2GradeFolderForLock,
  scoreTextMatch,
} from '../utils/arabic';

const CACHE_TTL_MS = 10 * 60 * 1000;
const SESSION_PACK_TTL_MS = 30 * 60 * 1000;
const MAX_CACHED_SUBJECTS = 12;
const MAX_SESSION_PACKS = 40;

interface CachedIndex {
  data: PromptFilesIndex;
  expiresAt: number;
}

interface MarkdownLessonChunk {
  file?:string;
  index: number;
  title: string;
  page?: number;
  chapter?: boolean;
  body: string;
}

interface CsvLessonRow {
  chapter?: string;
  page: number;
  topic: string;
  imagePath: string;
}

export interface LoadedSubjectBundle {
  entry: PromptIndexEntry;
  pack: SubjectPromptPack;
  markdownText: string;
  markdownChunks: MarkdownLessonChunk[];
  csvText: string;
  pdfKey: string | null;
  loadedAt: number;
}

export interface LoadSubjectBundleOptions {
  /** Chat session id — pack is reused for consecutive messages in this session. */
  sessionId?: string | null;
  grade?: string | null;
  subject?: string | null;
  /** Legacy caller flag. The lesson always resolves its own file. */
  resolvePdf?: boolean;
  /** Legacy flag. Validate vector hits against the R2 text on every loaded bundle. */
  loadMarkdown?: boolean;
}

let indexCache: CachedIndex | null = null;
const subjectCache = new Map<string, LoadedSubjectBundle>();
/** Keyed by sessionId|subjectPath (and grade/subject alias) for hot chat turns. */
const sessionPackCache = new Map<string, { bundle: LoadedSubjectBundle; expiresAt: number }>();

function sessionPackKeys(opts: {
  sessionId?: string | null;
  subjectPath: string;
  grade?: string | null;
  subject?: string | null;
}): string[] {
  const keys: string[] = [];
  const sid = (opts.sessionId || '').trim();
  if (sid) {
    keys.push(`s:${sid}|p:${opts.subjectPath}`);
    const g = (opts.grade || '').trim();
    const sub = (opts.subject || '').trim();
    if (g || sub) keys.push(`s:${sid}|g:${g}|sub:${sub}`);
  }
  return keys;
}

function readSessionPack(opts: LoadSubjectBundleOptions & { subjectPath: string }): LoadedSubjectBundle | null {
  const now = Date.now();
  for (const key of sessionPackKeys({ ...opts, subjectPath: opts.subjectPath })) {
    const hit = sessionPackCache.get(key);
    if (hit && hit.expiresAt > now && hit.bundle.entry.subjectPath === opts.subjectPath) return hit.bundle;
    if (hit) sessionPackCache.delete(key);
  }
  return null;
}

function writeSessionPack(
  bundle: LoadedSubjectBundle,
  opts: LoadSubjectBundleOptions,
): void {
  const expiresAt = Date.now() + SESSION_PACK_TTL_MS;
  const keys = sessionPackKeys({
    sessionId: opts.sessionId,
    subjectPath: bundle.entry.subjectPath,
    grade: opts.grade,
    subject: opts.subject || bundle.pack.label?.subject,
  });
  for (const key of keys) {
    if (sessionPackCache.size >= MAX_SESSION_PACKS) {
      const oldest = sessionPackCache.keys().next().value;
      if (oldest) sessionPackCache.delete(oldest);
    }
    sessionPackCache.set(key, { bundle, expiresAt });
  }
}

async function listBucketKeys(env: Env, prefix?: string): Promise<string[]> {
  const keys: string[] = [];
  let cursor: string | undefined;
  do {
    const listed = await env.LESSONS_BUCKET.list({
      prefix: prefix || undefined,
      cursor,
      limit: 1000,
    });
    for (const obj of listed.objects) {
      if (obj.key && !obj.key.endsWith('/')) keys.push(obj.key);
    }
    cursor = listed.truncated ? listed.cursor : undefined;
  } while (cursor);
  return keys;
}

function isAuxBookName(name: string): boolean {
  return /نشاط|تمرين|activity|workbook/i.test(name);
}

function preferPrimaryFiles(files: string[]): string[] {
  const primary = files.filter((f) => !isAuxBookName(f));
  return primary.length ? primary : files;
}

/** RFC4180-style CSV records: quoted fields, doubled quotes, CRLF, multi-line cells. */
function parseCsvRecords(csv: string): string[][] {
  const text = (csv || '').replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  row.push(field);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows;
}

function parseCsvRows(csv: string): CsvLessonRow[] {
  const records = parseCsvRecords(csv);
  if (!records.length) return [];
  const rows: CsvLessonRow[] = [];
  for (let i = 0; i < records.length; i++) {
    const cols = records[i];
    if (i === 0 && cols.some((cell) => /الموضوع|الصفحة/.test(cell))) continue;
    if (cols.length < 3) continue;
    const value = Number(cols[1].replace(/[٠-٩۰-۹]/g,c=>String(c.charCodeAt(0)&15)));
    const page = Number.isSafeInteger(value) && value > 0 ? value : 0;
    const topic = (cols[2] || '').trim();
    const imagePath = (cols[3] || '').trim();
    if (!topic) continue;
    const chapter = records[0]?.[4]?.trim()==='الفصل' ? cols[4]?.trim() : undefined;
    rows.push({ page, topic, imagePath, chapter });
  }
  return rows;
}

function catalogFromCsv(rows: CsvLessonRow[], bookName: string): LessonCatalogItem[] {
  const catalog: LessonCatalogItem[] = [];
  const seen = new Map<string, LessonCatalogItem>();
  for (const row of rows) {
    const key = normalizeText(row.topic) || row.topic;
    const existing = seen.get(key);
    if (existing) {
      if (row.page && !existing.sourcePages?.includes(row.page)) existing.sourcePages?.push(row.page);
      if (!existing.imagePath && row.imagePath) {
        existing.imagePath = row.imagePath;
        existing.imagePage = row.page || undefined;
      }
      continue;
    }
    const item: LessonCatalogItem = {
      index: catalog.length + 1,
      lessonPageName: row.topic,
      chapter:row.chapter,
      sourcePdfPage: row.page || undefined,
      sourcePages: row.page ? [row.page] : [],
      imagePage: row.imagePath && row.page ? row.page : undefined,
      imagePath: row.imagePath || undefined,
      bookDisplayName: bookName,
    };
    seen.set(key, item);
    catalog.push(item);
  }
  return catalog;
}

function yamlField(md: string, key: string): string {
  const m = md.match(new RegExp(`^${key}:\\s*"?([^"\\n]+)"?`, 'm'));
  return m ? m[1].trim() : '';
}

async function readObjectText(env: Env, key: string): Promise<string> {
  const obj = await env.LESSONS_BUCKET.get(key);
  return obj ? obj.text() : '';
}

/** Discover the live R2 `lessons` tree: `<gradeFolder>/<subject>/{md,csv,pdf,imgs}`. */
export async function getPromptFilesIndex(env: Env): Promise<PromptFilesIndex> {
  const now = Date.now();
  if (indexCache && indexCache.expiresAt > now) {
    return indexCache.data;
  }

  // Shared catalog cache survives isolate eviction; R2 remains authoritative.
  const cacheKey = 'curriculum:catalog:v5';
  try {
    const shared = await env.AI_CACHE?.get<PromptFilesIndex>(cacheKey, 'json');
    if (shared?.version === 2 && Array.isArray(shared.files) && shared.files.length &&
        Date.now() - Date.parse(shared.updatedAt) < CACHE_TTL_MS) {
      indexCache = { data: shared, expiresAt: Date.parse(shared.updatedAt) + CACHE_TTL_MS };
      return shared;
    }
  } catch { /* KV unavailable: discover directly from R2. */ }

  const keys = await listBucketKeys(env);
  const grouped = new Map<
    string,
    {
      gradeFolder: string;
      subject: string;
      markdownFiles: string[];
      csvFiles: string[];
      pdfFiles: string[];
      textFiles: string[];
    }
  >();

  for (const key of keys) {
    const parts = key.split('/');
    if (parts.length < 3) continue;
    const [gradeFolder, subject, ...rest] = parts;
    if (!gradeFolder || !subject) continue;
    if (rest[0] === 'imgs') continue;
    const fileName = rest.join('/');
    if (!fileName || fileName.includes('/') || retiredSource(key)) continue;

    const mapKey = `${gradeFolder}/${subject}`;
    if (!grouped.has(mapKey)) {
      grouped.set(mapKey, {
        gradeFolder,
        subject,
        markdownFiles: [],
        csvFiles: [],
        pdfFiles: [],
        textFiles: [],
      });
    }
    const bucket = grouped.get(mapKey)!;
    const lower = fileName.toLowerCase();
    if (lower.endsWith('.md')) bucket.markdownFiles.push(fileName);
    else if (lower.endsWith('.csv')) bucket.csvFiles.push(fileName);
    else if (lower.endsWith('.pdf')) bucket.pdfFiles.push(fileName);
    else if (lower.endsWith('.txt')) bucket.textFiles.push(fileName);
  }

  const files: PromptIndexEntry[] = [];
  for (const group of grouped.values()) {
    const lock = lockForR2GradeFolder(group.gradeFolder);
    const stage = lock?.stage || group.gradeFolder;
    const className = lock?.className || group.gradeFolder;
    const subjectPath = `${stage}/${className}/${group.subject}`;
    const primaryMd = preferPrimaryFiles(group.markdownFiles);
    files.push({
      subjectPath,
      r2Key: `${group.gradeFolder}/${group.subject}/`,
      lessonCount: Math.max(primaryMd.length, group.csvFiles.length, 1),
      gradeFolder: group.gradeFolder,
      subject: group.subject,
      markdownFiles: group.markdownFiles.sort((a, b) => a.localeCompare(b, 'ar')),
      csvFiles: group.csvFiles.sort((a, b) => a.localeCompare(b, 'ar')),
      pdfFiles: group.pdfFiles.sort((a, b) => a.localeCompare(b, 'ar')),
      textFiles: group.textFiles.sort((a, b) => a.localeCompare(b, 'ar')),
    });
  }

  files.sort((a, b) => a.subjectPath.localeCompare(b.subjectPath, 'ar'));
  if (!files.length) {
    throw new Error('No curriculum subjects found in R2 lessons bucket.');
  }

  const parsed: PromptFilesIndex = {
    version: 2,
    count: files.length,
    updatedAt: new Date().toISOString(),
    files,
  };
  indexCache = { data: parsed, expiresAt: now + CACHE_TTL_MS };
  try {
    await env.AI_CACHE?.put(cacheKey, JSON.stringify(parsed), { expirationTtl: Math.ceil(CACHE_TTL_MS / 1000) });
  } catch { /* Cache failure must not prevent curriculum access. */ }
  return parsed;
}

export interface CurriculumTreeSubject {
  subject: string;
  subjectPath: string;
  category: string;
  lessonCount: number;
}

export interface CurriculumTreeClass {
  className: string;
  subjects: CurriculumTreeSubject[];
}

export interface CurriculumTreeStage {
  stage: string;
  labels: { ar: string; en: string; de: string };
  classes: CurriculumTreeClass[];
}

const STAGE_ORDER = ['الابتدائية', 'المتوسطة', 'الإعدادية'];
const CLASS_ORDER = [
  'الصف الأول',
  'الصف الثاني',
  'الصف الثالث',
  'الصف الرابع',
  'الصف الخامس',
  'الصف السادس',
  'الرابع علمي',
  'الرابع أدبي',
  'الخامس علمي',
  'الخامس أدبي',
  'السادس علمي',
  'السادس أدبي',
];

export async function getCurriculumTree(env: Env): Promise<{
  totalSubjects: number;
  updatedAt: string;
  stages: CurriculumTreeStage[];
}> {
  const index = await getPromptFilesIndex(env);
  const stageMap = new Map<string, Map<string, CurriculumTreeSubject[]>>();

  for (const item of index.files) {
    const [stage, className, subject] = item.subjectPath.split('/');
    if (!stage || !className || !subject) continue;

    if (!stageMap.has(stage)) stageMap.set(stage, new Map());
    const classMap = stageMap.get(stage)!;
    if (!classMap.has(className)) classMap.set(className, []);

    classMap.get(className)!.push({
      subject,
      subjectPath: item.subjectPath,
      category: inferSubjectCategory(subject),
      lessonCount: item.lessonCount,
    });
  }

  const stages: CurriculumTreeStage[] = Array.from(stageMap.entries())
    .sort(([a], [b]) => {
      const ia = STAGE_ORDER.indexOf(a);
      const ib = STAGE_ORDER.indexOf(b);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    })
    .map(([stage, classMap]) => ({
      stage,
      labels: STAGE_LABELS[stage] || { ar: stage, en: stage, de: stage },
      classes: Array.from(classMap.entries())
        .sort(([a], [b]) => {
          const ia = CLASS_ORDER.indexOf(a);
          const ib = CLASS_ORDER.indexOf(b);
          return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
        })
        .map(([className, subjects]) => ({
          className,
          subjects: subjects.sort((a, b) => a.subject.localeCompare(b.subject, 'ar')),
        })),
    }));

  return {
    totalSubjects: index.count || index.files.length,
    updatedAt: index.updatedAt,
    stages,
  };
}

export async function resolveSubjectEntry(
  env: Env,
  params: {
    subjectPath?: string;
    stage?: string;
    level?: string;
    grade?: string;
    className?: string;
    subject?: string;
    queryText?: string;
  },
): Promise<PromptIndexEntry | null> {
  const index = await getPromptFilesIndex(env);

  if (params.subjectPath) {
    const exact = index.files.find((f) => f.subjectPath === params.subjectPath);
    if (exact) return exact;
    const normTarget = normalizeText(params.subjectPath);
    const fuzzy = index.files.find((f) => normalizeText(f.subjectPath) === normTarget);
    if (fuzzy) return fuzzy;
  }

  const mappedGrade = params.grade ? GRADE_TO_R2[params.grade] : undefined;
  const targetStage =
    params.stage || mappedGrade?.stage || (params.level ? LEVEL_TO_STAGE[params.level] : undefined);
  const targetClass = params.className || mappedGrade?.className;

  let pool = index.files;
  if (targetStage) {
    const stageNorm = normalizeText(targetStage);
    const stagePool = pool.filter((f) => normalizeText(f.subjectPath.split('/')[0]) === stageNorm);
    if (stagePool.length) pool = stagePool;
  }
  if (targetClass) {
    const classNorm = normalizeText(targetClass);
    const classPool = pool.filter((f) => normalizeText(f.subjectPath.split('/')[1]) === classNorm);
    if (classPool.length) pool = classPool;
  }

  if (params.subject) {
    const subjLower = params.subject.toLowerCase().trim();
    const candidates = SUBJECT_SLUG_CANDIDATES[subjLower] || [params.subject];
    for (const candidate of candidates) {
      const candNorm = normalizeText(candidate);
      const match = pool.find((f) => {
        const subjPart = normalizeText(f.subjectPath.split('/')[2] || '');
        return subjPart === candNorm || subjPart.includes(candNorm) || candNorm.includes(subjPart);
      });
      if (match) return match;
    }
    if (!(targetStage && targetClass)) {
      for (const candidate of candidates) {
        const candNorm = normalizeText(candidate);
        const match = index.files.find((f) => {
          const subjPart = normalizeText(f.subjectPath.split('/')[2] || '');
          return subjPart === candNorm || subjPart.includes(candNorm);
        });
        if (match) return match;
      }
    }
  }

  if (params.queryText && pool.length > 0) {
    let best: { entry: PromptIndexEntry; score: number } | null = null;
    for (const entry of pool) {
      const [, , subj] = entry.subjectPath.split('/');
      const s = scoreTextMatch(params.queryText, subj || '');
      if (s >= 2.2 && (!best || s > best.score)) {
        best = { entry, score: s };
      }
    }
    if (best) return best.entry;
  }

  return pool.length === 1 ? pool[0] : null;
}

export function parseMarkdownLessons(md: string): MarkdownLessonChunk[] {
  const chunks: MarkdownLessonChunk[] = [];
  const raw = md.replace(/\r\n?/g,'\n');
  // An official printed-page transcript can follow the teacher guide. Keep
  // each PDF page separate. Never fold it into the final chapter.
  const pages = [...raw.matchAll(/^={3,}\s*صفحة\s+PDF\s+(\d+)\s*\|\s*([^\n]*?)\s*={3,}\s*$/gm)];
  for (const [i,page] of pages.entries()) {
    const n = Number(page[1]);
    const body = raw.slice(page.index!+page[0].length,pages[i+1]?.index ?? raw.length).trim();
    if (n>0 && body) chunks.push({index:n,title:page[2].trim(),page:n,body});
  }
  const guide = raw.slice(0,pages[0]?.index ?? raw.length);
  const headings = [...guide.matchAll(/^(#{2,3})[ \t]+([^\n]+)$/gm)];
  for (const [i,h] of headings.entries()) {
    const heading = h[2].trim();
    const chapter = h[1]==='##';
    if (chapter && !/^(?:الفصل\s+|\d+\.\s+|الوحدة\s+)/.test(heading)) continue;
    const numbered = /^(\d+)\.\s*(.+)$/.exec(heading);
    const title=numbered?.[2]?.trim() || heading;
    const body=guide.slice(h.index!+h[0].length,headings[i+1]?.index ?? guide.length).trim();
    if (body) chunks.push({index:chunks.length+1,title,body,chapter});
  }
  return chunks;
}

function pickPdfKey(entry: PromptIndexEntry, markdownFile?: string): string | null {
  const folder = String(entry.r2Key || '').replace(/\/+$/, '');
  const pdfs = entry.pdfFiles || [];
  if (!pdfs.length) return null;
  const stem = (markdownFile || '').replace(/\.md$/i, '').replace(/^كتاب-/, '');
  const fullStem = normalizeText((markdownFile || '').replace(/\.md$/i,'').replace(/-/g,' '));
  const exact = pdfs.find(p=>normalizeText(p.replace(/\.pdf$/i,'').replace(/-/g,' '))===fullStem);
  if (exact) return folder+'/'+exact;
  const stemNorm = normalizeText(stem.replace(/-/g, ' '));
  const ranked = [...pdfs].sort((a, b) => {
    const as = isAuxBookName(a) ? 1 : 0;
    const bs = isAuxBookName(b) ? 1 : 0;
    return as - bs;
  });
  if (stemNorm) {
    const hit = ranked.find((p) => normalizeText(p.replace(/\.pdf$/i, '').replace(/-/g, ' ')).includes(stemNorm.slice(0, 12)));
    if (hit) return `${folder}/${hit}`;
  }
  return `${folder}/${ranked[0]}`;
}

export function r2PrefixForEntry(entry: PromptIndexEntry): string {
  return String(entry.r2Key || '').replace(/\/+$/, '');
}

export function imageR2KeyForLesson(entry: PromptIndexEntry, imagePath?: string): string | undefined {
  if (!imagePath) return undefined;
  if (imagePath.includes('/')) return `${r2PrefixForEntry(entry)}/${imagePath.replace(/^\/+/, '')}`;
  return `${r2PrefixForEntry(entry)}/imgs/${imagePath}`;
}

export async function loadSubjectBundle(
  env: Env,
  entry: PromptIndexEntry,
  opts: LoadSubjectBundleOptions = {},
): Promise<LoadedSubjectBundle> {
  const sessionHit = readSessionPack({ ...opts, subjectPath: entry.subjectPath });
  if (sessionHit) return sessionHit;

  const cached = subjectCache.get(entry.subjectPath);
  if (cached && Date.now() - cached.loadedAt < CACHE_TTL_MS) {
    writeSessionPack(cached, opts);
    return cached;
  }

  const prefix = r2PrefixForEntry(entry);
  const corrected=editions.filter(b=>entry.pdfFiles?.includes(b.pdf));
  const mdNames = corrected.length ? [] : preferPrimaryFiles(entry.markdownFiles || []);
  const txtNames = preferPrimaryFiles(entry.textFiles || []);
  const csvNames = corrected.length ? corrected.map(b=>'lysna-v5-'+b.end+'.csv') : preferPrimaryFiles(entry.csvFiles || []);

  const [mdTexts, txtTexts, csvTexts] = await Promise.all([
    Promise.all(mdNames.map((name) => readObjectText(env, `${prefix}/${name}`))),
    Promise.all(txtNames.map((name) => readObjectText(env, `${prefix}/${name}`))),
    corrected.length ? Promise.resolve(corrected.map(printedMap)) : Promise.all(csvNames.map((name) => readObjectText(env, `${prefix}/${name}`))),
  ]);

  /* .txt sources become lesson chunks too (wrapped in a synthetic ### heading). */
  const wrappedTxt = txtTexts
    .map((body, i) =>
      body.trim()
        ? `\n### ${mdTexts.length + i + 1}. ${txtNames[i].replace(/\.txt$/i, '')}\n${body.trim()}`
        : '',
    )
    .filter(Boolean);
  const markdownText = [...mdTexts.filter(Boolean), ...wrappedTxt].join('\n\n');
  const csvText = csvTexts.filter(Boolean).join('\n\n');
  if (!markdownText && !csvText) {
    throw new Error(`Missing subject lesson files in R2: ${prefix}/`);
  }

  const [stage, className, subject] = entry.subjectPath.split('/');
  const primaryMd = mdNames[0] || entry.markdownFiles?.[0] || '';
  const bookTitle = corrected[0]?.name ||
    yamlField(mdTexts[0] || '', 'title') ||
    primaryMd.replace(/\.md$/i, '') ||
    subject;
  const declared = yamlField(mdTexts[0] || '', 'source_pdf')?.replace(/^["']|["']$/g,'');
  const pdfKey = corrected.length ? prefix+'/'+corrected[0].pdf : declared && entry.pdfFiles?.includes(declared) ? prefix+'/'+declared : pickPdfKey(entry, primaryMd);

  const maps=csvTexts.map(parseCsvRows);
  const csvRows=maps.flat();
  const original=catalogFromCsv(csvRows,bookTitle);
  const prior=new Map(original.map(x=>[normalizeText(x.lessonPageName),x.index]));
  const used=new Set<number>();
  let extra=original.length;
  const stem=(s:string)=>normalizeText(s.replace(/^subjects_/,'').replace(/\.(md|pdf|csv)$/i,'').replace(/-/g,' '));
  const bookFor=(file:string)=>{
    const header=yamlField(mdTexts[mdNames.indexOf(file)]||'','source_pdf')?.replace(/^["']|["']$/g,'');
    const exact=entry.pdfFiles?.find(p=>p===header) || entry.pdfFiles?.find(p=>stem(p)===stem(file));
    return exact ? prefix+'/'+exact : null;
  };
  let catalog=maps.flatMap((rows,i)=>{
    const printed=corrected[i];
    const file=mdNames.find(n=>stem(n)===stem(csvNames[i])) || (mdNames.length===1?mdNames[0]:undefined);
    const part=maps.length>1 ? printed?.name || file?.replace(/\.md$/,'').replace(/-/g,' ') || csvNames[i] : undefined;
    const target=printed ? prefix+'/'+printed.pdf : file && bookFor(file) || (maps.length===1 ? pdfKey : null);
    if(maps.length>1 && !target) throw Error('Unresolved textbook part');
    // Printed indexes can repeat an identical problem-solving strategy in
    // another chapter. Split by its verified start, not by the normalized title.
    const sections=printed ? printed.starts.map((start,i)=>{
      const section=rows.filter(row=>row.page>=start && row.page<(printed.starts[i+1] || printed.end+1));
      const item=catalogFromCsv(section,printed.name)[0];
      return {...item,index:i+1};
    }) : catalogFromCsv(rows,part || bookTitle);
    return sections.map(item=>{
      // Preserve existing progress IDs. An identical heading in a second volume gets a new ID.
      const previous=prior.get(normalizeText(item.lessonPageName))!;
      item.index=printed ? printed.offset+item.index : used.has(previous) ? ++extra : previous;
      used.add(item.index);
      item.pdfKey=target || undefined;
      item.sourceMarkdown=file;
      item.part=part;
      return item;
    });
  });
  if (entry.pdfFiles?.includes(bioReader) && pdfKey?.endsWith('/كتاب الاحياء المنقح 2025.pdf')) {
    // The ministry reader has 136 pages. Its pages 1-136 correspond to
    // pages 3-138 of the scanned book. Keep images tied to the original scan.
    catalog=catalog.filter(l=>l.imagePath || (l.sourcePdfPage!>=3 && l.sourcePdfPage!<=138));
    for(const item of catalog) if(!item.imagePath){
      item.pdfKey=prefix+'/'+bioReader;
      item.bookDisplayName='علم الأحياء للثالث المتوسط · نسخة ١٣٦ صفحة';
      item.sourcePages=item.sourcePages!.filter(p=>p>=3&&p<=138).map(p=>p-2);
      item.sourcePdfPage=item.sourcePages[0];
    }
  }
  // Parse each book separately so a page transcript cannot swallow the next volume.
  let markdownChunks = mdTexts.flatMap((body,i)=>parseMarkdownLessons(body).map(c=>({...c,file:mdNames[i]} as MarkdownLessonChunk)))
    .concat(wrappedTxt.flatMap(body=>parseMarkdownLessons(body)));
  if (!catalog.length && markdownChunks.some(chunk=>!chunk.chapter)) {
    markdownChunks = markdownChunks.filter(chunk=>!chunk.chapter);
  }
  if (!catalog.length && markdownChunks.length) {
    catalog = markdownChunks.map((chunk,i) => ({
      index: i+1,
      sourcePdfPage:chunk.page,
      lessonPageName: chunk.title,
      bookDisplayName: bookTitle,
      lessonBodyText: chunk.body.slice(0, 1200),
    }));
  } else {
    for (const item of catalog) {
      const mdHit = markdownChunks.find(
        (c) => (!item.sourceMarkdown || item.sourceMarkdown===c.file) && !c.page && !c.chapter && normalizeText(c.title) === normalizeText(item.lessonPageName),
      );
      if (mdHit) item.lessonBodyText = mdHit.body.slice(0, 1600);
    }
  }

  const tocLines = catalog
    .slice(0, 60)
    .map((l) => `- ${l.lessonPageName} (ص.${l.sourcePdfPage ?? '?'})`)
    .join('\n');

  const pack: SubjectPromptPack = {
    systemPrompt: [
      `أنت معلّم سبورة يجلس مع تلميذ واحد من منهج وزارة التربية العراقية.`,
      `ادرس التلميذ أولاً: صفّه، أسئلته الأخيرة، وما الذي علِق عنده، ثم اشرح بلغة صفّية حيّة وإبداعية.`,
      `الكتاب الرسمي محمّل من حاوية R2 lessons: ${prefix}/`,
      `الملفات: ${[...mdNames, ...txtNames, ...csvNames].join(' ، ') || 'لا ملفات'}`,
      `التزم بنص الكتاب وCSV الدروس فقط. الإبداع في طريقة الشرح لا في اختلاق معلومة. لا تختلق دروساً أو أمثلة غير موجودة في المصدر.`,
      tocLines ? `فهرس الموضوعات:\n${tocLines}` : '',
    ]
      .filter(Boolean)
      .join('\n'),
    contentPolicy: {
      scope: 'book-only',
      summary: 'Source of truth is every R2 lessons object for this locked grade and subject: markdown extracts, subjects CSV, lesson images, and the PDF book. Teach one pupil at a time.',
      style: [
        'Study the pupil first: grade, recent questions, and the stuck point.',
        'Use official Iraqi textbook terms from the R2 markdown, then explain them in warm classroom language.',
        'Keep replies short; put the working on the whiteboard.',
        'Prefer CSV lesson titles when naming a lesson.',
        'If a page is visual, rely on the extracted image and do not invent missing text.',
      ],
      forbidden: [
        'Do not use general world knowledge when the R2 book is silent.',
        'Do not mention R2, Vectorize, AI Gateway, or JSON internals to the student.',
      ],
      ifMissingInBook: 'Refuse politely and ask the student to pick a lesson from the CSV/markdown index.',
    },
    label: {
      stage: stage || '',
      className: className || '',
      subject: subject || entry.subject || '',
    },
    lessonCatalog: catalog,
    sourceDependencies: {
      books: corrected.length ? corrected.map(b=>({pdfSource:b.pdf,pdfPageCount:b.pages ?? b.end,markdownFile:'lysna-v5-'+b.end+'.csv',authority:'وزارة التربية العراقية'})) : mdNames.map((markdownFile, idx) => ({
        pdfSource: bookFor(markdownFile)?.split('/').pop() || entry.pdfFiles?.[idx],
        markdownFile,
        authority: 'جمهورية العراق — وزارة التربية',
      })),
    },
  };

  const bundle: LoadedSubjectBundle = {
    entry,
    pack,
    markdownText,
    markdownChunks,
    csvText,
    pdfKey,
    loadedAt: Date.now(),
  };

  if (subjectCache.size >= MAX_CACHED_SUBJECTS) {
    const oldestKey = subjectCache.keys().next().value;
    if (oldestKey) subjectCache.delete(oldestKey);
  }
  subjectCache.set(entry.subjectPath, bundle);
  writeSessionPack(bundle, opts);
  return bundle;
}

/** Restrict the prompt and retrieval to the selected book, including duplicate headings. */
export function forLesson(bundle:LoadedSubjectBundle,lesson:LessonCatalogItem):LoadedSubjectBundle {
  if(!lesson.part && (!lesson.pdfKey || lesson.pdfKey===bundle.pdfKey)) return bundle;
  const markdownChunks = lesson.part && lesson.sourceMarkdown ? bundle.markdownChunks.filter(c=>c.file===lesson.sourceMarkdown) : bundle.markdownChunks;
  const pdfKey=lesson.pdfKey || bundle.pdfKey;
  const pdf=pdfKey?.split('/').pop();
  const books=bundle.pack.sourceDependencies?.books?.filter(b=>b.pdfSource===pdf);
  const entry={...bundle.entry, pdfFiles:pdf ? [pdf] : [],
    markdownFiles:lesson.sourceMarkdown ? [lesson.sourceMarkdown] : [],
    csvFiles:lesson.sourceMarkdown ? bundle.entry.csvFiles?.filter(f=>f===('subjects_'+lesson.sourceMarkdown!.replace(/\.md$/i,'.csv'))) : []};
  return {...bundle,entry,pdfKey,markdownChunks,
    pack:{...bundle.pack,sourceDependencies:{books},systemPrompt:bundle.pack.systemPrompt?.split('الملفات:')[0],
      lessonCatalog:lesson.part ? bundle.pack.lessonCatalog?.filter(l=>l.part===lesson.part) : bundle.pack.lessonCatalog}};
}

export function extractRelevantMarkdownWindow(
  body: string,
  query: string,
  maxChars = 1400,
): string {
  const raw = (body || '').normalize('NFKC').trim();
  if (!raw) return '';
  if (raw.length <= maxChars) return raw;

  const paras = raw.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  if (!paras.length) return raw.slice(0, maxChars);

  let bestIdx = 0;
  let bestScore = -1;
  for (let i = 0; i < paras.length; i++) {
    const s = scoreTextMatch(query, paras[i]);
    if (s > bestScore) {
      bestScore = s;
      bestIdx = i;
    }
  }

  const parts: string[] = [];
  let total = 0;
  for (let i = Math.max(0, bestIdx - 1); i <= Math.min(paras.length - 1, bestIdx + 2); i++) {
    const next = paras[i];
    if (total + next.length + 2 > maxChars && parts.length) break;
    parts.push(next);
    total += next.length + 2;
  }
  return parts.join('\n\n').slice(0, maxChars);
}

export interface RetrievedLessonContext {
  matched: Array<{
    lesson: LessonCatalogItem;
    markdownBody: string;
    score: number;
    fullImageR2Key?: string;
  }>;
  tocSummary: string;
}

export function retrieveRelevantLessons(
  bundle: LoadedSubjectBundle,
  query: string,
  lessonIndex?: number,
  topK = 2,
): RetrievedLessonContext {
  const catalog = bundle.pack.lessonCatalog || [];
  const mdByTitle = new Map<string, MarkdownLessonChunk>();
  for (const chunk of bundle.markdownChunks) {
    mdByTitle.set(normalizeText(chunk.title), chunk);
  }

  const tocLines = catalog
    .slice(0, 40)
    .map(
      (l) =>
        `#${l.index}: ${l.lessonPageName.normalize('NFKC')} (ص.${l.sourcePdfPage ?? '?'})${l.imagePath ? ` [${l.imagePath}]` : ''}`,
    );

  if (!catalog.length) {
    return { matched: [], tocSummary: tocLines.join('\n') };
  }

  const toMatch = (
    lesson: LessonCatalogItem,
    markdownBody: string,
    score: number,
  ): RetrievedLessonContext['matched'][number] => ({
    lesson,
    markdownBody: extractRelevantMarkdownWindow(markdownBody || lesson.lessonBodyText || '', query, 1400),
    score,
    fullImageR2Key: imageR2KeyForLesson(bundle.entry, lesson.imagePath),
  });

  if (typeof lessonIndex === 'number' && lessonIndex > 0) {
    const exact = catalog.find((l) => l.index === lessonIndex);
    if (exact) {
      const zone = catalog.filter((l) => Math.abs(l.index - exact.index) <= 1);
      const matched = zone.map((lesson) => {
        const mdChunk = mdByTitle.get(normalizeText(lesson.lessonPageName));
        const score = lesson.index === exact.index ? 100 : 42;
        return toMatch(lesson, mdChunk?.body || lesson.lessonBodyText || '', score);
      });
      matched.sort((a, b) => b.score - a.score);
      return {
        matched,
        tocSummary: tocLines.join('\n'),
      };
    }
  }

  const scored = catalog.map((lesson) => {
    const mdChunk = mdByTitle.get(normalizeText(lesson.lessonPageName));
    const titleScore = scoreTextMatch(query, lesson.lessonPageName || '') * 2.2;
    const bodyText = `${lesson.lessonBodyText || ''}\n${mdChunk?.body || ''}`;
    const bodyScore = scoreTextMatch(query, bodyText.slice(0, 4000));
    return {
      lesson,
      rawBody: mdChunk?.body || lesson.lessonBodyText || '',
      score: titleScore + bodyScore,
    };
  });

  scored.sort((a, b) => b.score - a.score);
  const top = scored.filter((s) => s.score > 0.6).slice(0, topK);

  /* No match means NO match: never hand the tutor the first lesson in the
     catalogue with a made-up score. An empty result triggers the refusal path. */
  const finalMatches = top.map((s) => toMatch(s.lesson, s.rawBody, s.score));

  return {
    matched: finalMatches,
    tocSummary: tocLines.join('\n'),
  };
}

export function buildImageApiUrl(r2Key: string): string {
  return `/api/r2/image?key=${encodeURIComponent(r2Key)}`;
}

export function buildPdfApiUrl(r2Key: string): string {
  return `/api/r2/pdf?key=${encodeURIComponent(r2Key)}`;
}

export function toMatchedSources(
  bundle: LoadedSubjectBundle,
  retrieved: RetrievedLessonContext,
): MatchedLessonSource[] {
  return retrieved.matched.map((m) => ({
    index: m.lesson.index,
    lessonPageName: m.lesson.lessonPageName.normalize('NFKC'),
    sourcePdfPage: m.lesson.sourcePdfPage,
    imagePath: m.lesson.imagePath,
    imageUrl: m.fullImageR2Key ? buildImageApiUrl(m.fullImageR2Key) : undefined,
    bookDisplayName: m.lesson.bookDisplayName,
    score: Number(m.score.toFixed(2)),
  }));
}

export function gradeFolderForAccess(stage?: string | null, className?: string | null): string | null {
  return r2GradeFolderForLock(stage, className);
}

/* ---------------- Book quality audit (OCR, missing pages, edition) ---------------- */

export interface SubjectQualityAudit {
  ok: boolean;
  bookPages: number | null;
  csvRows: number;
  missingPages: number[];
  garbledPages: Array<{ index: number; title: string; score: number; reason: string }>;
  edition: string | null;
  schoolYear: string | null;
  issues: string[];
}

/** Heuristic 0..1 quality of one extracted page/lesson text. */
export function textQualityScore(text: string): { score: number; reason: string } {
  const s = (text || '').trim();
  if (!s) return { score: 0, reason: 'empty page text' };
  const letters = [...s].filter((ch) => /\p{L}/u.test(ch));
  if (!letters.length) return { score: 0, reason: 'no letters extracted' };
  const arabic = letters.filter((ch) => /[\u0600-\u06FF]/.test(ch)).length;
  const ratio = arabic / letters.length;
  const words = s.split(/\s+/).filter(Boolean);
  const junk = words.filter((w) => !/[\u0600-\u06FF\p{L}]/u.test(w)).length / Math.max(1, words.length);
  const score = Math.max(0, Math.min(1, ratio - junk * 0.5));
  const reason =
    ratio < 0.35 ? 'low Arabic-letter ratio (possible OCR noise)' : junk > 0.45 ? 'many junk tokens' : '';
  return { score: Number(score.toFixed(2)), reason };
}

/**
 * Cross-check the extracted book against its CSV page map: page-count gaps,
 * pages whose text is too garbled to teach from, and the edition/year.
 */
export function auditSubjectBundle(bundle: LoadedSubjectBundle): SubjectQualityAudit {
  const md = bundle.markdownText || '';
  const bookPages = Number(yamlField(md, 'pages')) || null;
  const rows = parseCsvRows(bundle.csvText || '');
  const csvPages = rows.map((r) => r.page).filter((n) => Number.isFinite(n) && n > 0);
  const maxPage = Math.max(bookPages || 0, ...csvPages, 0);
  const present = new Set(csvPages);

  const missingPages: number[] = [];
  for (let p = 1; p <= Math.min(maxPage, 300); p++) {
    if (!present.has(p)) missingPages.push(p);
  }

  const garbledPages: SubjectQualityAudit['garbledPages'] = [];
  for (const chunk of bundle.markdownChunks) {
    const q = textQualityScore(chunk.body);
    if (chunk.body.trim().length >= 40 && (q.score < 0.3 || q.reason)) {
      garbledPages.push({
        index: chunk.index,
        title: chunk.title,
        score: q.score,
        reason: q.reason || 'low quality',
      });
    }
  }

  const editionMatch = md.match(/الطبعة\s+([^\n.]{0,40})/);
  const yearMatch = md.match(/(1[34]\d\d)\s*هـ\s*\/\s*(\d{4})\s*م/);

  const issues: string[] = [];
  if (bookPages && csvPages.length && csvPages.length < bookPages * 0.5) {
    issues.push('CSV covers far fewer pages than the PDF');
  }
  if (missingPages.length > Math.max(5, maxPage * 0.2)) {
    issues.push('many pages missing from the CSV map');
  }
  if (garbledPages.length) {
    issues.push(`${garbledPages.length} lesson page(s) with weak extracted text`);
  }

  return {
    ok: issues.length === 0,
    bookPages,
    csvRows: rows.length,
    missingPages,
    garbledPages: garbledPages.slice(0, 20),
    edition: editionMatch ? editionMatch[1].trim() : null,
    schoolYear: yearMatch ? yearMatch[2] : null,
    issues,
  };
}

export function r2KeyBelongsToLock(
  key: string,
  stage: string,
  className: string,
): boolean {
  const folder = (key || '').split('/')[0] || '';
  const lock = lockForR2GradeFolder(folder);
  if (!lock) return false;
  return normalizeText(lock.stage) === normalizeText(stage) &&
    normalizeText(lock.className) === normalizeText(className);
}
