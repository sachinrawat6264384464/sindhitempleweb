import { NextRequest, NextResponse } from "next/server";
import { executeIntelligentSearch } from "@/lib/search-engine/engine";
import {
  checkRateLimit,
  parseBoundedInt,
  sanitizeQueryInput,
  verifyAdminAuthorization,
} from "@/lib/search-engine/security";
import type { SearchScript, SearchSort } from "@/lib/search-engine/types";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const rate = checkRateLimit(request, "search", 120, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Too many search requests. Please slow down." },
        {
          status: 429,
          headers: { "Retry-After": String(rate.retryAfterSeconds) },
        }
      );
    }

    const { searchParams } = new URL(request.url);
    const q = sanitizeQueryInput(searchParams.get("q"));
    const catsRaw = sanitizeQueryInput(searchParams.get("categories") || searchParams.get("category"));
    const categories = catsRaw
      ? catsRaw.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 25)
      : [];
    const tagsRaw = sanitizeQueryInput(searchParams.get("tags"));
    const tags = tagsRaw
      ? tagsRaw.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 20)
      : [];

    const scriptRaw = (searchParams.get("script") || "all").toLowerCase();
    const script: SearchScript =
      scriptRaw === "hindi" || scriptRaw === "roman" || scriptRaw === "both"
        ? scriptRaw
        : "all";

    const sortRaw = (searchParams.get("sort") || "relevance").toLowerCase();
    const sortBy: SearchSort =
      sortRaw === "title" || sortRaw === "order" ? sortRaw : "relevance";

    const page = parseBoundedInt(searchParams.get("page"), 1, 1, 100);
    const limit = parseBoundedInt(searchParams.get("limit"), 20, 1, 50);
    const bookId = sanitizeQueryInput(searchParams.get("book"));
    const noCorrect =
      searchParams.get("noCorrect") === "1" ||
      searchParams.get("noCorrect") === "true" ||
      searchParams.get("exact") === "1" ||
      searchParams.get("exact") === "true";

    // Expose internal scoring breakdown only when explicitly requested by an authorized admin
    const wantsDebug = searchParams.get("debug") === "1";
    const includeDebug =
      wantsDebug &&
      (process.env.NODE_ENV !== "production" || verifyAdminAuthorization(request).authorized);

    const payload = await executeIntelligentSearch({
      query: q,
      categories,
      tags,
      script,
      sortBy,
      page,
      limit,
      bookId: bookId || undefined,
      noCorrect,
      includeDebug,
      source: "api",
    });

    return NextResponse.json(payload, {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
        "X-RateLimit-Remaining": String(rate.remaining),
      },
    });
  } catch (err) {
    console.error("Search API error:", err instanceof Error ? err.message : err);
    return NextResponse.json(
      { error: "Unable to complete search right now." },
      { status: 500 }
    );
  }
}
