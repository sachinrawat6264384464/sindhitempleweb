import { query } from "@/lib/db";
import { getCachedValue, setCachedValue } from "./cache";
import { normalizeLexicalText, toSafePhoneticTerm } from "./normalizer";
import type { AutocompleteSuggestion } from "./types";

type VocabAcRow = {
  term: string;
  normalized_term: string;
  term_type: "title" | "phrase" | "word" | "category" | "tag";
  language: "hi" | "roman" | "mixed";
  doc_freq: number;
  total_freq: number;
  sim: number;
  exact_prefix: boolean;
};

type TitleSlugRow = {
  slug: string;
  title: string;
  roman_title: string;
  cat_name: string;
};

/**
 * Phase 6: Real-Time Database-Driven Autocomplete Engine.
 * Supports prefix matching, phrase matching, popular searches, and fuzzy fallbacks
 * without exposing private/unauthorized data or loading full tables into memory.
 */
export async function getAutocompleteSuggestions(
  rawQuery: string,
  options: { limit?: number; categories?: string[]; bookId?: string } = {}
): Promise<{
  query: string;
  normalizedQuery: string;
  cached: boolean;
  suggestions: AutocompleteSuggestion[];
}> {
  const limit = Math.min(12, Math.max(1, options.limit ?? 8));
  const norm = normalizeLexicalText(rawQuery);
  const cats = (options.categories ?? []).filter(Boolean);
  const bookId = options.bookId && options.bookId !== "all" ? options.bookId.trim() : null;

  if (norm.length < 2) {
    // Return top popular/core categories & titles if requested on focus? Respect configurable min length (2 chars)
    return { query: rawQuery, normalizedQuery: norm, cached: false, suggestions: [] };
  }

  const cacheKey = `ac:${norm}:${limit}:${cats.join(",")}:${bookId ?? "all"}`;
  const cached = getCachedValue<AutocompleteSuggestion[]>(cacheKey);
  if (cached) {
    return { query: rawQuery, normalizedQuery: norm, cached: true, suggestions: cached };
  }

  const phoneticPrefix = toSafePhoneticTerm(norm);

  // Run title, vocabulary, and validated popular queries in parallel for minimum latency
  const [titleRows, vocabRows, popRows] = await Promise.all([
    query<TitleSlugRow>(
      `SELECT b.slug, b.title, b.roman_title, COALESCE(c.name, '') AS cat_name
       FROM bhajans b
       LEFT JOIN categories c ON c.id = b.category_id
       WHERE ($1::text[] IS NULL OR cardinality($1::text[]) = 0 OR b.category_id = ANY($1::text[]))
         AND ($4::text IS NULL OR b.book_id = $4)
         AND (
           lower(b.title) LIKE $2 || '%'
           OR lower(b.roman_title) LIKE $2 || '%'
           OR lower(b.title) LIKE '%' || $2 || '%'
           OR lower(b.roman_title) LIKE '%' || $2 || '%'
         )
       ORDER BY
         CASE
           WHEN lower(b.roman_title) LIKE $2 || '%' OR lower(b.title) LIKE $2 || '%' THEN 0
           ELSE 1
         END,
         b.overall_order ASC
       LIMIT $3`,
      [cats, norm, Math.min(5, limit), bookId]
    ),
    query<VocabAcRow>(
      `SELECT term, normalized_term, term_type, language, doc_freq, total_freq,
              similarity(normalized_term, $1)::double precision AS sim,
              (normalized_term LIKE $1 || '%') AS exact_prefix
       FROM search_vocabulary
       WHERE (
         normalized_term LIKE $1 || '%'
         OR (char_length($1) >= 3 AND normalized_term % $1)
         OR ($2 <> '' AND phonetic_term LIKE $2 || '%')
       )
       ORDER BY
         (normalized_term LIKE $1 || '%') DESC,
         CASE term_type
           WHEN 'category' THEN 4
           WHEN 'title' THEN 3
           WHEN 'phrase' THEN 2
           WHEN 'tag' THEN 1
           ELSE 0
         END DESC,
         doc_freq DESC,
         similarity(normalized_term, $1) DESC
       LIMIT $3`,
      [norm, phoneticPrefix, limit * 2]
    ),
    // Only surface popular queries that are >= 3 searches AND backed by actual vocabulary
    query<{ normalized_query: string; hits: number }>(
      `SELECT sa.normalized_query, COUNT(*)::int AS hits
       FROM search_analytics sa
       WHERE sa.had_zero_results = false
         AND sa.result_count > 0
         AND sa.normalized_query LIKE $1 || '%'
         AND EXISTS (
           SELECT 1 FROM search_vocabulary sv WHERE sv.normalized_term = sa.normalized_query
         )
       GROUP BY sa.normalized_query
       HAVING COUNT(*) >= 3
       ORDER BY COUNT(*) DESC
       LIMIT 2`,
      [norm]
    ),
  ]);

  const seen = new Set<string>();
  const suggestions: AutocompleteSuggestion[] = [];

  for (const t of titleRows) {
    const display = /[\u0900-\u097F]/.test(rawQuery) ? t.title : t.roman_title || t.title;
    const key = normalizeLexicalText(display);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    suggestions.push({
      text: display,
      normalized: key,
      type: "title",
      language: /[\u0900-\u097F]/.test(display) ? "hi" : "roman",
      slug: t.slug,
      subtitle: t.cat_name || "Bhajan",
      score: 100,
    });
  }

  for (const p of popRows) {
    if (seen.has(p.normalized_query)) continue;
    seen.add(p.normalized_query);
    suggestions.push({
      text: p.normalized_query,
      normalized: p.normalized_query,
      type: "popular",
      language: /[\u0900-\u097F]/.test(p.normalized_query) ? "hi" : "roman",
      subtitle: "Popular search",
      score: 90 + Math.min(10, p.hits),
    });
  }

  for (const v of vocabRows) {
    if (seen.has(v.normalized_term)) continue;
    seen.add(v.normalized_term);
    const typeScore =
      v.term_type === "category"
        ? 85
        : v.term_type === "phrase"
        ? 78
        : v.term_type === "title"
        ? 75
        : 60;
    const score =
      typeScore +
      (v.exact_prefix ? 15 : 0) +
      Math.min(15, Math.log10(1 + v.doc_freq) * 5) +
      v.sim * 10;

    suggestions.push({
      text: v.term,
      normalized: v.normalized_term,
      type: v.term_type === "tag" ? "word" : v.term_type,
      language: v.language,
      subtitle:
        v.term_type === "category"
          ? "Raag"
          : v.term_type === "phrase"
          ? `Phrase (${v.doc_freq})`
          : `${v.doc_freq} bhajans`,
      score: Math.round(score * 100) / 100,
    });
  }

  const finalList = suggestions
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);

  setCachedValue(cacheKey, finalList, 45_000);
  return { query: rawQuery, normalizedQuery: norm, cached: false, suggestions: finalList };
}
