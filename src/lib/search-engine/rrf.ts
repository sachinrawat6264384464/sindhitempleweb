/**
 * Phase 12: Reciprocal Rank Fusion (RRF) Engine.
 * RRF(d) = SUM_{i} weight_i * (1 / (k + rank_i(d)))
 * Combines heterogeneous retrieval signals cleanly without requiring compatible score scales.
 */

export interface RrfWeights {
  exact: number;
  phrase: number;
  coverage: number;
  fts: number;
  bm25: number;
  prefix: number;
  trigram: number;
  synonym: number;
  phonetic: number;
}

export const DEFAULT_RRF_K = 60;

export const DEFAULT_RRF_WEIGHTS: RrfWeights = {
  exact: 3.0,
  phrase: 2.2,
  coverage: 2.8,
  fts: 1.6,
  bm25: 1.5,
  prefix: 1.1,
  trigram: 0.9,
  synonym: 0.85,
  phonetic: 0.8,
};

export type SignalRanks = Partial<Record<keyof RrfWeights, number | null>>;

export function computeRrfScore(
  ranks: SignalRanks,
  k: number = DEFAULT_RRF_K,
  weights: RrfWeights = DEFAULT_RRF_WEIGHTS
): number {
  let total = 0;
  (Object.keys(weights) as Array<keyof RrfWeights>).forEach((signal) => {
    const rank = ranks[signal];
    if (typeof rank === "number" && rank > 0) {
      total += weights[signal] / (k + rank);
    }
  });
  return Math.round(total * 1_000_000) / 1_000_000;
}

/**
 * Assigns 1-based dense/competition ranks for a map of id -> numeric metric descending.
 */
export function buildRankMap(
  entries: Array<{ id: string; score: number }>
): Map<string, number> {
  const positive = entries.filter((e) => e.score > 0).sort((a, b) => b.score - a.score);
  const rankMap = new Map<string, number>();
  positive.forEach((entry, idx) => {
    rankMap.set(entry.id, idx + 1);
  });
  return rankMap;
}
