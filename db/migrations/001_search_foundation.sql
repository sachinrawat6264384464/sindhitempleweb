-- Phase 1: Non-Destructive Search Engine Foundation for Neon PostgreSQL
-- Preserves all existing books, categories, bhajans rows and indexes.
-- Reversible via DROP TRIGGER / DROP TABLE search_* / DROP COLUMN IF EXISTS.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- 1. Additive searchable columns on existing bhajans table
ALTER TABLE bhajans ADD COLUMN IF NOT EXISTS search_vector tsvector;
ALTER TABLE bhajans ADD COLUMN IF NOT EXISTS search_normalized_text text NOT NULL DEFAULT '';

-- 2. Full-text, trigram, GiST, and lookup indexes on bhajans
CREATE INDEX IF NOT EXISTS idx_bhajans_search_vector_gin
  ON bhajans USING gin (search_vector);

CREATE INDEX IF NOT EXISTS idx_bhajans_norm_text_trgm_gin
  ON bhajans USING gin (search_normalized_text gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_bhajans_phonetic_trgm_gist
  ON bhajans USING gist (phonetic_text gist_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_bhajans_category_id_btree
  ON bhajans USING btree (category_id);

CREATE INDEX IF NOT EXISTS idx_bhajans_first_line_trgm_gin
  ON bhajans USING gin (first_line gin_trgm_ops);

-- 3. Search indexing lifecycle & BM25 document lengths
CREATE TABLE IF NOT EXISTS search_documents (
  bhajan_id text PRIMARY KEY REFERENCES bhajans(id) ON DELETE CASCADE,
  book_id text NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  category_id text NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'indexed', 'failed', 'outdated')),
  content_hash text NOT NULL DEFAULT '',
  doc_length integer NOT NULL DEFAULT 0,
  term_count integer NOT NULL DEFAULT 0,
  normalized_title text NOT NULL DEFAULT '',
  normalized_body text NOT NULL DEFAULT '',
  duplicate_cluster_hash text NOT NULL DEFAULT '',
  retry_count integer NOT NULL DEFAULT 0,
  error_message text,
  indexed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_search_docs_status
  ON search_documents (status, updated_at);

CREATE INDEX IF NOT EXISTS idx_search_docs_dup_hash
  ON search_documents (duplicate_cluster_hash);

-- 4. Corpus-level statistics for O(1) BM25 lookups
CREATE TABLE IF NOT EXISTS search_corpus_stats (
  id text PRIMARY KEY,
  total_docs integer NOT NULL DEFAULT 0,
  avg_doc_length double precision NOT NULL DEFAULT 0,
  total_terms bigint NOT NULL DEFAULT 0,
  vocab_size integer NOT NULL DEFAULT 0,
  last_reindexed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO search_corpus_stats (id, total_docs, avg_doc_length, total_terms, vocab_size)
VALUES ('global', 0, 0, 0, 0)
ON CONFLICT (id) DO NOTHING;

-- 5. Database-driven vocabulary table (strictly grounded in real DB content)
CREATE TABLE IF NOT EXISTS search_vocabulary (
  id bigserial PRIMARY KEY,
  term text NOT NULL,
  normalized_term text NOT NULL,
  phonetic_term text NOT NULL DEFAULT '',
  term_type text NOT NULL CHECK (term_type IN ('word', 'phrase', 'title', 'category', 'tag')),
  language text NOT NULL CHECK (language IN ('hi', 'roman', 'mixed')),
  doc_freq integer NOT NULL DEFAULT 1,
  total_freq integer NOT NULL DEFAULT 1,
  is_protected boolean NOT NULL DEFAULT false,
  source_bhajan_id text REFERENCES bhajans(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (normalized_term, term_type)
);

CREATE INDEX IF NOT EXISTS idx_vocab_norm_prefix
  ON search_vocabulary (normalized_term text_pattern_ops);

CREATE INDEX IF NOT EXISTS idx_vocab_norm_trgm
  ON search_vocabulary USING gin (normalized_term gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_vocab_phonetic_btree
  ON search_vocabulary (phonetic_term);

CREATE INDEX IF NOT EXISTS idx_vocab_freq_desc
  ON search_vocabulary (doc_freq DESC, total_freq DESC);

-- 6. Admin-controlled bilingual synonyms & spelling aliases
CREATE TABLE IF NOT EXISTS search_synonyms (
  id bigserial PRIMARY KEY,
  group_key text NOT NULL,
  term text NOT NULL,
  normalized_term text NOT NULL,
  synonyms text[] NOT NULL DEFAULT '{}',
  language text NOT NULL DEFAULT 'mixed' CHECK (language IN ('hi', 'roman', 'mixed')),
  enabled boolean NOT NULL DEFAULT true,
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (group_key, normalized_term)
);

CREATE INDEX IF NOT EXISTS idx_synonyms_norm_enabled
  ON search_synonyms (normalized_term)
  WHERE enabled = true;

-- 7. Privacy-minimized query, spell-correction & CTR analytics
CREATE TABLE IF NOT EXISTS search_analytics (
  id bigserial PRIMARY KEY,
  original_query text NOT NULL,
  normalized_query text NOT NULL,
  corrected_query text,
  correction_confidence double precision,
  correction_accepted boolean,
  result_count integer NOT NULL DEFAULT 0,
  selected_bhajan_id text REFERENCES bhajans(id) ON DELETE SET NULL,
  latency_ms integer NOT NULL DEFAULT 0,
  had_zero_results boolean NOT NULL DEFAULT false,
  source text NOT NULL DEFAULT 'web' CHECK (source IN ('web', 'api', 'autocomplete')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_analytics_created_at
  ON search_analytics (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_analytics_norm_query
  ON search_analytics (normalized_query, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_analytics_zero_results
  ON search_analytics (had_zero_results, created_at DESC);

-- 8. Trigger to mark search_documents outdated whenever a bhajan is inserted or updated
CREATE OR REPLACE FUNCTION fn_mark_bhajan_search_outdated()
RETURNS trigger AS $$
BEGIN
  -- Only mark outdated on INSERT or when non-index source columns change
  IF (TG_OP = 'INSERT') OR (
    NEW.title IS DISTINCT FROM OLD.title OR
    NEW.roman_title IS DISTINCT FROM OLD.roman_title OR
    NEW.first_line IS DISTINCT FROM OLD.first_line OR
    NEW.tek IS DISTINCT FROM OLD.tek OR
    NEW.roman_tek IS DISTINCT FROM OLD.roman_tek OR
    NEW.verses IS DISTINCT FROM OLD.verses OR
    NEW.tags IS DISTINCT FROM OLD.tags OR
    NEW.alternate_spellings IS DISTINCT FROM OLD.alternate_spellings OR
    NEW.full_lyrics_text IS DISTINCT FROM OLD.full_lyrics_text OR
    NEW.full_roman_lyrics_text IS DISTINCT FROM OLD.full_roman_lyrics_text OR
    NEW.phonetic_text IS DISTINCT FROM OLD.phonetic_text OR
    NEW.category_id IS DISTINCT FROM OLD.category_id
  ) THEN
    INSERT INTO search_documents (bhajan_id, book_id, category_id, status, updated_at)
    VALUES (NEW.id, NEW.book_id, NEW.category_id, 'outdated', now())
    ON CONFLICT (bhajan_id) DO UPDATE
      SET book_id = EXCLUDED.book_id,
          category_id = EXCLUDED.category_id,
          status = 'outdated',
          updated_at = now();
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_bhajans_mark_search_outdated ON bhajans;
CREATE TRIGGER trg_bhajans_mark_search_outdated
  AFTER INSERT OR UPDATE ON bhajans
  FOR EACH ROW
  EXECUTE FUNCTION fn_mark_bhajan_search_outdated();
