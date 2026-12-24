/**
 * D1 data access + canonical schema for Lysna accounts, auth sessions,
 * curriculum lock fields (on accounts), chat sessions, and history.
 *
 * Binding: wrangler.toml `[[d1_databases]] binding = "DB"`.
 * Call `ensureSchema(env.DB)` from `/api/health` so local/dev DBs stay aligned.
 */
import type { Env, MessageRecord, SessionRecord, StudentRecord } from '../types';

/** Canonical DDL — keep in sync with every query in this module + auth modules. */
export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  email_verified INTEGER NOT NULL DEFAULT 0,
  password_hash TEXT,
  level TEXT,
  locked_stage TEXT,
  locked_class TEXT,
  locked_at TEXT,
  last_login_at TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS auth_sessions (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  last_seen_at TEXT,
  user_agent TEXT,
  ip TEXT
);

CREATE TABLE IF NOT EXISTS students (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  account_id TEXT,
  level TEXT NOT NULL DEFAULT '',
  grade TEXT NOT NULL DEFAULT '',
  class_name TEXT NOT NULL DEFAULT '',
  preferred_lang TEXT NOT NULL DEFAULT 'ar',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  student_id TEXT,
  level TEXT NOT NULL DEFAULT '',
  grade TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL DEFAULT '',
  subject_path TEXT NOT NULL DEFAULT '',
  mode TEXT NOT NULL DEFAULT 'step_by_step',
  lang TEXT NOT NULL DEFAULT 'ar',
  title TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  steps_json TEXT,
  metadata_json TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS lesson_progress (
  id TEXT PRIMARY KEY,
  student_id TEXT,
  session_id TEXT,
  subject_path TEXT NOT NULL,
  topic TEXT NOT NULL,
  lesson_page_name TEXT,
  image_key TEXT,
  lang TEXT NOT NULL DEFAULT 'ar',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS issued_exercises (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL,
  subject_path TEXT NOT NULL,
  lesson_index INTEGER NOT NULL,
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  source_revision TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS issued_lookup ON issued_exercises(student_id,subject_path,lesson_index,created_at);
CREATE INDEX IF NOT EXISTS issued_expiry ON issued_exercises(created_at);
CREATE TABLE IF NOT EXISTS practice_attempts (
  id TEXT PRIMARY KEY,
  session_id TEXT,
  student_id TEXT,
  subject_path TEXT NOT NULL DEFAULT '',
  question TEXT NOT NULL,
  student_answer TEXT,
  expected_answer TEXT,
  is_correct INTEGER NOT NULL DEFAULT 0,
  feedback TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS practice_by_student_book ON practice_attempts(student_id,subject_path,created_at);

CREATE TABLE IF NOT EXISTS ai_usage_logs (
  id TEXT PRIMARY KEY,
  session_id TEXT,
  endpoint TEXT NOT NULL,
  subject_path TEXT,
  model TEXT NOT NULL,
  prompt_tokens INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_response_cache (
  cache_key TEXT PRIMARY KEY,
  endpoint TEXT NOT NULL,
  model TEXT NOT NULL,
  r2_key TEXT NOT NULL DEFAULT '',
  prompt_tokens INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  hits INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  last_hit_at TEXT
);

CREATE TABLE IF NOT EXISTS auth_throttle (
  key TEXT PRIMARY KEY,
  failures INTEGER NOT NULL DEFAULT 0,
  window_started_at TEXT NOT NULL,
  locked_until TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS curriculum_books (
  subject_path TEXT NOT NULL,
  book_key TEXT NOT NULL,
  file_name TEXT NOT NULL DEFAULT '',
  edition TEXT,
  school_year TEXT,
  pages INTEGER,
  content_hash TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (subject_path, book_key)
);

CREATE TABLE IF NOT EXISTS curriculum_index_state (
  r2_key TEXT PRIMARY KEY,
  content_hash TEXT NOT NULL,
  vector_ids TEXT NOT NULL DEFAULT '[]',
  chunks INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  snapshot_json TEXT,
  indexed_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS curriculum_index_history (
  id TEXT PRIMARY KEY,
  r2_key TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  vector_ids TEXT NOT NULL DEFAULT '[]',
  chunks INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL,
  snapshot_json TEXT,
  replaced_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS email_verifications (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_auth_sessions_account ON auth_sessions(account_id);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires ON auth_sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_students_account ON students(account_id);
CREATE INDEX IF NOT EXISTS idx_sessions_student ON sessions(student_id);
CREATE INDEX IF NOT EXISTS idx_sessions_updated ON sessions(updated_at);
CREATE INDEX IF NOT EXISTS idx_messages_session ON messages(session_id);
CREATE INDEX IF NOT EXISTS idx_lesson_progress_student ON lesson_progress(student_id);
CREATE INDEX IF NOT EXISTS idx_ai_cache_created ON ai_response_cache(created_at);
CREATE INDEX IF NOT EXISTS idx_auth_throttle_updated ON auth_throttle(updated_at);
CREATE INDEX IF NOT EXISTS idx_index_history_key ON curriculum_index_history(r2_key, version);
CREATE INDEX IF NOT EXISTS idx_books_subject ON curriculum_books(subject_path);
CREATE INDEX IF NOT EXISTS idx_email_verifications_account ON email_verifications(account_id);
`.trim();

let schemaReady: Promise<void> | null = null;

/** Idempotent CREATE TABLE / INDEX for all app tables. Safe to call often. */
export async function ensureSchema(db: D1Database): Promise<void> {
  if (!schemaReady) {
    schemaReady = (async () => {
      const statements = SCHEMA_SQL.split(';')
        .map((s) => s.trim())
        .filter(Boolean);
      // One D1 request for the idempotent schema and the existing columns.
      // Cold isolates should not issue dozens of separate DDL round trips.
      const tables=['practice_attempts','accounts','students','sessions','ai_usage_logs'];
      let existing: Set<string> | undefined;
      if (typeof db.batch==='function') {
        try {
          const results=await db.batch<{name:string}>([
            ...statements.map(sql=>db.prepare(sql)),
            ...tables.map(table=>db.prepare('PRAGMA table_info('+table+')'))
          ]);
          existing=new Set(tables.flatMap((table,i)=>results[statements.length+i].results.map(col=>table+'.'+col.name)));
        } catch {
          console.warn('Schema batch unavailable, using individual statements');
        }
      }
      if (!existing) {
        for (const sql of statements) await db.prepare(sql).run();
      }
      /* Additive columns for DBs created before curriculum lock / account link. */
      const alters = [
        'ALTER TABLE practice_attempts ADD COLUMN lesson_index INTEGER',
        'ALTER TABLE practice_attempts ADD COLUMN score INTEGER',
        'ALTER TABLE practice_attempts ADD COLUMN error_type TEXT',
        'ALTER TABLE accounts ADD COLUMN password_hash TEXT',
        'ALTER TABLE accounts ADD COLUMN level TEXT',
        'ALTER TABLE accounts ADD COLUMN locked_stage TEXT',
        'ALTER TABLE accounts ADD COLUMN locked_class TEXT',
        'ALTER TABLE accounts ADD COLUMN locked_at TEXT',
        'ALTER TABLE accounts ADD COLUMN last_login_at TEXT',
        'ALTER TABLE students ADD COLUMN account_id TEXT',
        'ALTER TABLE sessions ADD COLUMN subject_path TEXT',
        'ALTER TABLE sessions ADD COLUMN lesson_index INTEGER',
        'ALTER TABLE sessions ADD COLUMN lesson_topic TEXT',
        'ALTER TABLE ai_usage_logs ADD COLUMN stages_json TEXT',
      ];
      for (const sql of alters) {
        const parts=sql.split(' ');
        if (existing?.has(parts[2]+'.'+parts[5])) continue;
        try {
          await db.prepare(sql).run();
        } catch (error) {
          if (!/duplicate column name/i.test(String(error))) throw error;
        }
      }
    })().catch((err) => {
      schemaReady = null;
      throw err;
    });
  }
  return schemaReady;
}

export async function upsertStudent(
  db: D1Database,
  input: {
    email: string;
    level?: string;
    grade?: string;
    className?: string;
    preferredLang?: string;
  },
): Promise<StudentRecord> {
  const email = input.email.trim().toLowerCase();
  const now = new Date().toISOString();
  const existing = await db
    .prepare('SELECT * FROM students WHERE email = ?')
    .bind(email)
    .first<StudentRecord>();

  if (existing) {
    const level = input.level ?? existing.level;
    const grade = input.grade ?? existing.grade;
    const className = input.className ?? existing.class_name ?? '';
    const lang = input.preferredLang ?? existing.preferred_lang ?? 'ar';
    await db
      .prepare(
        'UPDATE students SET level = ?, grade = ?, class_name = ?, preferred_lang = ?, updated_at = ? WHERE id = ?',
      )
      .bind(level, grade, className, lang, now, existing.id)
      .run();
    return {
      ...existing,
      level,
      grade,
      class_name: className,
      preferred_lang: lang,
      updated_at: now,
    };
  }

  const id = crypto.randomUUID();
  const record: StudentRecord = {
    id,
    email,
    level: input.level || '',
    grade: input.grade || '',
    class_name: input.className || '',
    preferred_lang: input.preferredLang || 'ar',
    created_at: now,
    updated_at: now,
  };
  await db
    .prepare(
      'INSERT INTO students (id, email, level, grade, class_name, preferred_lang, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .bind(
      record.id,
      record.email,
      record.level,
      record.grade,
      record.class_name,
      record.preferred_lang,
      record.created_at,
      record.updated_at,
    )
    .run();

  return record;
}

export async function getStudentByEmail(
  db: D1Database,
  email: string,
): Promise<StudentRecord | null> {
  return db
    .prepare('SELECT * FROM students WHERE email = ?')
    .bind(email.trim().toLowerCase())
    .first<StudentRecord>();
}

export async function ensureSession(
  db: D1Database,
  input: {
    sessionId?: string;
    studentId?: string | null;
    level?: string;
    grade?: string;
    subject?: string;
    subjectPath?: string;
    lessonIndex?: number;
    lessonTopic?: string;
    mode?: string;
    lang?: string;
    title?: string;
  },
): Promise<SessionRecord> {
  const now = new Date().toISOString();
  if (input.sessionId) {
    const existing = await db
      .prepare('SELECT * FROM sessions WHERE id = ?')
      .bind(input.sessionId)
      .first<SessionRecord>();
    if (existing) {
      const nextSubjectPath = input.subjectPath || existing.subject_path;
      const nextSubject = input.subject || existing.subject;
      const nextLessonIndex =
        typeof input.lessonIndex === 'number' && input.lessonIndex > 0
          ? input.lessonIndex
          : existing.lesson_index ?? null;
      const nextLessonTopic = input.lessonTopic || existing.lesson_topic || '';
      const nextMode = input.mode || existing.mode;
      const nextLang = input.lang || existing.lang;
      const nextTitle = existing.title || input.title || '';
      await db
        .prepare(
          'UPDATE sessions SET subject = ?, subject_path = ?, lesson_index = ?, lesson_topic = ?, mode = ?, lang = ?, title = ?, updated_at = ? WHERE id = ?',
        )
        .bind(
          nextSubject,
          nextSubjectPath,
          nextLessonIndex,
          nextLessonTopic,
          nextMode,
          nextLang,
          nextTitle,
          now,
          existing.id,
        )
        .run();
      return {
        ...existing,
        subject: nextSubject,
        subject_path: nextSubjectPath,
        lesson_index: nextLessonIndex,
        lesson_topic: nextLessonTopic,
        mode: nextMode,
        lang: nextLang,
        title: nextTitle,
        updated_at: now,
      };
    }
  }

  /* The id is always server-generated: a client-supplied id that does not
     name an existing session must never be adopted (id squatting). */
  const id = crypto.randomUUID();
  const session: SessionRecord = {
    id,
    student_id: input.studentId ?? null,
    level: input.level || '',
    grade: input.grade || '',
    subject: input.subject || '',
    subject_path: input.subjectPath || '',
    lesson_index:
      typeof input.lessonIndex === 'number' && input.lessonIndex > 0 ? input.lessonIndex : null,
    lesson_topic: input.lessonTopic || '',
    mode: input.mode || 'step_by_step',
    lang: input.lang || 'ar',
    title: input.title || '',
    created_at: now,
    updated_at: now,
  };
  await db
    .prepare(
      'INSERT INTO sessions (id, student_id, level, grade, subject, subject_path, lesson_index, lesson_topic, mode, lang, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .bind(
      session.id,
      session.student_id,
      session.level,
      session.grade,
      session.subject,
      session.subject_path,
      session.lesson_index,
      session.lesson_topic,
      session.mode,
      session.lang,
      session.title,
      session.created_at,
      session.updated_at,
    )
    .run();

  return session;
}

export async function updateSessionTitle(
  db: D1Database,
  sessionId: string,
  title: string,
): Promise<void> {
  if (!title.trim()) return;
  await db
    .prepare("UPDATE sessions SET title = ?, updated_at = ? WHERE id = ? AND (title IS NULL OR title = '')")
    .bind(title.trim().slice(0, 140), new Date().toISOString(), sessionId)
    .run();
}

/**
 * List chat sessions for a student. studentId is required — never returns
 * global history (that was the previous anonymous leak).
 */
export async function listSessions(
  db: D1Database,
  studentId: string,
  limit = 20,
): Promise<SessionRecord[]> {
  const res = await db
    .prepare('SELECT * FROM sessions WHERE student_id = ? ORDER BY updated_at DESC LIMIT ?')
    .bind(studentId, limit)
    .all<SessionRecord>();
  return res.results || [];
}

export function getSessionHeader(db:D1Database,id:string) {
  return db.prepare('SELECT * FROM sessions WHERE id=?').bind(id).first<SessionRecord>();
}

export async function getSessionWithMessages(
  db: D1Database,
  sessionId: string,
): Promise<{ session: SessionRecord | null; messages: MessageRecord[] }> {
  const session = await db
    .prepare('SELECT * FROM sessions WHERE id = ?')
    .bind(sessionId)
    .first<SessionRecord>();
  if (!session) return { session: null, messages: [] };
  const msgs = await db
    .prepare('SELECT * FROM messages WHERE session_id = ? ORDER BY created_at ASC')
    .bind(sessionId)
    .all<MessageRecord>();
  return { session, messages: msgs.results || [] };
}

export async function deleteSessionById(db: D1Database, sessionId: string): Promise<boolean> {
  await db.prepare('DELETE FROM messages WHERE session_id = ?').bind(sessionId).run();
  const res = await db.prepare('DELETE FROM sessions WHERE id = ?').bind(sessionId).run();
  return (res.meta?.changes || 0) > 0;
}

export async function addMessage(
  db: D1Database,
  input: {
    sessionId: string;
    role: 'user' | 'assistant' | 'system';
    content: string;
    steps?: unknown;
    metadata?: unknown;
  },
): Promise<string> {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await db
    .prepare(
      'INSERT INTO messages (id, session_id, role, content, steps_json, metadata_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
    .bind(
      id,
      input.sessionId,
      input.role,
      input.content,
      input.steps ? JSON.stringify(input.steps) : null,
      input.metadata ? JSON.stringify(input.metadata) : null,
      now,
    )
    .run();
  return id;
}

export async function getRecentMessages(
  db: D1Database,
  sessionId: string,
  limit = 8,
): Promise<MessageRecord[]> {
  const res = await db
    .prepare(
      'SELECT * FROM (SELECT id, session_id, role, substr(content,1,600) AS content, created_at, rowid AS seq FROM messages WHERE session_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?) ORDER BY created_at ASC, seq ASC',
    )
    .bind(sessionId, limit)
    .all<MessageRecord>();
  return res.results || [];
}

export async function recordLessonProgress(
  db: D1Database,
  input: {
    studentId?: string | null;
    sessionId?: string | null;
    subjectPath: string;
    topic: string;
    lessonPageName?: string;
    imageKey?: string;
    lang?: string;
  },
): Promise<void> {
  await db
    .prepare(
      'INSERT INTO lesson_progress (id, student_id, session_id, subject_path, topic, lesson_page_name, image_key, lang, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .bind(
      crypto.randomUUID(),
      input.studentId ?? null,
      input.sessionId ?? null,
      input.subjectPath,
      input.topic,
      input.lessonPageName || null,
      input.imageKey || null,
      input.lang || 'ar',
      new Date().toISOString(),
    )
    .run();
}

export async function recordPracticeAttempt(
  db: D1Database,
  input: {
    sessionId?: string | null;
    studentId?: string | null;
    subjectPath?: string;
    question: string;
    studentAnswer?: string;
    expectedAnswer?: string;
    lessonIndex: number;
    score: number;
    errorType: string;
    isCorrect?: boolean;
    feedback?: string;
  },
): Promise<void> {
  await db
    .prepare(
      'INSERT INTO practice_attempts (id, session_id, student_id, subject_path, question, student_answer, expected_answer, is_correct, feedback, lesson_index, score, error_type, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .bind(
      crypto.randomUUID(),
      input.sessionId ?? null,
      input.studentId ?? null,
      input.subjectPath || '',
      input.question,
      input.studentAnswer || '',
      input.expectedAnswer || '',
      input.isCorrect ? 1 : 0,
      input.feedback || '',
      input.lessonIndex,
      input.score,
      input.errorType,
      new Date().toISOString(),
    )
    .run();
}

export async function logAiUsage(
  db: D1Database,
  input: {
    sessionId?: string | null;
    endpoint: string;
    subjectPath?: string | null;
    model: string;
    promptTokens?: number;
    completionTokens?: number;
    latencyMs?: number;
    status: 'ok' | 'error';
    /** Per-stage timings, stored as JSON for latency analysis. */
    stages?: Record<string, number> | null;
  },
): Promise<void> {
  await db
    .prepare(
      'INSERT INTO ai_usage_logs (id, session_id, endpoint, subject_path, model, prompt_tokens, completion_tokens, latency_ms, status, stages_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .bind(
      crypto.randomUUID(),
      input.sessionId ?? null,
      input.endpoint,
      input.subjectPath ?? null,
      input.model,
      input.promptTokens || 0,
      input.completionTokens || 0,
      input.latencyMs || 0,
      input.status,
      input.stages ? JSON.stringify(input.stages) : null,
      new Date().toISOString(),
    )
    .run();
}

export async function checkDbHealth(db: D1Database): Promise<boolean> {
  try {
    await ensureSchema(db);
    const row = await db.prepare('SELECT 1 AS ok').first<{ ok: number }>();
    return row?.ok === 1;
  } catch {
    return false;
  }
}

/** Smoke-test every core table is readable under the DB binding. */
export async function verifyDbBinding(db: D1Database): Promise<{
  ok: boolean;
  tables: Record<string, boolean>;
  error?: string;
}> {
  const tables = [
    'accounts',
    'auth_sessions',
    'students',
    'sessions',
    'messages',
    'lesson_progress',
    'practice_attempts',
    'issued_exercises',
    'ai_usage_logs',
    'ai_response_cache',
    'auth_throttle',
    'curriculum_books',
    'curriculum_index_state',
    'curriculum_index_history',
    'email_verifications',
  ];
  const result: Record<string, boolean> = {};
  try {
    await ensureSchema(db);
    for (const name of tables) {
      await db.prepare(`SELECT 1 AS ok FROM ${name} LIMIT 1`).first();
      result[name] = true;
    }
    return { ok: true, tables: result };
  } catch (err) {
    return {
      ok: false,
      tables: result,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function getStudentProgressSummary(
  db: D1Database,
  studentId: string,
  limit = 15,
): Promise<Array<Record<string, unknown>>> {
  const res = await db
    .prepare('SELECT * FROM lesson_progress WHERE student_id = ? ORDER BY created_at DESC LIMIT ?')
    .bind(studentId, limit)
    .all();
  return res.results || [];
}

/** Persist a password hash upgrade after successful legacy login. */
export async function updateAccountPasswordHash(
  db: D1Database,
  accountId: string,
  passwordHash: string,
): Promise<void> {
  await db
    .prepare('UPDATE accounts SET password_hash = ? WHERE id = ?')
    .bind(passwordHash, accountId)
    .run();
}

/* ---------------- Book versions & token/cost monitoring ---------------- */

export interface CurriculumBookRecord {
  subject_path: string;
  book_key: string;
  file_name: string;
  edition: string | null;
  school_year: string | null;
  pages: number | null;
  content_hash: string | null;
  updated_at: string;
}

/** Upsert one book's edition/year/hash (only rewritten when the hash changes). */
export async function upsertCurriculumBook(
  db: D1Database,
  input: {
    subjectPath: string;
    bookKey: string;
    fileName?: string;
    edition?: string | null;
    schoolYear?: string | null;
    pages?: number | null;
    contentHash?: string | null;
  },
): Promise<void> {
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO curriculum_books (subject_path, book_key, file_name, edition, school_year, pages, content_hash, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(subject_path, book_key) DO UPDATE SET
         file_name = excluded.file_name,
         edition = COALESCE(excluded.edition, curriculum_books.edition),
         school_year = COALESCE(excluded.school_year, curriculum_books.school_year),
         pages = COALESCE(excluded.pages, curriculum_books.pages),
         content_hash = COALESCE(excluded.content_hash, curriculum_books.content_hash),
         updated_at = CASE
           WHEN curriculum_books.content_hash IS excluded.content_hash THEN curriculum_books.updated_at
           ELSE excluded.updated_at
         END`,
    )
    .bind(
      input.subjectPath,
      input.bookKey,
      input.fileName || '',
      input.edition ?? null,
      input.schoolYear ?? null,
      input.pages ?? null,
      input.contentHash ?? null,
      now,
    )
    .run();
}

export async function listCurriculumBooks(
  db: D1Database,
  subjectPath?: string,
): Promise<CurriculumBookRecord[]> {
  const res = subjectPath
    ? await db
        .prepare('SELECT * FROM curriculum_books WHERE subject_path = ? ORDER BY book_key')
        .bind(subjectPath)
        .all<CurriculumBookRecord>()
    : await db.prepare('SELECT * FROM curriculum_books ORDER BY subject_path, book_key').all<CurriculumBookRecord>();
  return res.results || [];
}

/** Token usage per student, grouped by day and subject (own account only). */
export async function getStudentUsageSummary(
  db: D1Database,
  studentId: string,
  days = 30,
): Promise<Array<Record<string, unknown>>> {
  const res = await db
    .prepare(
      `SELECT substr(u.created_at, 1, 10) AS day,
              COALESCE(u.subject_path, '') AS subject_path,
              COUNT(*) AS calls,
              SUM(u.prompt_tokens) AS prompt_tokens,
              SUM(u.completion_tokens) AS completion_tokens,
              SUM(u.prompt_tokens + u.completion_tokens) AS total_tokens,
              MAX(u.latency_ms) AS max_latency_ms
         FROM ai_usage_logs u
         JOIN sessions s ON s.id = u.session_id
        WHERE s.student_id = ?
          AND u.created_at >= datetime('now', ?)
        GROUP BY day, subject_path
        ORDER BY day DESC, calls DESC`,
    )
    .bind(studentId, `-${Math.max(1, days)} days`)
    .all();
  return res.results || [];
}

/* ---------------- Incremental indexing state & history ---------------- */

export interface IndexStateRow {
  r2_key: string;
  content_hash: string;
  vector_ids: string;
  chunks: number;
  version: number;
  snapshot_json: string | null;
  indexed_at: string;
}

export interface IndexHistoryRow {
  id: string;
  r2_key: string;
  content_hash: string;
  vector_ids: string;
  chunks: number;
  version: number;
  snapshot_json: string | null;
  replaced_at: string;
}

export async function getIndexState(
  db: D1Database,
  r2Key: string,
): Promise<IndexStateRow | null> {
  return db
    .prepare('SELECT * FROM curriculum_index_state WHERE r2_key = ?')
    .bind(r2Key)
    .first<IndexStateRow>();
}

/**
 * Record a freshly indexed file. The previous state (with its chunk snapshot)
 * is moved to the history table so an older version can be restored later.
 * Returns the old vector ids that are now superseded.
 */
export async function saveIndexedFile(
  db: D1Database,
  input: {
    r2Key: string;
    contentHash: string;
    vectorIds: string[];
    chunks: number;
    snapshotJson?: string | null;
  },
): Promise<{ version: number; replacedVectorIds: string[] }> {
  const prev = await getIndexState(db, input.r2Key);
  const now = new Date().toISOString();
  let version = 1;
  let replacedVectorIds: string[] = [];

  if (prev) {
    version = Number(prev.version || 1) + 1;
    try {
      replacedVectorIds = JSON.parse(prev.vector_ids || '[]') as string[];
    } catch {
      replacedVectorIds = [];
    }
    await db
      .prepare(
        `INSERT INTO curriculum_index_history
           (id, r2_key, content_hash, vector_ids, chunks, version, snapshot_json, replaced_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        crypto.randomUUID(),
        prev.r2_key,
        prev.content_hash,
        prev.vector_ids,
        prev.chunks,
        prev.version,
        prev.snapshot_json,
        now,
      )
      .run();
  }

  await db
    .prepare(
      `INSERT INTO curriculum_index_state
         (r2_key, content_hash, vector_ids, chunks, version, snapshot_json, indexed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(r2_key) DO UPDATE SET
         content_hash = excluded.content_hash,
         vector_ids = excluded.vector_ids,
         chunks = excluded.chunks,
         version = excluded.version,
         snapshot_json = excluded.snapshot_json,
         indexed_at = excluded.indexed_at`,
    )
    .bind(
      input.r2Key,
      input.contentHash,
      JSON.stringify(input.vectorIds),
      input.chunks,
      version,
      input.snapshotJson ?? null,
      now,
    )
    .run();

  return { version, replacedVectorIds };
}

export async function latestIndexHistory(
  db: D1Database,
  r2Key: string,
): Promise<IndexHistoryRow | null> {
  return db
    .prepare(
      'SELECT * FROM curriculum_index_history WHERE r2_key = ? ORDER BY version DESC, replaced_at DESC LIMIT 1',
    )
    .bind(r2Key)
    .first<IndexHistoryRow>();
}

export async function consumeIndexHistory(db: D1Database, id: string): Promise<void> {
  await db.prepare('DELETE FROM curriculum_index_history WHERE id = ?').bind(id).run();
}

export async function restoreIndexState(
  db: D1Database,
  input: { r2Key: string; contentHash: string; vectorIds: string[]; chunks: number; snapshotJson: string | null },
): Promise<void> {
  const prev = await getIndexState(db, input.r2Key);
  await db
    .prepare(
      `INSERT INTO curriculum_index_state
         (r2_key, content_hash, vector_ids, chunks, version, snapshot_json, indexed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(r2_key) DO UPDATE SET
         content_hash = excluded.content_hash,
         vector_ids = excluded.vector_ids,
         chunks = excluded.chunks,
         version = excluded.version,
         snapshot_json = excluded.snapshot_json,
         indexed_at = excluded.indexed_at`,
    )
    .bind(
      input.r2Key,
      input.contentHash,
      JSON.stringify(input.vectorIds),
      input.chunks,
      Number(prev?.version || 0) + 1,
      input.snapshotJson,
      new Date().toISOString(),
    )
    .run();
}

/* ---------------- Email verification ---------------- */

/** Store a hashed, expiring verification token (the raw token is never stored). */
export async function createEmailVerification(
  db: D1Database,
  accountId: string,
  tokenHash: string,
  expiresAt: string,
): Promise<void> {
  const now = new Date().toISOString();
  await db
    .prepare('DELETE FROM email_verifications WHERE account_id = ? AND used_at IS NULL')
    .bind(accountId)
    .run();
  await db
    .prepare(
      'INSERT INTO email_verifications (id, account_id, created_at, expires_at, used_at) VALUES (?, ?, ?, ?, NULL)',
    )
    .bind(tokenHash, accountId, now, expiresAt)
    .run();
}

/** Consume a token: mark it used and flip accounts.email_verified to 1. */
export async function consumeEmailVerification(
  db: D1Database,
  tokenHash: string,
): Promise<boolean> {
  const row = await db
    .prepare(
      'SELECT account_id FROM email_verifications WHERE id = ? AND used_at IS NULL AND expires_at > ?',
    )
    .bind(tokenHash, new Date().toISOString())
    .first<{ account_id: string }>();
  if (!row) return false;
  const now = new Date().toISOString();
  await db.prepare('UPDATE email_verifications SET used_at = ? WHERE id = ?').bind(now, tokenHash).run();
  await db.prepare('UPDATE accounts SET email_verified = 1 WHERE id = ?').bind(row.account_id).run();
  return true;
}

// Env re-export for callers that type against this module
export type { Env };
