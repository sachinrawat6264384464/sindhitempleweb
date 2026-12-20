import { query } from "@/lib/db";

export interface SearchEventInput {
  originalQuery: string;
  normalizedQuery: string;
  correctedQuery: string | null;
  correctionConfidence: number | null;
  correctionAccepted: boolean | null;
  resultCount: number;
  selectedBhajanId?: string | null;
  latencyMs: number;
  source?: "web" | "api" | "autocomplete";
}

export async function recordSearchEvent(event: SearchEventInput): Promise<void> {
  if (!event.normalizedQuery) return;
  try {
    await query(
      `INSERT INTO search_analytics (
         original_query, normalized_query, corrected_query, correction_confidence,
         correction_accepted, result_count, selected_bhajan_id, latency_ms, had_zero_results, source
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        event.originalQuery.slice(0, 200),
        event.normalizedQuery.slice(0, 200),
        event.correctedQuery ? event.correctedQuery.slice(0, 200) : null,
        event.correctionConfidence,
        event.correctionAccepted,
        Math.max(0, event.resultCount),
        event.selectedBhajanId || null,
        Math.max(0, Math.round(event.latencyMs)),
        event.resultCount === 0,
        event.source ?? "web",
      ]
    );
  } catch {
    // Non-blocking analytics: never break search requests
  }
}

export async function getSearchAnalyticsSummary(days = 30) {
  const safeDays = Math.min(365, Math.max(1, days));

  const [totalsRes, topQueriesRes, zeroQueriesRes] = await Promise.all([
    query<{
      total_searches: number;
      zero_result_searches: number;
      clicks: number;
      corrections_offered: number;
      corrections_accepted: number;
      p50_latency_ms: number;
      p95_latency_ms: number;
    }>(
      `SELECT
         COUNT(*)::int AS total_searches,
         SUM(CASE WHEN had_zero_results THEN 1 ELSE 0 END)::int AS zero_result_searches,
         COUNT(selected_bhajan_id)::int AS clicks,
         SUM(CASE WHEN corrected_query IS NOT NULL AND corrected_query <> normalized_query THEN 1 ELSE 0 END)::int AS corrections_offered,
         SUM(CASE WHEN correction_accepted = true THEN 1 ELSE 0 END)::int AS corrections_accepted,
         COALESCE(PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY latency_ms), 0)::double precision AS p50_latency_ms,
         COALESCE(PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY latency_ms), 0)::double precision AS p95_latency_ms
       FROM search_analytics
       WHERE created_at >= now() - ($1::text || ' days')::interval`,
      [String(safeDays)]
    ),

    query<{ normalized_query: string; count: number; avg_results: number }>(
      `SELECT normalized_query, COUNT(*)::int AS count, ROUND(AVG(result_count))::int AS avg_results
       FROM search_analytics
       WHERE created_at >= now() - ($1::text || ' days')::interval
       GROUP BY normalized_query
       ORDER BY COUNT(*) DESC
       LIMIT 15`,
      [String(safeDays)]
    ),

    query<{ original_query: string; count: number; last_seen: string }>(
      `SELECT original_query, COUNT(*)::int AS count, MAX(created_at)::text AS last_seen
       FROM search_analytics
       WHERE had_zero_results = true
         AND created_at >= now() - ($1::text || ' days')::interval
       GROUP BY original_query
       ORDER BY COUNT(*) DESC
       LIMIT 15`,
      [String(safeDays)]
    ),
  ]);

  const t = totalsRes[0] || {
    total_searches: 0,
    zero_result_searches: 0,
    clicks: 0,
    corrections_offered: 0,
    corrections_accepted: 0,
    p50_latency_ms: 0,
    p95_latency_ms: 0,
  };

  return {
    windowDays: safeDays,
    totalSearches: t.total_searches,
    zeroResultRate:
      t.total_searches > 0
        ? Math.round((t.zero_result_searches / t.total_searches) * 10000) / 10000
        : 0,
    ctr:
      t.total_searches > 0 ? Math.round((t.clicks / t.total_searches) * 10000) / 10000 : 0,
    correctionAcceptanceRate:
      t.corrections_offered > 0
        ? Math.round((t.corrections_accepted / t.corrections_offered) * 10000) / 10000
        : 0,
    p50LatencyMs: Math.round(t.p50_latency_ms * 100) / 100,
    p95LatencyMs: Math.round(t.p95_latency_ms * 100) / 100,
    topQueries: topQueriesRes,
    zeroResultQueries: zeroQueriesRes,
  };
}
