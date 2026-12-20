import { NextRequest, NextResponse } from "next/server";
import { getSearchAnalyticsSummary } from "@/lib/search-engine/analytics";
import { parseBoundedInt, verifyAdminAuthorization } from "@/lib/search-engine/security";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = verifyAdminAuthorization(request);
  if (!auth.authorized) {
    return NextResponse.json({ error: auth.reason || "Unauthorized" }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(request.url);
    const days = parseBoundedInt(searchParams.get("days"), 30, 1, 365);
    const summary = await getSearchAnalyticsSummary(days);
    return NextResponse.json(summary, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    console.error("Admin analytics error:", err instanceof Error ? err.message : err);
    return NextResponse.json(
      { error: "Unable to fetch search analytics." },
      { status: 500 }
    );
  }
}
