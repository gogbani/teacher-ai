-- Apply once before deploying the D1 catalog reader. Existing account, chat,
-- learning, and archive tables are untouched. IDs stay stable across refreshes.
CREATE TABLE IF NOT EXISTS school_classes (
  id TEXT PRIMARY KEY, level TEXT NOT NULL CHECK(level IN ('primary','middle','high')),
  stage TEXT NOT NULL, class_name TEXT NOT NULL, label_ar TEXT NOT NULL,
  label_en TEXT NOT NULL, label_de TEXT NOT NULL, sort_order INTEGER NOT NULL,
  UNIQUE(stage,class_name)
);
CREATE TABLE IF NOT EXISTS school_subjects (
  id INTEGER PRIMARY KEY, class_id TEXT NOT NULL REFERENCES school_classes(id),
  name TEXT NOT NULL, UNIQUE(class_id,name)
);
CREATE TABLE IF NOT EXISTS school_books (
  id INTEGER PRIMARY KEY, subject_id INTEGER NOT NULL REFERENCES school_subjects(id),
  title TEXT NOT NULL, storage_key TEXT NOT NULL UNIQUE, etag TEXT NOT NULL,
  page_count INTEGER NOT NULL CHECK(page_count BETWEEN 1 AND 9999),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1))
);
CREATE TABLE IF NOT EXISTS school_lessons (
  book_id INTEGER NOT NULL REFERENCES school_books(id), start_page INTEGER NOT NULL,
  end_page INTEGER NOT NULL, title TEXT NOT NULL CHECK(length(trim(title))>0),
  source TEXT NOT NULL CHECK(source IN ('index','printed','page','manual')),
  PRIMARY KEY(book_id,start_page),
  CHECK(start_page>0 AND end_page BETWEEN start_page AND start_page+2)
);
CREATE INDEX IF NOT EXISTS school_books_subject ON school_books(subject_id,enabled);
