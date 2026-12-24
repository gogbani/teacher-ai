/** Cloudflare Worker bindings for ai-teacher-backend. */
export interface Env {
  DB: D1Database;
  LESSONS_BUCKET: R2Bucket;
  VECTORIZE: VectorizeIndex;
  AI: Ai;
  /** Workers KV cache for repeated AI prompts (token saving). */
  AI_CACHE?: KVNamespace;
  /** R2 archive of every AI response (bucket `lessons-response`). */
  AI_RESPONSES?: R2Bucket;
  FRONTEND?: Fetcher;
  ENVIRONMENT?: string;
  FRONTEND_WEBHOOK_URL?: string;
  WEBHOOK_SECRET?: string;
  BACKEND_API_KEY?: string;
  GEMINI_API_KEY?: string;
  GEMINI_BASE_URL?: string;
  GEMINI_MODEL?: string;
  GEMINI_COMPLEX_MODEL?: string;
  GEMINI_FALLBACK_MODEL?: string;
  GEMINI_FALLBACK_MODELS?: string;
  /** Gemini Flash TTS model (default gemini-2.5-flash-preview-tts). */
  GEMINI_TTS_MODEL?: string;
  /** Per-attempt abort budget for Gemini TTS in ms (default 25000). */
  GEMINI_TTS_TIMEOUT_MS?: string;
  /** Prebuilt TTS voice (default Kore). */
  GEMINI_TTS_VOICE?: string;
  /** BCP-47 language for TTS (default ar-IQ, Iraqi Arabic). */
  GEMINI_TTS_LANGUAGE?: string;
  /** Optional local edge-tts HTTP endpoint used as the TTS fallback. */
  EDGE_TTS_URL?: string;
  /** When to attach the official PDF to Gemini: always | weak | off (default weak). */
  PDF_INLINE_MODE?: string;
  /** Max PDF size to inline, in bytes (default 6 MB). */
  PDF_INLINE_MAX_BYTES?: string;
  /** MINIMAL | LOW | MEDIUM | HIGH — chat should stay MINIMAL to avoid silent hangs. */
  GEMINI_THINKING_LEVEL?: string;
  /** Per-attempt abort budget in ms (default 180000). */
  GEMINI_REQUEST_TIMEOUT_MS?: string;
  CLOUDFLARE_ACCOUNT_ID?: string;
  AI_GATEWAY_ID?: string;
  /** Cloudflare token with AI Gateway Run — sent as cf-aig-authorization on gateway.ai.cloudflare.com. */
  AI_GATEWAY_TOKEN?: string;
  /** cf-aig-cache-ttl seconds for cacheable (non-stream) Gemini calls. */
  AI_GATEWAY_CACHE_TTL?: string;
  /** Days to keep archived AI responses in R2 `lessons-response` (default 90). */
  RETENTION_AI_RESPONSE_DAYS?: string;
  /** Days to keep chat sessions/messages (default 365). */
  RETENTION_CHAT_DAYS?: string;
  /** Enforce email ownership before locking a curriculum (default off). */
  REQUIRE_EMAIL_VERIFICATION?: string;
  /** Echo verification tokens in API responses (local testing only). */
  EMAIL_VERIFICATION_DEBUG?: string;
  SESSION_SECRET?: string;
  TEST_AUTH?: string;
  TEST_SESSION_SECRET?: string;
}

export interface StudentRecord {
  id: string;
  email: string;
  account_id?: string | null;
  level: string;
  grade: string;
  class_name: string;
  preferred_lang: string;
  created_at: string;
  updated_at: string;
}

export interface SessionRecord {
  id: string;
  student_id: string | null;
  level: string;
  grade: string;
  subject: string;
  subject_path: string;
  lesson_index?: number | null;
  lesson_topic?: string | null;
  mode: string;
  lang: string;
  title: string;
  created_at: string;
  updated_at: string;
}

export interface MessageRecord {
  id: string;
  session_id: string;
  role: string;
  content: string;
  steps_json?: string | null;
  metadata_json?: string | null;
  created_at: string;
}

export interface PromptIndexEntry {
  subjectId?:number;
  bookCount?:number;
  grade?:{id:string;level:string;stage:string;className:string;labels:{ar:string;en:string;de:string}};
  subjectPath: string;
  r2Key: string;
  lessonCount: number;
  gradeFolder?: string;
  subject?: string;
  markdownFiles?: string[];
  csvFiles?: string[];
  pdfFiles?: string[];
  /** Plain-text sources (.txt) in the same subject folder. */
  textFiles?: string[];
  [key: string]: unknown;
}

export interface PromptFilesIndex {
  version?: number;
  count?: number;
  updatedAt: string;
  files: PromptIndexEntry[];
}

export interface LessonCatalogItem {
  bookId?:number;
  bookEtag?:string;
  guide?:import('./services/teacherGuide').TeacherGuide;
  pageOnly?:boolean;
  pdfKey?: string;
  sourceMarkdown?: string;
  part?: string;
  chapter?: string;
  index: number;
  lessonPageName: string;
  sourcePdfPage?: number;
  sourcePages?: number[];
  imagePage?: number;
  imagePath?: string;
  imageCaption?: string;
  bookDisplayName?: string;
  lessonBodyText?: string;
  ocrReliesOnImage?: boolean;
  [key: string]: unknown;
}

export interface SubjectPromptPack {
  systemPrompt?: string;
  contentPolicy?: {
    scope?: string;
    summary?: string;
    style?: string[];
    forbidden?: string[];
    ifMissingInBook?: string;
  };
  label?: {
    stage?: string;
    className?: string;
    subject?: string;
  };
  lessonCatalog?: LessonCatalogItem[];
  sourceDependencies?: {
    books?: Array<{
      bookId?:number;
      pdfSource?: string;
      markdownFile?: string;
      pdfPageCount?: number;
      authority?: string;
    }>;
  };
  [key: string]: unknown;
}

export interface MatchedLessonSource {
  pdfUrl?: string;
  index: number;
  lessonPageName: string;
  sourcePdfPage?: number;
  sourcePages?: number[];
  imagePage?: number;
  imagePath?: string;
  imageUrl?: string;
  bookDisplayName?: string;
  score?: number;
}

export interface WhiteboardBlock {
  type: 'heading' | 'text' | 'formula' | 'diagram' | 'table' | 'accent';
  column: 1 | 2 | 3;
  order: number;
  speech?: string;
  text?: string;
  formula?: string;
  circlePart?: string;
  isFinal?: boolean;
  accentKind?: 'underline' | 'arrow' | 'check';
  table?: { headers?: string[]; rows?: string[][] };
  diagram?: {
    kind?: string;
    title?: string;
    labels?: string[];
    values?: number[];
    xValues?: number[];
  };
  image_key?: string;
}

export interface TutorResponsePayload {
  title: string;
  reply: string;
  introSpeech: string;
  steps: string[];
  blocks: WhiteboardBlock[];
  implicit_question?: string;
  implicit_answer?: string;
  /** Prompt for the AI explanatory image (second image on the board). */
  illustration_prompt?: string;
  /** Data URL of the generated explanatory image, filled by the backend. */
  illustrationUrl?: string;
  source?: {
    subjectPath: string;
    stage: string;
    className: string;
    subject: string;
    bookDisplayName?: string;
    pdfKey?: string;
    pdfUrl?: string;
    matchedLessons?: MatchedLessonSource[];
  };
}
