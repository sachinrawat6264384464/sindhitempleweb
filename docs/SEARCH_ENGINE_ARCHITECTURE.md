# Phase 0 — Search Engine Architecture

## 1. Architectural Principles
1. **Database-First Lexical Search:** All retrieval, autocomplete, spelling correction, and vocabulary statistics are backed by Neon PostgreSQL tables and indexes (`bhajans`, `categories`, `books`, `search_documents`, `search_vocabulary`, `search_synonyms`, `search_analytics`, `search_corpus_stats`). Zero `pgvector`, zero embeddings, zero external vector stores.
2. **Preserve Existing Stack & Routes:** Built cleanly inside Next.js App Router (`src/lib/search/*`, `src/app/api/*`, `src/components/*`) using `pg` (`src/lib/db.ts`). Existing routes and visual aesthetics stay unchanged.
3. **Bilingual Hindi + Hinglish Awareness:** Queries in Devanagari (`कृपा`, `सद्गुरु`), Hinglish (`satguru`, `prem`, `chhod`), or mixed script are preserved verbatim (`originalQuery`), normalized safely without blind machine translation of Hindi, and matched across bilingual fields plus phonetic equivalents.
4. **Pure Parameterized SQL:** All database queries use `$1, $2, ...` parameter binding; never string-concatenated user input.

## 2. Logical Service Modules (`src/lib/search/`)
To respect existing conventions (`src/lib/search.ts` stays exported for compatibility and pure helpers), modular services live under `src/lib/search/`:
- `types.ts` — Shared TypeScript interfaces for query analysis, spell correction, retrieval hits, BM25/RRF scores, autocomplete, suggestions, analytics, and admin responses.
- `normalizer.ts` — Stage 4: Language-aware query normalization (`originalQuery`, `normalizedQuery`, tokens, quoted phrases, script/language detection `hi | roman | mixed`, punctuation/repeated-char normalization, filter token detection).
- `indexer.ts` — Stage 2: Batched incremental & full indexer computing `content_hash`, weighted `tsvector` update, `doc_length`, `term_count`, `search_documents` status lifecycle (`pending` -> `processing` -> `indexed` | `failed` | `outdated`), `search_corpus_stats`, and duplicate-similarity detection.
- `vocabulary.ts` — Stage 3: Extracts real unigrams, bigrams/phrases, titles, Raags, and tags into `search_vocabulary`; computes `doc_freq`/`total_freq`; marks proper nouns, Raag names, and IDs with `is_protected = true`.
- `spell-checker.ts` — Stage 5: Damerau-Levenshtein + bigram/character similarity + DB vocabulary frequency lookup; computes confidence score (`HIGH >= 0.78`, `MEDIUM >= 0.52`, `LOW < 0.52`); respects `is_protected`.
- `query-understanding.ts` — Stage 8: Extracts quoted exact phrases, important vs stop tokens, Raag mentions, script preference, protected tokens, and token weights.
- `query-expander.ts` — Stage 9: Expands terms using approved `search_synonyms` rows (`enabled = true`) + controlled phonetic variants strictly bounded by max expansion cap so precision stays high.
- `fuzzy.ts` — Stage 7: SQL `pg_trgm` helpers (`similarity`, `word_similarity`, `%`) + Damerau-Levenshtein, trigram Jaccard, and phonetic-skeleton matching.
- `bm25.ts` — Stage 11: True Okapi BM25 (`k1 = 1.5`, `b = 0.75`) scoring over retrieved candidate documents using `doc_length`, `avg_doc_length`, `doc_freq`, and `total_docs` from `search_corpus_stats` & `search_vocabulary` (distinct from Postgres `ts_rank`).
- `rrf.ts` — Stage 12: Configurable Reciprocal Rank Fusion `RRF(d) = Σ w_i / (k + rank_i(d))` combining ranked candidate lists (`exact`, `phrase`, `fts`, `prefix`, `trigram`, `synonym`, `bm25`, `phonetic`) and deduplicating by `bhajan_id`.
- `retriever.ts` & `ranker.ts` — Stages 10–12: Multi-stage parameterized DB candidate retrieval (capped candidate windows, category/script/tag/book SQL filters) followed by BM25 scoring, RRF fusion, tie-breaking, pagination, snippet highlighting, and optional debug explanation.
- `autocomplete.ts` — Stage 6: Fast prefix + phrase + popular-query + fuzzy DB vocabulary lookup with TTL caching.
- `suggestions.ts` — Stage 13: Generates `"Did you mean"`, `"Search instead for"`, related searches, alternative spellings, and zero-result recovery queries strictly from real DB records/vocabulary/aliases.
- `analytics.ts` — Stage 15: Logs minimized query telemetry & CTR click events to `search_analytics`; computes zero-result rate, frequent queries, correction acceptance rate, and latency percentiles.
- `sync.ts` — Stage 16: Application-level idempotent sync + retry handler (`syncBhajanIndex`, `markBhajanOutdated`, `removeBhajanIndex`, `processOutdatedQueue`) paired with a PostgreSQL trigger on `bhajans`.
- `cache.ts` — Stage 17: Bounded in-memory LRU+TTL cache (search results & autocomplete) with instant version/invalidation bump on reindex or synonym edits.
- `security.ts` — Stage 18: Input sanitization, length/limit caps, in-memory sliding-window rate limiter per client IP, `ADMIN_API_SECRET` timing-safe verification, and safe error serializer.
- `evaluator.ts` — Stage 19: Repeatable offline + live evaluation engine computing Precision@5, Precision@10, Recall@10, MRR, NDCG@10, spell correction accuracy, zero-result rate, and P50/P95 latency.

## 3. End-to-End Request Flow
```
User Query
  │
  ▼
[Security & Rate Limit Check] ──▶ [TTL Query Cache Hit?] ──(yes)──▶ Response
  │ (miss)
  ▼
[Stage 4: Normalization] (preserve originalQuery + detect script)
  │
  ▼
[Stage 5: Spell Checker vs search_vocabulary]
  ├─ HIGH confidence (and not Search Instead override): effectiveQuery = correctedQuery
  ├─ MEDIUM confidence: effectiveQuery = normalizedQuery, attach didYouMean
  └─ LOW / valid / protected: effectiveQuery = normalizedQuery
  │
  ▼
[Stage 8 & 9: Query Understanding + Synonym Expansion]
  │
  ▼
[Stage 10: Parameterized Multi-Stage Neon DB Retrieval]
  ├─ Stage A: Exact & Title/RomanTitle/Slug match
  ├─ Stage B: Phrase match (`phraseto_tsquery` / substring)
  ├─ Stage C: Postgres FTS (`websearch_to_tsquery` / `plainto_tsquery` + `ts_rank_cd`)
  ├─ Stage D: Prefix match (`to_tsquery('simple', 'tok:*')` / `LIKE 'tok%'`)
  ├─ Stage E: pg_trgm fuzzy match (`word_similarity` / `similarity` via GIN)
  └─ Stage F: Approved Synonym (`search_synonyms`) + Phonetic bridge
  │
  ▼
[Stage 11 & 12: BM25 Scoring + Reciprocal Rank Fusion (RRF)]
  │
  ▼
[Stage 13: Suggestions + Zero-Result Recovery + Highlighted Snippets]
  │
  ▼
[Stage 15: Async Analytics Log] ──▶ JSON Response + UI Render
```

## 4. API Surface
### Public Endpoints
- `GET /api/search` — Full intelligent search (`q`, `page`, `limit`, `categories`, `script`, `tags`, `sort`, `exact` / `noCorrect`, `book`, `debug`) returning results, highlighted snippets, spell correction info (`showingResultsFor`, `searchInsteadFor`, `didYouMean`), suggestions, pagination metadata.
- `GET /api/search/autocomplete` — Fast prefix + phrase + popular query autocomplete (`q`, `limit`, `categories`).
- `GET /api/search/suggestions` — Spelling alternatives, related searches, popular searches, zero-result recovery (`q`).
- `POST /api/search/analytics` — Records anonymous click (`selectedBhajanId`), `correctionAccepted`, and search event feedback safely.
- `GET /api/search/health` — Safe health check reporting DB connectivity, index status counts, corpus stats, and vocabulary count (no secrets). Existing `GET /api/health` preserved unchanged.

### Admin-Only Endpoints (Protected via `x-admin-secret` or `Authorization: Bearer <ADMIN_API_SECRET>`)
- `POST /api/admin/search/reindex` — Incremental or full re-index + vocabulary rebuild + cache invalidation (`mode=incremental|full|outdated`).
- `GET /api/admin/search/index-status` — Status breakdown (`pending`, `processing`, `indexed`, `failed`, `outdated`), last indexed timestamps, duplicate-similarity pairs, failed jobs.
- `GET /api/admin/search/analytics` — Aggregated telemetry (total searches, P50/P95 latency, zero-result rate, top queries, failed/zero-result queries, CTR, correction acceptance).
- `GET /api/admin/search/synonyms` & `POST /api/admin/search/synonyms` (plus `PATCH`/`DELETE` by id or action) — Manage admin-controlled aliases/synonym groups and toggle enable/disable cleanly.
