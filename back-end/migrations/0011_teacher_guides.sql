-- Private guide bodies for the agent. Names and page ranges remain canonical
-- in school_classes / school_books / school_lessons and are joined at export.
CREATE TABLE IF NOT EXISTS school_class_guides (
  class_id TEXT PRIMARY KEY REFERENCES school_classes(id),
  guide_json TEXT NOT NULL CHECK(json_valid(guide_json) AND json_type(guide_json)='object')
);
CREATE TABLE IF NOT EXISTS school_book_guides (
  book_id INTEGER PRIMARY KEY REFERENCES school_books(id),
  edition_etag TEXT NOT NULL,
  guide_json TEXT NOT NULL CHECK(json_valid(guide_json) AND json_type(guide_json)='object')
);
