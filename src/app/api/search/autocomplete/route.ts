import { NextRequest, NextResponse } from "next/server";
import { getAutocompleteSuggestions } from "@/lib/search-engine/autocomplete";
import {
  checkRateLimit,
  parseBoundedInt,
  sanitizeQueryInput,
} from "@/lib/search-engine/security";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const rate = checkRateLimit(request, "autocomplete", 240, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Rate limit exceeded" },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const { searchParams } = new URL(request.url);
    const q = sanitizeQueryInput(searchParams.get("q"));
    const limit = parseBoundedInt(searchParams.get("limit"), 8, 1, 12);
    const catsRaw = sanitizeQueryInput(searchParams.get("categories"));
    const categories = catsRaw
      ? catsRaw.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 25)
      : [];
    const bookId = sanitizeQueryInput(searchParams.get("book"));

    const data = await getAutocompleteSuggestions(q, { limit, categories, bookId });

    return NextResponse.json(data, {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
        "X-RateLimit-Remaining": String(rate.remaining),
      },
    });
  } catch (err) {
    console.error("Autocomplete API error:", err instanceof Error ? err.message : err);
    return NextResponse.json(
      { error: "Unable to fetch autocomplete suggestions." },
      { status: 500 }
    );
  }
}
