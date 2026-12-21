import { query } from "@/lib/db";
import { normalizeLexicalText, toSafePhoneticTerm } from "./normalizer";
import type { SpellCorrectionResult } from "./types";

export interface SearchSuggestionsBundle {
  relatedQueries: string[];
  alternativeSpellings: string[];
  popularQueries: string[];
  zeroResultAlternatives: string[];
}

/**
 * Phase 13: Suggestion & Zero-Result Recovery Engine.
 * Strictly grounded in Neon search_vocabulary, bhajans titles/tags, search_synonyms, and validated analytics.
 */
export async function buildSearchSuggestions(
  normalizedQuery: string,
  correction: SpellCorrectionResult | null,
  resultCount: number
): Promise<SearchSuggestionsBundle> {
  const alternativeSpellings: string[] = [];
  if (correction && correction.tokenCorrections.length > 0) {
    if (correction.correctedQuery && correction.correctedQuery !== normalizedQuery) {
      alternativeSpellings.push(correction.correctedQuery);
    }
    for (const tc of correction.tokenCorrections.slice(0, 3)) {
      if (tc.corrected !== tc.original && !alternativeSpellings.includes(tc.corrected)) {
        alternativeSpellings.push(tc.corrected);
      }
    }
  }

  const tokens = normalizedQuery.split(" ").filter((t) => t.length >= 2);
  const firstToken = tokens[0] || "";
  const phonetic = firstToken ? toSafePhoneticTerm(firstToken) : "";

  const [relatedPhrases, popAnalytics, topVocab] = await Promise.all([
    firstToken
      ? query<{ term: string; doc_freq: number }>(
          `SELECT term, doc_freq
           FROM search_vocabulary
           WHERE term_type IN ('phrase', 'category', 'tag')
             AND (
               normalized_term LIKE '%' || $1 || '%'
               OR ($2 <> '' AND phonetic_term LIKE '%' || $2 || '%')
             )
             AND normalized_term <> $3
           ORDER BY doc_freq DESC
           LIMIT 6`,
          [firstToken, phonetic, normalizedQuery]
        )
      : Promise.resolve([]),

    query<{ normalized_query: string; cnt: number }>(
      `SELECT sa.normalized_query, COUNT(*)::int AS cnt
       FROM search_analytics sa
       WHERE sa.had_zero_results = false
         AND sa.result_count > 0
         AND EXISTS (
           SELECT 1 FROM search_vocabulary sv WHERE sv.normalized_term = sa.normalized_query
         )
       GROUP BY sa.normalized_query
       HAVING COUNT(*) >= 3
       ORDER BY COUNT(*) DESC
       LIMIT 5`
    ),

    query<{ term: string }>(
      `SELECT term FROM search_vocabulary
       WHERE term_type IN ('word', 'category') AND char_length(normalized_term) >= 4
       ORDER BY doc_freq DESC
       LIMIT 6`
    ),
  ]);

  const relatedQueries = Array.from(
    new Set(relatedPhrases.map((r) => r.term.trim()).filter((t) => normalizeLexicalText(t) !== normalizedQuery))
  ).slice(0, 5);

  const popularQueries =
    popAnalytics.length > 0
      ? popAnalytics.map((p) => p.normalized_query)
      : topVocab.map((v) => v.term).slice(0, 5);

  let zeroResultAlternatives: string[] = [];
  if (resultCount === 0 && normalizedQuery) {
    // Broaden via trigram vocabulary lookup so zero-result searches get real DB alternatives
    const trgmRes = await query<{ term: string }>(
      `SELECT term
       FROM search_vocabulary
       WHERE term_type IN ('word', 'phrase', 'category', 'title')
         AND (
           normalized_term % $1
           OR similarity(normalized_term, $1) >= 0.22
           OR ($2 <> '' AND phonetic_term = $2)
         )
       ORDER BY similarity(normalized_term, $1) DESC, doc_freq DESC
       LIMIT 5`,
      [normalizedQuery, phonetic]
    );
    zeroResultAlternatives = Array.from(
      new Set([
        ...alternativeSpellings,
        ...trgmRes.map((r) => r.term),
        ...relatedQueries.slice(0, 2),
      ])
    ).slice(0, 5);
  }

  return {
    relatedQueries,
    alternativeSpellings: alternativeSpellings.slice(0, 4),
    popularQueries: popularQueries.slice(0, 5),
    zeroResultAlternatives,
  };
}
