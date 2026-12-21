import crypto from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { devanagariToPhonetic, normalizePhonetic } from "@/lib/search";
import { cleanTextPreservingScript, normalizeLexicalText, tokenizeAllOccurrences } from "./normalizer";
import { rebuildVocabularyFromDatabase } from "./vocabulary";

const BOILERPLATE_TAGS = new Set(["shri-amarapur-vaani", "raag", "bhajan"]);

export interface IndexerBatchSummary {
  mode: "full" | "incremental" | "outdated";
  processed: number;
  indexed: number;
  skippedUnchanged: number;
  failed: number;
  vocabCount: number;
  synonymsSeeded: number;
  totalDocs: number;
  avgDocLength: number;
  durationMs: number;
}

interface BhajanIndexRow {
  id: string;
  book_id: string;
  category_id: string;
  cat_name: string | null;
  cat_roman_name: string | null;
  title: string;
  roman_title: string;
  first_line: string;
  heading: string | null;
  tek: string[] | null;
  roman_tek: string[] | null;
  tags: string[] | null;
  alternate_spellings: string[] | null;
  full_lyrics_text: string;
  full_roman_lyrics_text: string;
  phonetic_text: string;
  page_number: number | null;
  bhajan_number: number | null;
  existing_hash: string | null;
  existing_status: string | null;
}

function sha256(input: string): string {
  return crypto.createHash("sha256").update(input).digest("hex");
}

function extractPreparedFields(row: BhajanIndexRow) {
  const tekArr = Array.isArray(row.tek) ? row.tek : [];
  const romanTekArr = Array.isArray(row.roman_tek) ? row.roman_tek : [];
  const cleanTags = (row.tags || [])
    .map((t) => cleanTextPreservingScript(t))
    .filter((t) => t && !BOILERPLATE_TAGS.has(t.toLowerCase()));
  const altSpellings = (row.alternate_spellings || []).filter(Boolean);

  // Build weighted fields for PostgreSQL tsvector('simple', ...)
  const weightA = [row.title, row.roman_title, normalizeLexicalText(row.roman_title)]
    .filter(Boolean)
    .join(" ");

  const weightB = [
    row.first_line,
    tekArr.join(" "),
    romanTekArr.join(" "),
    row.cat_name || "",
    row.cat_roman_name || "",
  ]
    .filter(Boolean)
    .join(" ");

  const weightC = [
    cleanTags.join(" "),
    altSpellings.join(" "),
    row.heading || "",
    row.page_number ? `page ${row.page_number} पृष्ठ ${row.page_number}` : "",
    row.bhajan_number ? `bhajan ${row.bhajan_number}` : "",
  ]
    .filter(Boolean)
    .join(" ");

  const devPhoneticLyrics = row.full_lyrics_text ? devanagariToPhonetic(row.full_lyrics_text) : "";
  const weightD = [
    row.full_lyrics_text,
    row.full_roman_lyrics_text,
    row.phonetic_text,
    normalizePhonetic(devPhoneticLyrics),
  ]
    .filter(Boolean)
    .join(" ");

  const normalizedTitle = normalizeLexicalText(`${row.title} ${row.roman_title}`);
  const normalizedBody = normalizeLexicalText(
    `${row.first_line} ${altSpellings.join(" ")} ${row.full_lyrics_text} ${row.full_roman_lyrics_text} ${row.cat_name || ""} ${row.cat_roman_name || ""}`
  );
  const combinedNormText = `${normalizedTitle} ${normalizedBody}`.trim();

  // Tokenize full searchable body + title for exact Okapi BM25 doc_length
  const tokens = tokenizeAllOccurrences(
    `${row.title} ${row.roman_title} ${row.full_lyrics_text} ${row.full_roman_lyrics_text}`
  );
  const distinctCount = new Set(tokens).size;

  const contentHash = sha256(
    JSON.stringify({
      title: row.title,
      roman_title: row.roman_title,
      first_line: row.first_line,
      tek: tekArr,
      roman_tek: romanTekArr,
      tags: cleanTags,
      alt: altSpellings,
      cat: row.category_id,
      lyrics: row.full_lyrics_text,
      roman: row.full_roman_lyrics_text,
    })
  );

  const dupHash = sha256(normalizeLexicalText(row.full_lyrics_text).slice(0, 400));

  return {
    weightA,
    weightB,
    weightC,
    weightD,
    normalizedTitle,
    normalizedBody,
    combinedNormText,
    docLength: Math.max(1, tokens.length),
    termCount: distinctCount,
    contentHash,
    dupHash,
  };
}

/**
 * Indexes a single bhajan row (for live sync on INSERT/UPDATE).
 */
export async function indexSingleBhajan(
  client: Pool | PoolClient,
  bhajanId: string
): Promise<boolean> {
  const res = await client.query<BhajanIndexRow>(
    `SELECT b.id, b.book_id, b.category_id, c.name AS cat_name, c.roman_name AS cat_roman_name,
            b.title, b.roman_title, b.first_line, b.heading, b.tek, b.roman_tek,
            b.tags, b.alternate_spellings, b.full_lyrics_text, b.full_roman_lyrics_text,
            b.phonetic_text, b.page_number, b.bhajan_number, sd.content_hash AS existing_hash, sd.status AS existing_status
     FROM bhajans b
     LEFT JOIN categories c ON c.id = b.category_id
     LEFT JOIN search_documents sd ON sd.bhajan_id = b.id
     WHERE b.id = $1`,
    [bhajanId]
  );

  if (res.rows.length === 0) return false;
  const row = res.rows[0];
  const prep = extractPreparedFields(row);

  await client.query(
    `UPDATE bhajans
     SET search_vector =
           setweight(to_tsvector('simple', COALESCE($2, '')), 'A') ||
           setweight(to_tsvector('simple', COALESCE($3, '')), 'B') ||
           setweight(to_tsvector('simple', COALESCE($4, '')), 'C') ||
           setweight(to_tsvector('simple', COALESCE($5, '')), 'D'),
         search_normalized_text = $6
     WHERE id = $1`,
    [row.id, prep.weightA, prep.weightB, prep.weightC, prep.weightD, prep.combinedNormText]
  );

  await client.query(
    `INSERT INTO search_documents (
       bhajan_id, book_id, category_id, status, content_hash, doc_length, term_count,
       normalized_title, normalized_body, duplicate_cluster_hash, retry_count, error_message, indexed_at, updated_at
     ) VALUES ($1, $2, $3, 'indexed', $4, $5, $6, $7, $8, $9, 0, NULL, now(), now())
     ON CONFLICT (bhajan_id) DO UPDATE SET
       book_id = EXCLUDED.book_id,
       category_id = EXCLUDED.category_id,
       status = 'indexed',
       content_hash = EXCLUDED.content_hash,
       doc_length = EXCLUDED.doc_length,
       term_count = EXCLUDED.term_count,
       normalized_title = EXCLUDED.normalized_title,
       normalized_body = EXCLUDED.normalized_body,
       duplicate_cluster_hash = EXCLUDED.duplicate_cluster_hash,
       retry_count = 0,
       error_message = NULL,
       indexed_at = now(),
       updated_at = now()`,
    [
      row.id,
      row.book_id,
      row.category_id,
      prep.contentHash,
      prep.docLength,
      prep.termCount,
      prep.normalizedTitle,
      prep.normalizedBody,
      prep.dupHash,
    ]
  );

  await refreshCorpusStats(client);
  return true;
}

export async function refreshCorpusStats(client: Pool | PoolClient): Promise<{
  totalDocs: number;
  avgDocLength: number;
  totalTerms: number;
}> {
  const aggRes = await client.query<{
    total_docs: number;
    avg_doc_length: number;
    total_terms: string;
  }>(
    `SELECT
       COUNT(*)::int AS total_docs,
       COALESCE(AVG(doc_length), 0)::double precision AS avg_doc_length,
       COALESCE(SUM(doc_length), 0)::bigint::text AS total_terms
     FROM search_documents
     WHERE status = 'indexed'`
  );
  const stats = aggRes.rows[0] || { total_docs: 0, avg_doc_length: 0, total_terms: "0" };

  await client.query(
    `INSERT INTO search_corpus_stats (id, total_docs, avg_doc_length, total_terms, last_reindexed_at, updated_at)
     VALUES ('global', $1, $2, $3::bigint, now(), now())
     ON CONFLICT (id) DO UPDATE SET
       total_docs = EXCLUDED.total_docs,
       avg_doc_length = EXCLUDED.avg_doc_length,
       total_terms = EXCLUDED.total_terms,
       last_reindexed_at = now(),
       updated_at = now()`,
    [stats.total_docs, stats.avg_doc_length, stats.total_terms]
  );

  return {
    totalDocs: stats.total_docs,
    avgDocLength: stats.avg_doc_length,
    totalTerms: Number(stats.total_terms || 0),
  };
}

/**
 * Phase 2 Centralized Batched Data Indexing Engine.
 * Safely paginates in batches of 100, tracks lifecycle statuses, updates search_vector + search_documents,
 * refreshes search_corpus_stats, and rebuilds DB-driven vocabulary when documents change.
 */
export async function runSearchIndexing(
  client: Pool | PoolClient,
  options: { mode?: "full" | "incremental" | "outdated"; rebuildVocab?: boolean } = {}
): Promise<IndexerBatchSummary> {
  const startedAt = Date.now();
  const mode = options.mode ?? "incremental";
  const rebuildVocab = options.rebuildVocab ?? true;

  let processed = 0;
  let indexed = 0;
  let skippedUnchanged = 0;
  let failed = 0;

  const BATCH_SIZE = 100;
  let lastId = "";

  while (true) {
    const statusFilter =
      mode === "outdated"
        ? "AND (sd.status IS NULL OR sd.status IN ('pending', 'outdated', 'failed'))"
        : "";

    const batchRes = await client.query<BhajanIndexRow>(
      `SELECT b.id, b.book_id, b.category_id, c.name AS cat_name, c.roman_name AS cat_roman_name,
              b.title, b.roman_title, b.first_line, b.heading, b.tek, b.roman_tek,
              b.tags, b.alternate_spellings, b.full_lyrics_text, b.full_roman_lyrics_text,
              b.phonetic_text, b.page_number, b.bhajan_number, sd.content_hash AS existing_hash, sd.status AS existing_status
       FROM bhajans b
       LEFT JOIN categories c ON c.id = b.category_id
       LEFT JOIN search_documents sd ON sd.bhajan_id = b.id
       WHERE b.id > $1 ${statusFilter}
       ORDER BY b.id ASC
       LIMIT $2`,
      [lastId, BATCH_SIZE]
    );

    if (batchRes.rows.length === 0) break;

    const toUpdate: Array<BhajanIndexRow & ReturnType<typeof extractPreparedFields>> = [];

    for (const row of batchRes.rows) {
      lastId = row.id;
      processed += 1;
      const prep = extractPreparedFields(row);

      if (
        mode === "incremental" &&
        row.existing_status === "indexed" &&
        row.existing_hash === prep.contentHash
      ) {
        skippedUnchanged += 1;
        continue;
      }

      toUpdate.push({ ...row, ...prep });
    }

    if (toUpdate.length > 0) {
      await client.query("BEGIN");
      try {
        // Mark batch as processing briefly inside transaction, update bhajans search_vector, then mark indexed
        await client.query(
          `UPDATE bhajans AS b
           SET search_vector =
                 setweight(to_tsvector('simple', COALESCE(u.wa, '')), 'A') ||
                 setweight(to_tsvector('simple', COALESCE(u.wb, '')), 'B') ||
                 setweight(to_tsvector('simple', COALESCE(u.wc, '')), 'C') ||
                 setweight(to_tsvector('simple', COALESCE(u.wd, '')), 'D'),
               search_normalized_text = u.norm_text
           FROM UNNEST($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[])
             AS u(id, wa, wb, wc, wd, norm_text)
           WHERE b.id = u.id`,
          [
            toUpdate.map((r) => r.id),
            toUpdate.map((r) => r.weightA),
            toUpdate.map((r) => r.weightB),
            toUpdate.map((r) => r.weightC),
            toUpdate.map((r) => r.weightD),
            toUpdate.map((r) => r.combinedNormText),
          ]
        );

        await client.query(
          `INSERT INTO search_documents (
             bhajan_id, book_id, category_id, status, content_hash, doc_length, term_count,
             normalized_title, normalized_body, duplicate_cluster_hash, retry_count, error_message, indexed_at, updated_at
           )
           SELECT u.id, u.book_id, u.category_id, 'indexed', u.content_hash, u.doc_length, u.term_count,
                  u.norm_title, u.norm_body, u.dup_hash, 0, NULL, now(), now()
           FROM UNNEST(
             $1::text[], $2::text[], $3::text[], $4::text[], $5::int[], $6::int[],
             $7::text[], $8::text[], $9::text[]
           ) AS u(id, book_id, category_id, content_hash, doc_length, term_count, norm_title, norm_body, dup_hash)
           ON CONFLICT (bhajan_id) DO UPDATE SET
             book_id = EXCLUDED.book_id,
             category_id = EXCLUDED.category_id,
             status = 'indexed',
             content_hash = EXCLUDED.content_hash,
             doc_length = EXCLUDED.doc_length,
             term_count = EXCLUDED.term_count,
             normalized_title = EXCLUDED.normalized_title,
             normalized_body = EXCLUDED.normalized_body,
             duplicate_cluster_hash = EXCLUDED.duplicate_cluster_hash,
             retry_count = 0,
             error_message = NULL,
             indexed_at = now(),
             updated_at = now()`,
          [
            toUpdate.map((r) => r.id),
            toUpdate.map((r) => r.book_id),
            toUpdate.map((r) => r.category_id),
            toUpdate.map((r) => r.contentHash),
            toUpdate.map((r) => r.docLength),
            toUpdate.map((r) => r.termCount),
            toUpdate.map((r) => r.normalizedTitle),
            toUpdate.map((r) => r.normalizedBody),
            toUpdate.map((r) => r.dupHash),
          ]
        );

        await client.query("COMMIT");
        indexed += toUpdate.length;
      } catch (err) {
        await client.query("ROLLBACK");
        failed += toUpdate.length;
        const msg = err instanceof Error ? err.message.slice(0, 300) : "Batch index error";
        // Record failure status cleanly outside rolled-back transaction
        await client.query(
          `INSERT INTO search_documents (bhajan_id, book_id, category_id, status, retry_count, error_message, updated_at)
           SELECT u.id, u.book_id, u.category_id, 'failed', 1, $4, now()
           FROM UNNEST($1::text[], $2::text[], $3::text[]) AS u(id, book_id, category_id)
           ON CONFLICT (bhajan_id) DO UPDATE SET
             status = 'failed',
             retry_count = search_documents.retry_count + 1,
             error_message = EXCLUDED.error_message,
             updated_at = now()`,
          [
            toUpdate.map((r) => r.id),
            toUpdate.map((r) => r.book_id),
            toUpdate.map((r) => r.category_id),
            msg,
          ]
        );
      }
    }
  }

  const corpus = await refreshCorpusStats(client);
  let vocabResult = { vocabCount: 0, synonymsSeeded: 0 };
  if (rebuildVocab && (indexed > 0 || mode === "full")) {
    vocabResult = await rebuildVocabularyFromDatabase(client);
  } else {
    const vRes = await client.query<{ vocab_size: number }>(
      `SELECT vocab_size FROM search_corpus_stats WHERE id = 'global'`
    );
    vocabResult.vocabCount = vRes.rows[0]?.vocab_size ?? 0;
  }

  return {
    mode,
    processed,
    indexed,
    skippedUnchanged,
    failed,
    vocabCount: vocabResult.vocabCount,
    synonymsSeeded: vocabResult.synonymsSeeded,
    totalDocs: corpus.totalDocs,
    avgDocLength: Math.round(corpus.avgDocLength * 100) / 100,
    durationMs: Date.now() - startedAt,
  };
}
