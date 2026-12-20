import { NextRequest, NextResponse } from "next/server";
import { normalizeSearchQuery } from "@/lib/search-engine/normalizer";
import { checkRateLimit, sanitizeQueryInput } from "@/lib/search-engine/security";
import { correctSpellingWithVocab } from "@/lib/search-engine/spell-checker";
import { buildSearchSuggestions } from "@/lib/search-engine/suggestions";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const rate = checkRateLimit(request, "suggestions", 120, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Rate limit exceeded" },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const { searchParams } = new URL(request.url);
    const q = sanitizeQueryInput(searchParams.get("q"));
    const normalized = normalizeSearchQuery(q);
    const correction = normalized.normalizedQuery
      ? await correctSpellingWithVocab(normalized)
      : null;
    const suggestions = await buildSearchSuggestions(
      normalized.normalizedQuery,
      correction,
      normalized.normalizedQuery ? 1 : 0
    );

    return NextResponse.json(
      {
        query: q,
        normalizedQuery: normalized.normalizedQuery,
        correction,
        suggestions,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("Suggestions API error:", err instanceof Error ? err.message : err);
    return NextResponse.json(
      { error: "Unable to load suggestions." },
      { status: 500 }
    );
  }
}
