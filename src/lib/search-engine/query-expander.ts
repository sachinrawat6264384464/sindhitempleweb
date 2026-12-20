import { query } from "@/lib/db";
import { normalizeLexicalText, toSafePhoneticTerm } from "./normalizer";
import type { QueryExpansion, QueryUnderstanding } from "./types";

type SynonymRow = {
  group_key: string;
  normalized_term: string;
  synonyms: string[];
};

const MAX_EXPANSIONS_PER_TERM = 4;
const MAX_TOTAL_SEARCH_TOKENS = 18;

/**
 * Phase 9: Query Expansion Engine.
 * Expands tokens using admin-approved active synonyms in Neon `search_synonyms`
 * and bounded phonetic keys, without hurting search precision.
 */
export async function expandQueryTerms(
  understanding: QueryUnderstanding
): Promise<QueryExpansion> {
  const baseTokens = Array.from(new Set(understanding.importantTokens));
  if (baseTokens.length === 0) {
    return {
      originalTokens: [],
      expandedTokens: [],
      approvedSynonyms: [],
      phoneticVariants: [],
      allSearchTokens: [],
    };
  }

  const rows = await query<SynonymRow>(
    `SELECT group_key, normalized_term, synonyms
     FROM search_synonyms
     WHERE enabled = true
       AND (
         normalized_term = ANY($1::text[])
         OR synonyms && $1::text[]
       )
     LIMIT 30`,
    [baseTokens]
  );

  const approvedSynonyms: QueryExpansion["approvedSynonyms"] = [];
  const expandedSet = new Set<string>();

  for (const token of baseTokens) {
    let addedForToken = 0;
    for (const row of rows) {
      const rowNormSyns = (row.synonyms || []).map((s) => normalizeLexicalText(s)).filter(Boolean);
      const matchesRow = row.normalized_term === token || rowNormSyns.includes(token);
      if (!matchesRow) continue;

      const expansions: string[] = [];
      const candidates = [row.normalized_term, ...rowNormSyns];
      for (const cand of candidates) {
        if (cand === token || !cand || expandedSet.has(cand)) continue;
        if (addedForToken >= MAX_EXPANSIONS_PER_TERM) break;
        expandedSet.add(cand);
        expansions.push(cand);
        addedForToken += 1;
      }

      if (expansions.length > 0) {
        approvedSynonyms.push({
          term: token,
          groupKey: row.group_key,
          expansions,
        });
      }
    }
  }

  const phoneticSet = new Set<string>();
  for (const tok of baseTokens) {
    const ph = toSafePhoneticTerm(tok);
    if (ph && ph.length >= 2 && ph !== tok) {
      phoneticSet.add(ph);
    }
  }

  const allSearchTokens = Array.from(
    new Set([...baseTokens, ...Array.from(expandedSet)])
  ).slice(0, MAX_TOTAL_SEARCH_TOKENS);

  return {
    originalTokens: baseTokens,
    expandedTokens: Array.from(expandedSet),
    approvedSynonyms,
    phoneticVariants: Array.from(phoneticSet),
    allSearchTokens,
  };
}
