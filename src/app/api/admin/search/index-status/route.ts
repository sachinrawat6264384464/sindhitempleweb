import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { verifyAdminAuthorization } from "@/lib/search-engine/security";
import { detectDuplicateCompositions } from "@/lib/search-engine/sync";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = verifyAdminAuthorization(request);
  if (!auth.authorized) {
    return NextResponse.json({ error: auth.reason || "Unauthorized" }, { status: 401 });
  }

  try {
    const [statusRes, corpusRes, failedRes, duplicates] = await Promise.all([
      query<{ status: string; count: number }>(
        `SELECT status, COUNT(*)::int AS count FROM search_documents GROUP BY status ORDER BY status`
      ),
      query<{
        total_docs: number;
        avg_doc_length: number;
        total_terms: string;
        vocab_size: number;
        last_reindexed_at: string | null;
      }>(
        `SELECT total_docs, avg_doc_length, total_terms::text, vocab_size, last_reindexed_at::text
         FROM search_corpus_stats WHERE id = 'global' LIMIT 1`
      ),
      query<{ bhajan_id: string; error_message: string | null; retry_count: number; updated_at: string }>(
        `SELECT bhajan_id, error_message, retry_count, updated_at::text
         FROM search_documents WHERE status = 'failed' ORDER BY updated_at DESC LIMIT 20`
      ),
      detectDuplicateCompositions(15),
    ]);

    return NextResponse.json(
      {
        corpus: corpusRes[0] || null,
        statuses: statusRes,
        failedDocuments: failedRes,
        duplicateCompositions: duplicates,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("Admin index-status error:", err instanceof Error ? err.message : err);
    return NextResponse.json(
      { error: "Unable to read index status." },
      { status: 500 }
    );
  }
}
