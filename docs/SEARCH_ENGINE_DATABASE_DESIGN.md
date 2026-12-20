# Phase 0 — Search Engine Database Design (Neon PostgreSQL)

## 1. Compatibility & Safety Rules
- **Non-Destructive:** Existing tables `books`, `categories`, `bhajans` retain every column, constraint, and row (`1` book, `25` categories, `919` bhajans).
- **No `pgvector` / No Embeddings:** Only built-in PostgreSQL FTS (`tsvector`, `tsquery`, `ts_rank`, `ts_rank_cd`), `pg_trgm` (`similarity`, `word_similarity`), B-tree, GIN, and GiST indexes are used.

## 2. Alterations to Existing `bhajans` Table
- `ALTER TABLE bhajans ADD COLUMN IF NOT EXISTS search_vector tsvector;`
  - Populated with PostgreSQL weighted `setweight(to_tsvector('simple', ...), weight)`:
    - **Weight `A`:** `title`, `roman_title`, normalized Hinglish title variants
    - **Weight `B`:** `first_line`, `tek`, `roman_tek`, `categories.name`, `categories.roman_name`
    - **Weight `C`:** `tags`, `alternate_spellings`, `heading`
    - **Weight `D`:** `full_lyrics_text`, `full_roman_lyrics_text`, `phonetic_text`
  - (`'simple'` dictionary preserves exact Hindi Devanagari Unicode tokens and Hinglish tokens cleanly without English-stemmer corruption.)
- `ALTER TABLE bhajans ADD COLUMN IF NOT EXISTS search_normalized_text text;`
  - Combined clean searchable text used for trigram similarity & phrase verification without re-joining huge JSONB verses per query.
- **New Indexes on `bhajans`:**
  - `idx_bhajans_search_vector_gin` (`GIN (search_vector)`)
  - `idx_bhajans_norm_text_trgm_gin` (`GIN (search_normalized_text gin_trgm_ops)`)
  - `idx_bhajans_phonetic_trgm_gist` (`GIST (phonetic_text gist_trgm_ops)` for fast KNN distance ordering `<->`)
  - `idx_bhajans_category_id_btree` (`BTREE (category_id)`)

## 3. New Tables

### `search_documents`
Tracks indexing lifecycle, BM25 document lengths, duplicate detection, and retry state per `bhajan_id`:
- `bhajan_id text PRIMARY KEY REFERENCES bhajans(id) ON DELETE CASCADE`
- `book_id text NOT NULL`
- `category_id text NOT NULL`
- `status text NOT NULL DEFAULT 'pending'` (`CHECK (status IN ('pending','processing','indexed','failed','outdated'))`)
- `content_hash text NOT NULL` (SHA-256 of searchable fields for idempotent incremental updates)
- `doc_length integer NOT NULL DEFAULT 0` (token count for BM25 length normalization)
- `term_count integer NOT NULL DEFAULT 0` (distinct token count)
- `normalized_title text NOT NULL DEFAULT ''`
- `normalized_body text NOT NULL DEFAULT ''`
- `duplicate_cluster_hash text` (normalized lyrics fingerprint for exact duplicate detection)
- `retry_count integer NOT NULL DEFAULT 0`
- `error_message text`
- `indexed_at timestamptz`
- `updated_at timestamptz NOT NULL DEFAULT now()`
- Indexes: `idx_search_docs_status (status, updated_at)`, `idx_search_docs_dup_hash (duplicate_cluster_hash)`

### `search_corpus_stats`
Singleton statistics row (`id = 'global'`) so BM25 reads `total_docs` and `avg_doc_length` in O(1) without scanning `search_documents`:
- `id text PRIMARY KEY`
- `total_docs integer NOT NULL DEFAULT 0`
- `avg_doc_length double precision NOT NULL DEFAULT 0`
- `total_terms bigint NOT NULL DEFAULT 0`
- `vocab_size integer NOT NULL DEFAULT 0`
- `last_reindexed_at timestamptz`
- `updated_at timestamptz NOT NULL DEFAULT now()`

### `search_vocabulary`
Grounded lexical & phrase vocabulary built strictly from real indexed bhajans and Raags:
- `id bigserial PRIMARY KEY`
- `term text NOT NULL`
- `normalized_term text NOT NULL`
- `phonetic_term text NOT NULL DEFAULT ''`
- `term_type text NOT NULL CHECK (term_type IN ('word','phrase','title','category','tag'))`
- `language text NOT NULL CHECK (language IN ('hi','roman','mixed'))`
- `doc_freq integer NOT NULL DEFAULT 1`
- `total_freq integer NOT NULL DEFAULT 1`
- `is_protected boolean NOT NULL DEFAULT false` (protects proper nouns like `teunram`, `amarapur`, `saakshi`, `kabeer`, Raags, etc.)
- `source_bhajan_id text REFERENCES bhajans(id) ON DELETE SET NULL`
- `updated_at timestamptz NOT NULL DEFAULT now()`
- Constraints & Indexes:
  - `UNIQUE (normalized_term, term_type)`
  - `idx_vocab_norm_prefix` (`BTREE (normalized_term text_pattern_ops)` for fast prefix autocomplete)
  - `idx_vocab_norm_trgm` (`GIN (normalized_term gin_trgm_ops)` for fast fuzzy spell candidates)
  - `idx_vocab_phonetic_btree` (`BTREE (phonetic_term)` for cross-script & phonetic lookup)
  - `idx_vocab_doc_freq_desc` (`BTREE (doc_freq DESC, total_freq DESC)`)

### `search_synonyms`
Admin-controlled bilingual & acronym/spelling aliases (never polluted by unvalidated user typos):
- `id bigserial PRIMARY KEY`
- `group_key text NOT NULL` (e.g. `guru`, `krishna`, `amarapur`)
- `term text NOT NULL`
- `normalized_term text NOT NULL`
- `synonyms text[] NOT NULL DEFAULT '{}'`
- `language text NOT NULL DEFAULT 'mixed'`
- `enabled boolean NOT NULL DEFAULT true`
- `notes text`
- `created_at timestamptz NOT NULL DEFAULT now()`
- `updated_at timestamptz NOT NULL DEFAULT now()`
- `UNIQUE (group_key, normalized_term)`
- Indexes: `idx_synonyms_norm_enabled (normalized_term) WHERE enabled = true`

### `search_analytics`
Privacy-minimized query, spell-correction, latency, and click telemetry (no IP addresses or PII stored):
- `id bigserial PRIMARY KEY`
- `original_query text NOT NULL`
- `normalized_query text NOT NULL`
- `corrected_query text`
- `correction_confidence double precision`
- `correction_accepted boolean`
- `result_count integer NOT NULL DEFAULT 0`
- `selected_bhajan_id text REFERENCES bhajans(id) ON DELETE SET NULL`
- `latency_ms integer NOT NULL DEFAULT 0`
- `had_zero_results boolean NOT NULL DEFAULT false`
- `source text NOT NULL DEFAULT 'web'` (`web | api | autocomplete`)
- `created_at timestamptz NOT NULL DEFAULT now()`
- Indexes:
  - `idx_analytics_created_at (created_at DESC)`
  - `idx_analytics_norm_query (normalized_query, created_at DESC)`
  - `idx_analytics_zero_results (had_zero_results, created_at DESC)`

## 4. Index Synchronization Trigger (`trg_bhajans_mark_search_outdated`)
Whenever a row in `bhajans` is inserted or its searchable columns (`title`, `roman_title`, `first_line`, `tek`, `roman_tek`, `verses`, `tags`, `alternate_spellings`, `full_lyrics_text`, `full_roman_lyrics_text`, `phonetic_text`, `category_id`) are updated, an `AFTER INSERT OR UPDATE` PostgreSQL trigger upserts `search_documents.status = 'outdated'` so incremental sync never misses stale records. On `DELETE`, `ON DELETE CASCADE` removes `search_documents` automatically and cleans orphaned vocabulary references.
