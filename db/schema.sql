-- Shri Amarapur Vaani & Multi-Book Bhajan Library Schema (Neon PostgreSQL)

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE IF NOT EXISTS books (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  roman_title TEXT NOT NULL,
  author TEXT NOT NULL,
  publisher TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  display_order INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  roman_name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  display_order INTEGER NOT NULL DEFAULT 1,
  bhajan_count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_categories_book_order
  ON categories (book_id, display_order);

CREATE TABLE IF NOT EXISTS bhajans (
  id TEXT PRIMARY KEY,
  book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
  slug TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  roman_title TEXT NOT NULL,
  first_line TEXT NOT NULL,
  heading TEXT NOT NULL DEFAULT '',
  tek JSONB NOT NULL DEFAULT '[]'::jsonb,
  roman_tek JSONB NOT NULL DEFAULT '[]'::jsonb,
  verses JSONB NOT NULL DEFAULT '[]'::jsonb,
  lyrics JSONB NOT NULL DEFAULT '[]'::jsonb,
  roman_lyrics JSONB NOT NULL DEFAULT '[]'::jsonb,
  alternate_spellings TEXT[] NOT NULL DEFAULT '{}'::text[],
  tags TEXT[] NOT NULL DEFAULT '{}'::text[],
  display_order INTEGER NOT NULL DEFAULT 0,
  overall_order INTEGER,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  source TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  full_lyrics_text TEXT NOT NULL DEFAULT '',
  full_roman_lyrics_text TEXT NOT NULL DEFAULT '',
  phonetic_text TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_bhajans_category_order
  ON bhajans (category_id, display_order);

CREATE INDEX IF NOT EXISTS idx_bhajans_book_order
  ON bhajans (book_id, overall_order);

CREATE INDEX IF NOT EXISTS idx_bhajans_tags_gin
  ON bhajans USING GIN (tags);

CREATE INDEX IF NOT EXISTS idx_bhajans_phonetic_trgm
  ON bhajans USING GIN (phonetic_text gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_bhajans_title_trgm
  ON bhajans USING GIN (title gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_bhajans_roman_title_trgm
  ON bhajans USING GIN (roman_title gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_bhajans_lyrics_trgm
  ON bhajans USING GIN (full_lyrics_text gin_trgm_ops);
