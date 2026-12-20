import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { invalidateAllSearchCaches } from "@/lib/search-engine/cache";
import {
  cleanTextPreservingScript,
  normalizeLexicalText,
} from "@/lib/search-engine/normalizer";
import { verifyAdminAuthorization } from "@/lib/search-engine/security";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = verifyAdminAuthorization(request);
  if (!auth.authorized) {
    return NextResponse.json({ error: auth.reason || "Unauthorized" }, { status: 401 });
  }

  try {
    const rows = await query(
      `SELECT id, group_key, term, normalized_term, synonyms, language, enabled, notes, updated_at
       FROM search_synonyms
       ORDER BY group_key ASC, term ASC`
    );
    return NextResponse.json({ synonyms: rows }, { status: 200 });
  } catch (err) {
    console.error("Admin GET synonyms error:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Unable to fetch synonyms." }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const auth = verifyAdminAuthorization(request);
  if (!auth.authorized) {
    return NextResponse.json({ error: auth.reason || "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await request.json().catch(() => null)) as {
      groupKey?: string;
      term?: string;
      synonyms?: string[];
      language?: "hi" | "roman" | "mixed";
      enabled?: boolean;
      notes?: string;
    } | null;

    if (!body || !body.groupKey || !body.term || !Array.isArray(body.synonyms)) {
      return NextResponse.json(
        { error: "groupKey, term, and synonyms[] are required." },
        { status: 400 }
      );
    }

    const groupKey = normalizeLexicalText(body.groupKey).slice(0, 60);
    const term = cleanTextPreservingScript(body.term).slice(0, 80);
    const normalizedTerm = normalizeLexicalText(term);
    const synonyms = body.synonyms
      .map((s) => cleanTextPreservingScript(String(s)).slice(0, 80))
      .filter(Boolean)
      .slice(0, 20);
    const language =
      body.language === "hi" || body.language === "roman" ? body.language : "mixed";
    const enabled = body.enabled !== false;
    const notes = cleanTextPreservingScript(body.notes || "").slice(0, 300);

    if (!groupKey || !normalizedTerm || synonyms.length === 0) {
      return NextResponse.json({ error: "Invalid synonym values." }, { status: 400 });
    }

    const rows = await query(
      `INSERT INTO search_synonyms (group_key, term, normalized_term, synonyms, language, enabled, notes, updated_at)
       VALUES ($1, $2, $3, $4::text[], $5, $6, $7, now())
       ON CONFLICT (group_key, normalized_term) DO UPDATE SET
         term = EXCLUDED.term,
         synonyms = EXCLUDED.synonyms,
         language = EXCLUDED.language,
         enabled = EXCLUDED.enabled,
         notes = EXCLUDED.notes,
         updated_at = now()
       RETURNING id, group_key, term, normalized_term, synonyms, language, enabled, notes`,
      [groupKey, term, normalizedTerm, synonyms, language, enabled, notes]
    );

    invalidateAllSearchCaches();
    return NextResponse.json({ synonym: rows[0] }, { status: 200 });
  } catch (err) {
    console.error("Admin POST synonyms error:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Unable to save synonym." }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  const auth = verifyAdminAuthorization(request);
  if (!auth.authorized) {
    return NextResponse.json({ error: auth.reason || "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await request.json().catch(() => null)) as {
      id?: number;
      enabled?: boolean;
    } | null;

    if (!body || typeof body.id !== "number" || typeof body.enabled !== "boolean") {
      return NextResponse.json({ error: "id and enabled boolean required." }, { status: 400 });
    }

    const rows = await query(
      `UPDATE search_synonyms SET enabled = $2, updated_at = now() WHERE id = $1
       RETURNING id, group_key, term, enabled`,
      [body.id, body.enabled]
    );

    if (rows.length === 0) {
      return NextResponse.json({ error: "Synonym group not found." }, { status: 404 });
    }

    invalidateAllSearchCaches();
    return NextResponse.json({ synonym: rows[0] }, { status: 200 });
  } catch (err) {
    console.error("Admin PATCH synonyms error:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Unable to update synonym." }, { status: 500 });
  }
}
