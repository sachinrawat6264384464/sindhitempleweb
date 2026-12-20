import { NextResponse } from "next/server";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const [corpusRes, statusRes, synRes] = await Promise.all([
      query<{
        total_docs: number;
        avg_doc_length: number;
        vocab_size: number;
        last_reindexed_at: string | null;
      }>(
        `SELECT total_docs, avg_doc_length, vocab_size, last_reindexed_at::text
         FROM search_corpus_stats WHERE id = 'global' LIMIT 1`
      ),
      query<{ status: string; count: number }>(
        `SELECT status, COUNT(*)::int AS count FROM search_documents GROUP BY status ORDER BY status`
      ),
      query<{ active_synonyms: number }>(
        `SELECT COUNT(*)::int AS active_synonyms FROM search_synonyms WHERE enabled = true`
      ),
    ]);

    const corpus = corpusRes[0] || {
      total_docs: 0,
      avg_doc_length: 0,
      vocab_size: 0,
      last_reindexed_at: null,
    };

    const statusCounts: Record<string, number> = {};
    for (const r of statusRes) {
      statusCounts[r.status] = r.count;
    }

    return NextResponse.json(
      {
        status: "healthy",
        engine: "neon-postgres-lexical-bm25-rrf",
        indexedDocs: corpus.total_docs,
        avgDocLength: Math.round((corpus.avg_doc_length || 0) * 100) / 100,
        vocabSize: corpus.vocab_size,
        activeSynonymGroups: synRes[0]?.active_synonyms ?? 0,
        lastReindexedAt: corpus.last_reindexed_at,
        indexStatuses: statusCounts,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return NextResponse.json(
      {
        status: "unhealthy",
        error: err instanceof Error ? err.message : "Database unavailable",
      },
      { status: 500 }
    );
  }
}
