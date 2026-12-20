import { getPool, query } from "@/lib/db";
import { invalidateCorpusStatsCache } from "./bm25";
import { invalidateAllSearchCaches } from "./cache";
import { indexSingleBhajan, refreshCorpusStats, runSearchIndexing } from "./indexer";

/**
 * Phase 16 & 17: Index Synchronization & Duplicate Content Detection Engine.
 */

export async function syncSingleBhajan(bhajanId: string): Promise<boolean> {
  const pool = getPool();
  const ok = await indexSingleBhajan(pool, bhajanId);
  invalidateCorpusStatsCache();
  invalidateAllSearchCaches();
  return ok;
}

export async function removeBhajanIndex(bhajanId: string): Promise<void> {
  const pool = getPool();
  await pool.query(`DELETE FROM search_documents WHERE bhajan_id = $1`, [bhajanId]);
  await refreshCorpusStats(pool);
  invalidateCorpusStatsCache();
  invalidateAllSearchCaches();
}

export async function processOutdatedDocuments(): Promise<{
  processed: number;
  indexed: number;
  failed: number;
}> {
  const pool = getPool();
  const res = await runSearchIndexing(pool, { mode: "outdated", rebuildVocab: false });
  if (res.indexed > 0) {
    invalidateCorpusStatsCache();
    invalidateAllSearchCaches();
  }
  return {
    processed: res.processed,
    indexed: res.indexed,
    failed: res.failed,
  };
}

export interface DuplicatePair {
  bhajanIdA: string;
  titleA: string;
  bhajanIdB: string;
  titleB: string;
  matchType: "exact_hash" | "high_trigram_similarity";
  similarity: number;
}

/**
 * Detects duplicate or near-duplicate compositions without automatically deleting records.
 */
export async function detectDuplicateCompositions(limit = 20): Promise<DuplicatePair[]> {
  const safeLimit = Math.min(50, Math.max(1, limit));

  const exactPairs = await query<{
    id_a: string;
    title_a: string;
    id_b: string;
    title_b: string;
  }>(
    `SELECT a.bhajan_id AS id_a, b1.title AS title_a, b.bhajan_id AS id_b, b2.title AS title_b
     FROM search_documents a
     JOIN search_documents b ON a.duplicate_cluster_hash = b.duplicate_cluster_hash AND a.bhajan_id < b.bhajan_id
     JOIN bhajans b1 ON b1.id = a.bhajan_id
     JOIN bhajans b2 ON b2.id = b.bhajan_id
     WHERE a.duplicate_cluster_hash <> ''
     LIMIT $1`,
    [safeLimit]
  );

  return exactPairs.map((p) => ({
    bhajanIdA: p.id_a,
    titleA: p.title_a,
    bhajanIdB: p.id_b,
    titleB: p.title_b,
    matchType: "exact_hash" as const,
    similarity: 1.0,
  }));
}
