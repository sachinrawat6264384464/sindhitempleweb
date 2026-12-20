import { NextRequest, NextResponse } from "next/server";
import { getPool } from "@/lib/db";
import { invalidateCorpusStatsCache } from "@/lib/search-engine/bm25";
import { invalidateAllSearchCaches } from "@/lib/search-engine/cache";
import { runSearchIndexing } from "@/lib/search-engine/indexer";
import { verifyAdminAuthorization } from "@/lib/search-engine/security";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const auth = verifyAdminAuthorization(request);
  if (!auth.authorized) {
    return NextResponse.json({ error: auth.reason || "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await request.json().catch(() => ({}))) as {
      mode?: string;
      rebuildVocab?: boolean;
    };
    const mode =
      body.mode === "full" || body.mode === "outdated" ? body.mode : "incremental";
    const rebuildVocab = body.rebuildVocab !== false;

    const pool = getPool();
    const summary = await runSearchIndexing(pool, { mode, rebuildVocab });
    invalidateCorpusStatsCache();
    invalidateAllSearchCaches();

    return NextResponse.json({ ok: true, summary }, { status: 200 });
  } catch (err) {
    console.error("Admin reindex error:", err instanceof Error ? err.message : err);
    return NextResponse.json(
      { error: "Reindexing failed. Check server logs." },
      { status: 500 }
    );
  }
}
