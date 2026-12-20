import { query } from "@/lib/db";
import { tokenizeAllOccurrences } from "./normalizer";
import type { CorpusStats } from "./types";

/**
 * Phase 11: True Okapi BM25 Lexical Scorer (explicitly separate from PostgreSQL ts_rank).
 *
 * BM25(D, Q) = SUM_{t in Q} IDF(t) * (tf * (k1 + 1)) / (tf + k1 * (1 - b + b * |D| / avgdl))
 * IDF(t) = ln((N - df(t) + 0.5) / (df(t) + 0.5) + 1)
 */
export interface Bm25Config {
  k1: number;
  b: number;
  titleTermMultiplier: number;
}

export const DEFAULT_BM25_CONFIG: Bm25Config = {
  k1: 1.5,
  b: 0.75,
  titleTermMultiplier: 2.5,
};

export interface Bm25DocumentInput {
  bhajanId: string;
  titleText: string;
  bodyText: string;
  docLength: number;
}

let corpusStatsCache: { value: CorpusStats; expiresAt: number } | null = null;

export function invalidateCorpusStatsCache() {
  corpusStatsCache = null;
}

export async function getCorpusStats(): Promise<CorpusStats> {
  const now = Date.now();
  if (corpusStatsCache && now < corpusStatsCache.expiresAt) {
    return corpusStatsCache.value;
  }

  const rows = await query<{
    total_docs: number;
    avg_doc_length: number;
    total_terms: string;
    vocab_size: number;
    last_reindexed_at: string | null;
  }>(
    `SELECT total_docs, avg_doc_length, total_terms::text, vocab_size, last_reindexed_at::text
     FROM search_corpus_stats WHERE id = 'global' LIMIT 1`
  );

  const row = rows[0];
  const stats: CorpusStats = row
    ? {
        totalDocs: Math.max(1, row.total_docs),
        avgDocLength: Math.max(1, row.avg_doc_length),
        totalTerms: Number(row.total_terms || 0),
        vocabSize: row.vocab_size || 0,
        lastReindexedAt: row.last_reindexed_at,
      }
    : {
        totalDocs: 1,
        avgDocLength: 60,
        totalTerms: 0,
        vocabSize: 0,
        lastReindexedAt: null,
      };

  corpusStatsCache = { value: stats, expiresAt: now + 60_000 };
  return stats;
}

export async function getTermDocumentFrequencies(
  terms: string[]
): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  if (terms.length === 0) return map;

  const rows = await query<{ normalized_term: string; df: number }>(
    `SELECT normalized_term, MAX(doc_freq)::int AS df
     FROM search_vocabulary
     WHERE normalized_term = ANY($1::text[])
     GROUP BY normalized_term`,
    [terms]
  );

  for (const r of rows) {
    map.set(r.normalized_term, r.df);
  }
  return map;
}

export function computeIdf(totalDocs: number, docFreq: number): number {
  const N = Math.max(1, totalDocs);
  const df = Math.max(0, Math.min(N, docFreq));
  return Math.log((N - df + 0.5) / (df + 0.5) + 1);
}

/**
 * Computes Okapi BM25 scores over a bounded candidate set retrieved from Postgres.
 */
export function computeBm25Scores(
  queryTerms: string[],
  docs: Bm25DocumentInput[],
  corpusStats: CorpusStats,
  dfMap: Map<string, number>,
  cfg: Bm25Config = DEFAULT_BM25_CONFIG
): Map<string, number> {
  const scores = new Map<string, number>();
  if (queryTerms.length === 0 || docs.length === 0) return scores;

  const avgdl = Math.max(1, corpusStats.avgDocLength);
  const uniqueQueryTerms = Array.from(new Set(queryTerms));

  for (const doc of docs) {
    const titleTokens = tokenizeAllOccurrences(doc.titleText);
    const bodyTokens = tokenizeAllOccurrences(doc.bodyText);

    const tfMap = new Map<string, number>();
    for (const t of titleTokens) {
      tfMap.set(t, (tfMap.get(t) ?? 0) + cfg.titleTermMultiplier);
    }
    for (const t of bodyTokens) {
      tfMap.set(t, (tfMap.get(t) ?? 0) + 1);
    }

    const dl = Math.max(1, doc.docLength || bodyTokens.length + titleTokens.length);
    let score = 0;

    for (const term of uniqueQueryTerms) {
      const tf = tfMap.get(term) ?? 0;
      if (tf <= 0) continue;

      const df = dfMap.get(term) ?? 1;
      const idf = computeIdf(corpusStats.totalDocs, df);
      const numerator = tf * (cfg.k1 + 1);
      const denominator = tf + cfg.k1 * (1 - cfg.b + (cfg.b * dl) / avgdl);
      score += idf * (numerator / denominator);
    }

    scores.set(doc.bhajanId, Math.round(score * 10000) / 10000);
  }

  return scores;
}
