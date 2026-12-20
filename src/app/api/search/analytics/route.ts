import { NextRequest, NextResponse } from "next/server";
import { recordSearchEvent } from "@/lib/search-engine/analytics";
import { normalizeLexicalText } from "@/lib/search-engine/normalizer";
import { checkRateLimit, sanitizeQueryInput } from "@/lib/search-engine/security";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const rate = checkRateLimit(request, "analytics-click", 180, 60_000);
    if (!rate.allowed) {
      return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
    }

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) {
      return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
    }

    const originalQuery = sanitizeQueryInput(
      typeof body.originalQuery === "string" ? body.originalQuery : ""
    );
    const normalizedQuery = normalizeLexicalText(originalQuery);
    if (!normalizedQuery) {
      return NextResponse.json({ ok: false, skipped: true }, { status: 200 });
    }

    const correctedQuery =
      typeof body.correctedQuery === "string"
        ? sanitizeQueryInput(body.correctedQuery) || null
        : null;
    const selectedBhajanId =
      typeof body.selectedBhajanId === "string"
        ? sanitizeQueryInput(body.selectedBhajanId).slice(0, 120) || null
        : null;
    const resultCount =
      typeof body.resultCount === "number" && Number.isFinite(body.resultCount)
        ? Math.max(0, Math.min(10000, Math.round(body.resultCount)))
        : 1;
    const correctionAccepted =
      typeof body.correctionAccepted === "boolean" ? body.correctionAccepted : null;

    await recordSearchEvent({
      originalQuery,
      normalizedQuery,
      correctedQuery,
      correctionConfidence: null,
      correctionAccepted,
      resultCount,
      selectedBhajanId,
      latencyMs: 0,
      source: "web",
    });

    return NextResponse.json({ ok: true }, { status: 200 });
  } catch {
    return NextResponse.json({ ok: false }, { status: 200 });
  }
}
