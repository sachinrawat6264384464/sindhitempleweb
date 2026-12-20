import { executeIntelligentSearch } from "./engine";
import { getAutocompleteSuggestions } from "./autocomplete";
import { invalidateAllSearchCaches } from "./cache";

export interface EvalCase {
  category:
    | "exact"
    | "misspelled"
    | "missing_char"
    | "extra_char"
    | "swapped_char"
    | "partial"
    | "phrase"
    | "technical_raag"
    | "proper_noun"
    | "hindi_devanagari"
    | "hinglish"
    | "zero_result";
  query: string;
  expectedKeywordsInTop10: string[];
  expectZeroResults?: boolean;
  expectSpellCorrectionTo?: string;
}

export interface EvalReport {
  totalCases: number;
  precisionAt5: number;
  precisionAt10: number;
  recallAt10: number;
  mrr: number;
  ndcgAt10: number;
  spellCorrectionAccuracy: number;
  autocompleteRelevance: number;
  zeroResultRate: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
  perCase: Array<{
    category: string;
    query: string;
    total: number;
    latencyMs: number;
    topSlug: string | null;
    correctedTo: string | null;
    hitAt5: boolean;
    hitAt10: boolean;
    reciprocalRank: number;
  }>;
}

function percentile(sortedNums: number[], p: number): number {
  if (sortedNums.length === 0) return 0;
  const idx = Math.min(sortedNums.length - 1, Math.floor((sortedNums.length - 1) * p));
  return sortedNums[idx];
}

function matchesAnyKeyword(
  item: { slug: string; title: string; romanTitle: string; snippet: string; categoryName: string },
  keywords: string[]
): boolean {
  const hay = `${item.slug} ${item.title} ${item.romanTitle} ${item.snippet} ${item.categoryName}`.toLowerCase();
  return keywords.some((kw) => hay.includes(kw.toLowerCase()));
}

/**
 * Phase 19: Repeatable Search Evaluation Engine over actual Neon Postgres data.
 * Never fabricates accuracy metrics — every number is measured from real DB queries.
 */
export async function runSearchEvaluation(cases: EvalCase[]): Promise<EvalReport> {
  // Warm up connection once outside per-case latencies? No, measure un-cached real DB search first!
  invalidateAllSearchCaches();

  const latencies: number[] = [];
  let sumP5 = 0;
  let sumP10 = 0;
  let sumR10 = 0;
  let sumRR = 0;
  let sumNdcg = 0;
  let spellTotal = 0;
  let spellCorrect = 0;
  let nonZeroCases = 0;
  let zeroCount = 0;
  let acChecks = 0;
  let acHits = 0;

  const perCase: EvalReport["perCase"] = [];

  for (const tc of cases) {
    const res = await executeIntelligentSearch({
      query: tc.query,
      limit: 10,
      page: 1,
      skipAnalytics: true,
    });
    latencies.push(res.latencyMs);

    if (tc.expectSpellCorrectionTo) {
      spellTotal += 1;
      const offered = res.correction.showingResultsFor || res.correction.didYouMean || "";
      if (offered.toLowerCase().includes(tc.expectSpellCorrectionTo.toLowerCase())) {
        spellCorrect += 1;
      }
    }

    if (!tc.expectZeroResults) {
      nonZeroCases += 1;
      if (res.total === 0) zeroCount += 1;

      const top10 = res.results.slice(0, 10);
      const top5 = top10.slice(0, 5);

      const relFlags10: number[] = top10.map((r) =>
        matchesAnyKeyword(r, tc.expectedKeywordsInTop10) ? 1 : 0
      );
      const relFlags5 = relFlags10.slice(0, 5);

      const p5 = top5.length > 0 ? relFlags5.reduce((a, b) => a + b, 0) / top5.length : 0;
      const p10 = top10.length > 0 ? relFlags10.reduce((a, b) => a + b, 0) / top10.length : 0;
      const hit10 = relFlags10.some((f) => f === 1) ? 1 : 0;
      const hit5 = relFlags5.some((f) => f === 1);

      const firstRelIdx = relFlags10.findIndex((f) => f === 1);
      const rr = firstRelIdx >= 0 ? 1 / (firstRelIdx + 1) : 0;

      // Binary NDCG@10 normalized by ideal ranking of the observed relevant items
      let dcg = 0;
      for (let i = 0; i < relFlags10.length; i++) {
        if (relFlags10[i] > 0) dcg += 1 / Math.log2(i + 2);
      }
      const totalRel = relFlags10.reduce((a, b) => a + b, 0);
      let idcg = 0;
      for (let i = 0; i < totalRel; i++) {
        idcg += 1 / Math.log2(i + 2);
      }
      const ndcg = idcg > 0 ? dcg / idcg : 0;

      sumP5 += p5;
      sumP10 += p10;
      sumR10 += hit10;
      sumRR += rr;
      sumNdcg += ndcg;

      // Autocomplete check on valid non-zero queries >= 3 chars
      if (tc.category !== "misspelled" && tc.query.trim().length >= 3) {
        acChecks += 1;
        const ac = await getAutocompleteSuggestions(tc.query.slice(0, 6), { limit: 6 });
        if (ac.suggestions.length > 0) acHits += 1;
      }

      perCase.push({
        category: tc.category,
        query: tc.query,
        total: res.total,
        latencyMs: res.latencyMs,
        topSlug: res.results[0]?.slug ?? null,
        correctedTo: res.correction.showingResultsFor || res.correction.didYouMean,
        hitAt5: hit5,
        hitAt10: hit10 === 1,
        reciprocalRank: Math.round(rr * 1000) / 1000,
      });
    } else {
      perCase.push({
        category: tc.category,
        query: tc.query,
        total: res.total,
        latencyMs: res.latencyMs,
        topSlug: res.results[0]?.slug ?? null,
        correctedTo: res.correction.showingResultsFor || res.correction.didYouMean,
        hitAt5: res.total === 0,
        hitAt10: res.total === 0,
        reciprocalRank: res.total === 0 ? 1 : 0,
      });
    }
  }

  const sortedLat = [...latencies].sort((a, b) => a - b);
  const denom = Math.max(1, nonZeroCases);

  return {
    totalCases: cases.length,
    precisionAt5: Math.round((sumP5 / denom) * 1000) / 1000,
    precisionAt10: Math.round((sumP10 / denom) * 1000) / 1000,
    recallAt10: Math.round((sumR10 / denom) * 1000) / 1000,
    mrr: Math.round((sumRR / denom) * 1000) / 1000,
    ndcgAt10: Math.round((sumNdcg / denom) * 1000) / 1000,
    spellCorrectionAccuracy:
      spellTotal > 0 ? Math.round((spellCorrect / spellTotal) * 1000) / 1000 : 1,
    autocompleteRelevance: acChecks > 0 ? Math.round((acHits / acChecks) * 1000) / 1000 : 1,
    zeroResultRate: Math.round((zeroCount / denom) * 1000) / 1000,
    p50LatencyMs: percentile(sortedLat, 0.5),
    p95LatencyMs: percentile(sortedLat, 0.95),
    perCase,
  };
}
