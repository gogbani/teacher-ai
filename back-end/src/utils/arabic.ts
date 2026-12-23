/**
 * Arabic/multilingual text normalization and Iraqi curriculum mapping utilities.
 * Handles NFKC folding so Arabic Presentation Forms (e.g. "اﻻﻋﺪاد") normalize
 * cleanly to standard keyboard Arabic ("الاعداد") for reliable lesson matching.
 */

const ARABIC_DIACRITICS = /[\u064B-\u065F\u0670\u06D6-\u06ED]/g;
const PUNCTUATION_RE = /[^\p{L}\p{N}\s+\-*/=^()]/gu;

export function normalizeText(input: string): string {
  if (!input) return '';
  return input
    .normalize('NFKC')
    .replace(ARABIC_DIACRITICS, '')
    .replace(/ـ/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .toLowerCase()
    .replace(PUNCTUATION_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const STOP_WORDS = new Set([
  'في', 'من', 'على', 'الى', 'عن', 'مع', 'هذا', 'هذه', 'ذلك', 'تلك',
  'التي', 'الذي', 'ما', 'ماذا', 'كيف', 'هل', 'او', 'و', 'ثم', 'ان', 'أن',
  'اشرح', 'شرح', 'درس', 'صفحه', 'صفحة', 'كتاب', 'موضوع', 'اريد', 'اتعلم',
  'explain', 'lesson', 'chapter', 'unit', 'about', 'what', 'how', 'the', 'is', 'are', 'to', 'of', 'and', 'in',
]);

export function tokenize(input: string): string[] {
  const norm = normalizeText(input);
  if (!norm) return [];
  const tokens = norm.split(' ').filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
  return Array.from(new Set(tokens));
}

export function scoreTextMatch(query: string, candidate: string): number {
  const normQ = normalizeText(query);
  const normC = normalizeText(candidate);
  if (!normQ || !normC) return 0;

  let score = 0;
  if (normC.includes(normQ)) {
    score += 14;
  }

  const qTokens = tokenize(query);
  if (!qTokens.length) return score;

  const cTokens = new Set(tokenize(candidate));
  let hits = 0;
  for (const tok of qTokens) {
    if (cTokens.has(tok)) {
      hits += 2.5;
    } else if ([...cTokens].some((ct) => tokenMatches(ct, tok))) {
      /* Spelling slips (الرياضه/الرياضة already folded; edits remain). */
      hits += 1.75;
    } else if (normC.includes(tok)) {
      hits += 1.25;
    }
  }
  return score + hits / Math.sqrt(qTokens.length);
}

/* ---------------- Iraqi dialect & spelling tolerant query ---------------- */

/** Iraqi-dialect words → MSA equivalents. Keys are already normalized. */
export const IRAQI_DIALECT_MAP: Record<string, string> = {
  شنو: 'ماذا',
  شكو: 'ماذا',
  شلون: 'كيف',
  اشلون: 'كيف',
  ليش: 'لماذا',
  لويش: 'لماذا',
  وين: 'اين',
  هسه: 'الان',
  هسا: 'الان',
  اكو: 'يوجد',
  ماكو: 'لا يوجد',
  اكدر: 'استطيع',
  ماكدر: 'لا استطيع',
  اريد: 'اريد',
  هيج: 'هكذا',
  هيك: 'هكذا',
  شقد: 'كم',
  شكد: 'كم',
  اشكد: 'كم',
  شلونها: 'كيف',
  افتهمت: 'فهمت',
  مفهمت: 'لم افهم',
  وضحلي: 'وضح لي',
  اشرحلي: 'اشرح لي',
  طلعلي: 'استخرج لي',
  كمل: 'اكمل',
  كال: 'قال',
  كلت: 'قلت',
  باجر: 'غدا',
  اشقد: 'كم',
  جم: 'كم',
  هاي: 'هذه',
  هذول: 'هؤلاء',
  منو: 'من',
  باچر: 'غدا',
  گال: 'قال',
  گلت: 'قلت',
  عدنا: 'عندنا',
  چا: 'قد',
  چي: 'ماذا',
  ماچي: 'لا شيء',
  هاو: 'خذ',
  اني: 'انا',
  احنا: 'نحن',
  انتو: 'انتم',
  هما: 'هم',
};

/** Colloquial letter forms typed by students → standard letters. */
const IRAQI_LETTERS: Array<[RegExp, string]> = [
  [/گ/g, 'ك'],
  [/چ/g, 'ج'],
  [/ڤ/g, 'ف'],
  [/پ/g, 'ب'],
];

/** Common misspellings → correct word (normalized keys). */
const SPELLING_FIXES: Record<string, string> = {
  هاذا: 'هذا',
  هاذي: 'هذه',
  ذالك: 'ذلك',
  لاكن: 'لكن',
  انشالله: 'ان شاء الله',
  انشاءالله: 'ان شاء الله',
  الرياضه: 'الرياضيات',
  الدرس: 'الدرس',
};

/**
 * Canonical + expanded forms of a pupil question for retrieval.
 * `expanded` keeps both the MSA reading and the original wording so the
 * bge-m3 embedding sees either vocabulary.
 */
export function expandStudentQuery(input: string): {
  canonical: string;
  expanded: string;
  tokens: string[];
} {
  let text = input || '';
  for (const [re, rep] of IRAQI_LETTERS) text = text.replace(re, rep);
  const norm = normalizeText(text);
  const words = norm.split(' ').filter(Boolean);
  const canonicalWords = words.map((w) => SPELLING_FIXES[w] ?? IRAQI_DIALECT_MAP[w] ?? w);
  const canonical = canonicalWords.join(' ');
  const expanded = canonical === norm ? norm : `${canonical} ${norm}`;
  const tokens = Array.from(
    new Set(canonical.split(' ').filter((t) => t.length >= 2 && !STOP_WORDS.has(t))),
  );
  return { canonical, expanded, tokens };
}

/** Levenshtein distance, early-exit friendly for short words. */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 1) return 2;
  const prev = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(
        prev[j] + 1,
        prev[j - 1] + 1,
        diag + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      diag = tmp;
    }
  }
  return prev[b.length];
}

/** Fuzzy token equality that tolerates one edit in longer words. */
export function tokenMatches(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (short.length < 4 || long.length - short.length > 1) return false;
  return editDistance(short, long) <= 1;
}

/** Map frontend grade slugs (from signup.html / js/signup.js) to R2 stage + className */
export const GRADE_TO_R2: Record<string, { stage: string; className: string }> = {
  'primary-1': { stage: 'الابتدائية', className: 'الصف الأول' },
  'primary-2': { stage: 'الابتدائية', className: 'الصف الثاني' },
  'primary-3': { stage: 'الابتدائية', className: 'الصف الثالث' },
  'primary-4': { stage: 'الابتدائية', className: 'الصف الرابع' },
  'primary-5': { stage: 'الابتدائية', className: 'الصف الخامس' },
  'primary-6': { stage: 'الابتدائية', className: 'الصف السادس' },
  'middle-1': { stage: 'المتوسطة', className: 'الصف الأول' },
  'middle-2': { stage: 'المتوسطة', className: 'الصف الثاني' },
  'middle-3': { stage: 'المتوسطة', className: 'الصف الثالث' },
  'high-4': { stage: 'الإعدادية', className: 'الرابع علمي' },
  'high-4-sci': { stage: 'الإعدادية', className: 'الرابع علمي' },
  'high-4-lit': { stage: 'الإعدادية', className: 'الرابع أدبي' },
  'high-5': { stage: 'الإعدادية', className: 'الخامس علمي' },
  'high-5-sci': { stage: 'الإعدادية', className: 'الخامس علمي' },
  'high-5-lit': { stage: 'الإعدادية', className: 'الخامس أدبي' },
  'high-6': { stage: 'الإعدادية', className: 'السادس علمي' },
  'high-6-sci': { stage: 'الإعدادية', className: 'السادس علمي' },
  'high-6-lit': { stage: 'الإعدادية', className: 'السادس أدبي' },
};

export const LEVEL_TO_STAGE: Record<string, string> = {
  primary: 'الابتدائية',
  middle: 'المتوسطة',
  high: 'الإعدادية',
};

/** Map frontend subject slugs to likely Arabic subject names in R2 */
export const SUBJECT_SLUG_CANDIDATES: Record<string, string[]> = {
  math: ['الرياضيات'],
  physics: ['الفيزياء'],
  chemistry: ['الكيمياء'],
  biology: ['الأحياء'],
  science: ['العلوم'],
  arabic: ['اللغة العربية', 'قواعد اللغة العربية', 'القراءة', 'قراءتي'],
  english: ['اللغة الإنكليزية'],
  french: ['اللغة الفرنسية'],
  kurdish: ['اللغة الكردية'],
  islamic: ['التربية الإسلامية'],
  ethics: ['التربية الأخلاقية'],
  social: ['الاجتماعيات'],
  history: ['التاريخ'],
  geography: ['الجغرافية'],
  economics: ['الاقتصاد'],
  philosophy: ['الفلسفة'],
  sociology: ['علم الاجتماع'],
  computer: ['الحاسوب'],
  earth: ['علم الأرض'],
};

/**
 * R2 `lessons` bucket top-level folders (uploaded 2026-12-20) mapped onto
 * the frontend lock names (stage + className). Folder spelling is exact,
 * including the double space in السادس علمي and the ابتداىي typo.
 */
export const R2_GRADE_FOLDERS: Array<{
  folder: string;
  stage: string;
  className: string;
}> = [
  { folder: 'الصف الاول ابتداىي', stage: 'الابتدائية', className: 'الصف الأول' },
  { folder: 'كتب الثاني ابتدائي', stage: 'الابتدائية', className: 'الصف الثاني' },
  { folder: 'الصف الثالث الابتدائي', stage: 'الابتدائية', className: 'الصف الثالث' },
  { folder: 'كتب الرابع الابتدائي', stage: 'الابتدائية', className: 'الصف الرابع' },
  { folder: 'كتب الخامس الابتدائي', stage: 'الابتدائية', className: 'الصف الخامس' },
  { folder: 'كتب اسادس الابتدائي', stage: 'الابتدائية', className: 'الصف السادس' },
  { folder: 'كتب الاول متوسط', stage: 'المتوسطة', className: 'الصف الأول' },
  { folder: 'كتب الثاني متوسط', stage: 'المتوسطة', className: 'الصف الثاني' },
  { folder: 'كتب الثالث متوسط', stage: 'المتوسطة', className: 'الصف الثالث' },
  { folder: 'كتب المرحلة الاعدادية الرابع علمي', stage: 'الإعدادية', className: 'الرابع علمي' },
  { folder: 'كتب المرحلة الاعدادية الرابع ادبي', stage: 'الإعدادية', className: 'الرابع أدبي' },
  { folder: 'كتب المرحلة الاعدادية الخامس علمي', stage: 'الإعدادية', className: 'الخامس علمي' },
  { folder: 'كتب المرحلة الاعدادية الخامس ادبي', stage: 'الإعدادية', className: 'الخامس أدبي' },
  { folder: 'كتب المرحلة الاعدادية  السادس علمي', stage: 'الإعدادية', className: 'السادس علمي' },
  { folder: 'كتب المرحلة الاعدادية السادس ادبي', stage: 'الإعدادية', className: 'السادس أدبي' },
];

export function lockForR2GradeFolder(
  folder: string,
): { stage: string; className: string } | null {
  const exact = R2_GRADE_FOLDERS.find((g) => g.folder === folder);
  if (exact) return { stage: exact.stage, className: exact.className };
  const norm = normalizeText(folder);
  const fuzzy = R2_GRADE_FOLDERS.find((g) => normalizeText(g.folder) === norm);
  return fuzzy ? { stage: fuzzy.stage, className: fuzzy.className } : null;
}

export function r2GradeFolderForLock(stage?: string | null, className?: string | null): string | null {
  if (!stage || !className) return null;
  const stageNorm = normalizeText(stage);
  const classNorm = normalizeText(className);
  const hit = R2_GRADE_FOLDERS.find(
    (g) => normalizeText(g.stage) === stageNorm && normalizeText(g.className) === classNorm,
  );
  return hit?.folder || null;
}

export const STAGE_LABELS: Record<string, { ar: string; en: string; de: string }> = {
  'الابتدائية': { ar: 'المرحلة الابتدائية', en: 'Primary school', de: 'Grundschule' },
  'المتوسطة': { ar: 'المرحلة المتوسطة', en: 'Intermediate school', de: 'Mittelschule' },
  'الإعدادية': { ar: 'المرحلة الإعدادية', en: 'Preparatory school', de: 'Oberschule' },
};

export function inferSubjectCategory(subjectName: string): string {
  const n = normalizeText(subjectName);
  if (n.includes('رياضيات')) return 'math';
  if (n.includes('فيزياء')) return 'physics';
  if (n.includes('كيمياء')) return 'chemistry';
  if (n.includes('احياء')) return 'biology';
  if (n.includes('علوم') || n.includes('ارض')) return 'science';
  if (n.includes('انكليز') || n.includes('فرنس') || n.includes('كرد')) return 'english';
  return 'arabic';
}

