# Phase 0 — Complete Search Engine Project Audit

## 1. Repository & Framework Overview
- **Workspace:** `d:\sindhi website`
- **Framework:** Next.js `^14.2.16` (App Router, installed `14.2.35`) + React `^18.3.1` + TypeScript
- **Backend Architecture:** Next.js Route Handlers (`src/app/api/*`) running on Node.js runtime
- **Database:** Neon PostgreSQL (`neondb`, project `gentle-violet-39155554`, branch `production`, host `ep-falling-tooth-bothemnx-pooler.c-11.us-east-2.aws.neon.tech`)
- **Database Access:** Official `pg` (`node-postgres`) driver with a pooled singleton in `src/lib/db.ts` (`getPool()`, `query<T>()`, `getPooledDatabaseUrl()`, `getDirectDatabaseUrl()`)
- **Installed PostgreSQL Extensions (verified):** `pg_trgm` (`1.6`), `plpgsql` (`1.0`)
- **Authentication Status:** Public read-only devotional library; no user auth table exists currently. Administrative search endpoints added under `/api/admin/search/*` must fail closed behind an explicit server-side secret header/bearer check (`ADMIN_API_SECRET`).

## 2. Environment Variables (Names Only)
From `.env.local` (gitignored):
- `DATABASE_URL` (pooled Neon URL)
- `DATABASE_URL_UNPOOLED` (direct Neon URL for migrations/schema/DDL)
- `NEON_DATABASE_URL` (pooled Neon URL, prioritized over stray system env vars)
- `NEON_DATABASE_URL_UNPOOLED` (direct Neon URL)
- Additional optional app flags read in `src/lib/config.ts`: `NEXT_PUBLIC_ENABLE_INDEXING`, `NEXT_PUBLIC_SITE_URL`
- To add for admin search security: `ADMIN_API_SECRET`

## 3. Existing Database Schema & Live Row Counts
Verified directly against Neon `neondb`:
- `books` (`1` row): `id`, `slug`, `title`, `roman_title`, `author`, `publisher`, `description`, `display_order`, `created_at`, `updated_at`
- `categories` (`25` rows): `id`, `book_id`, `slug`, `name`, `roman_name`, `description`, `display_order`, `bhajan_count`, `updated_at`
- `bhajans` (`919` rows): `id`, `book_id`, `category_id`, `slug`, `title`, `roman_title`, `first_line`, `heading`, `tek` (jsonb), `roman_tek` (jsonb), `verses` (jsonb), `lyrics` (jsonb), `roman_lyrics` (jsonb), `alternate_spellings` (`text[]`), `tags` (`text[]`), `display_order`, `overall_order`, `is_demo`, `source`, `updated_at`, `full_lyrics_text`, `full_roman_lyrics_text`, `phonetic_text`

Existing indexes:
- Primary keys & unique slugs on `books`, `categories`, `bhajans`
- B-tree ordering indexes: `idx_bhajans_book_order`, `idx_bhajans_category_order`, `idx_categories_book_order`
- GIN trigram indexes on `bhajans`: `idx_bhajans_title_trgm`, `idx_bhajans_roman_title_trgm`, `idx_bhajans_lyrics_trgm`, `idx_bhajans_phonetic_trgm`
- GIN array index: `idx_bhajans_tags_gin`

## 4. Existing Search Architecture & Files
- **`src/lib/content.ts`**: Fetches categories and bhajans from Neon Postgres via `pg` with a 60-second in-memory TTL cache, and builds `SearchRecord[]` via `getSearchIndex()`.
- **`src/lib/search.ts`**: Pure TypeScript bilingual (Devanagari Hindi + Hinglish/Roman) lexical & phonetic scorer (`devanagariToPhonetic`, `normalizePhonetic`, `toBroadPronunciationKey`, `toPhoneticSkeletonToken`, `isWithinEditDistance1`, `filterAndRankBhajans`, `findMatchingSnippet`).
- **`src/app/api/search/route.ts`**: `GET /api/search` currently calls `getSearchIndex()` (loads all 919 rows into memory), runs `filterAndRankBhajans()`, slices to `limit`, and attaches snippet strings.
- **`src/app/api/health/route.ts`**: `GET /api/health` runs `SELECT 1` and counts `books`, `categories`, `bhajans`.
- **`src/components/HeroBhajanSearch.tsx`**: Client component on `/` using static `/search-index.json` (`loadSearchIndex`) + `filterAndRankBhajans` for instant preview results (up to 6) and navigation to `/bhajans?q=...`.
- **`src/components/BhajanLibraryClient.tsx`**: Client library explorer on `/bhajans` filtering server-passed `SearchRecord[]` by query, `categories`, `script` (`all|hindi|roman|both`), `tags`, and `sortBy` (`relevance|title|order`).

## 5. Current Search Strengths & Limitations
### Strengths to Preserve
1. Bilingual Hindi (Devanagari) + Hinglish (Roman) search across titles, Raags, `tek`, verses, and `alternate_spellings`.
2. Pronunciation-aware normalization (e.g., `satguru`/`satgur`, `chhod`/`chod`, `gyaan`/`gyan`, `कृपा`/`kripa`).
3. Fast category/script/tag filtering and clean devotional UI in `HeroBhajanSearch`, `BhajanLibraryClient`, and `BhajanCard`.

### Gaps Identified (Target of Master Implementation)
1. **No PostgreSQL Full-Text Search (`tsvector`)**: Existing DB lacks weighted `tsvector` + GIN indexes (`to_tsvector`, `plainto_tsquery`, `websearch_to_tsquery`, `ts_rank_cd`).
2. **Full-Corpus In-Memory Scan on `/api/search`**: `/api/search` pulls all rows from `getSearchIndex()` on cache miss; scales poorly as more books (6–7 additional scriptures) are added.
3. **No Indexing Pipeline or Status Tracking**: No `search_documents` table with `pending|processing|indexed|failed|outdated`, content hashes, document lengths, or automatic sync triggers on `bhajans` inserts/updates/deletes.
4. **No Database-Driven Vocabulary Table**: No extracted `search_vocabulary` table tracking unigrams, bigrams/phrases, titles, Raags, `doc_freq`, `total_freq`, language (`hi`/`hinglish`/`mixed`), or protected proper nouns (`Teunram`, `Amarapur`, `Saakshi`, `Bhairav`, etc.).
5. **No True BM25 + RRF Pipeline**: Existing numeric scoring is a heuristic JS sum; true BM25 (`k1`, `b`, `doc_freq`, `doc_length`, `avg_doc_length`) and multi-stage Reciprocal Rank Fusion (`RRF(d) = Σ 1/(k + rank_i(d))`) are missing.
6. **No Google-Style Spell Correction UI/Confidence Engine**: No Damerau-Levenshtein + frequency candidate ranking with HIGH (auto-correct + `"Showing results for / Search instead for"`), MEDIUM (`"Did you mean"`), and LOW thresholds grounded in DB vocabulary.
7. **No Real-Time Database Autocomplete Endpoint**: Missing `/api/search/autocomplete` with debouncing, request cancellation (`AbortController`), keyboard navigation (ArrowUp/ArrowDown/Enter/Escape), and caching.
8. **No Admin Synonym Management, Analytics, Evaluation Suite, or Rate Limiting**: Missing `search_synonyms`, `search_analytics`, `/api/admin/search/*`, input rate limiting, duplicate detection, and repeatable Precision@k / Recall@k / MRR / NDCG@10 / P50-P95 latency benchmarks.

## 6. Master Prompt Feasibility & Compatibility Assessment
- **Verdict:** 100% compatible with the existing Next.js 14 + Node.js + Neon PostgreSQL stack.
- **Why Lexical + PostgreSQL FTS + `pg_trgm` + BM25 + RRF is ideal here (no pgvector needed):** Devotional scripture (`Shri Amarapur Vaani`, upcoming Sindhi/Hindi books) relies heavily on exact verse phrases, phonetic Hinglish/Devanagari cross-script spellings, Raag names, and proper nouns—where lexical FTS, `pg_trgm`, phonetic skeletons, DB vocabulary spell-correction, and BM25+RRF excel without vector DB cost or hallucinated matches.
- **Preservation Guarantee:** All migrations are strictly additive (`ALTER TABLE ... ADD COLUMN IF NOT EXISTS`, `CREATE TABLE IF NOT EXISTS`). Existing `books`, `categories`, `bhajans` rows, `content/` JSON files, SSG routes (`/`, `/bhajans`, `/categories/[slug]`, `/bhajans/[slug]`, `/about`), and existing `src/lib/search.ts` helpers remain intact.
