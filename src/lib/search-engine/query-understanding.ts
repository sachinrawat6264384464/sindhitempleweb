import { query } from "@/lib/db";
import { DEVOTIONAL_STOP_WORDS, normalizeLexicalText } from "./normalizer";
import type { NormalizedQuery, QueryUnderstanding, SearchScript } from "./types";

interface CachedCategoryMeta {
  id: string;
  slug: string;
  name: string;
  romanName: string;
  normTokens: string[];
}

let categoryMetaCache: { items: CachedCategoryMeta[]; expiresAt: number } | null = null;

export async function getCategoryMetadata(): Promise<CachedCategoryMeta[]> {
  const now = Date.now();
  if (categoryMetaCache && now < categoryMetaCache.expiresAt) {
    return categoryMetaCache.items;
  }

  const rows = await query<{
    id: string;
    slug: string;
    name: string;
    roman_name: string;
  }>(`SELECT id, slug, name, roman_name FROM categories ORDER BY display_order ASC`);

  const items: CachedCategoryMeta[] = rows.map((r) => {
    const tokens = normalizeLexicalText(`${r.name} ${r.roman_name}`)
      .split(" ")
      .filter((t) => t.length >= 3 && t !== "raag" && t !== "राग");
    return {
      id: r.id,
      slug: r.slug,
      name: r.name,
      romanName: r.roman_name,
      normTokens: tokens,
    };
  });

  categoryMetaCache = { items, expiresAt: now + 120_000 };
  return items;
}

/**
 * Phase 8: Query Understanding Engine (strictly lexical & rule-based, never claiming semantic AI).
 */
export async function understandQuery(
  normalized: NormalizedQuery,
  effectiveQuery: string
): Promise<QueryUnderstanding> {
  const effectiveTokens = normalizeLexicalText(effectiveQuery)
    .split(" ")
    .filter(Boolean);

  const importantTokens: string[] = [];
  const tokenWeights: Record<string, number> = {};

  for (const tok of effectiveTokens) {
    const isStop = DEVOTIONAL_STOP_WORDS.has(tok);
    if (!isStop) {
      importantTokens.push(tok);
      tokenWeights[tok] = tok.length >= 5 ? 1.5 : 1.2;
    } else {
      tokenWeights[tok] = 0.35;
    }
  }

  if (importantTokens.length === 0 && effectiveTokens.length > 0) {
    importantTokens.push(...effectiveTokens);
  }

  const categories = await getCategoryMetadata();
  const detectedCategoryIds: string[] = [];
  const detectedCategoryNames: string[] = [];

  for (const cat of categories) {
    const matched = cat.normTokens.some((ct) => importantTokens.includes(ct));
    if (matched) {
      detectedCategoryIds.push(cat.id);
      detectedCategoryNames.push(cat.name);
    }
  }

  // Protected tokens = longer proper-like nouns or detected Raag tokens
  const protectedTokens = importantTokens.filter(
    (t) => t === "teunram" || t === "amarapur" || t === "satguru" || detectedCategoryIds.length > 0
  );

  // Prefix candidate tokens (last token or 3+ char words)
  const prefixTokens = importantTokens.filter((t) => Array.from(t).length >= 3);

  let preferredScript: SearchScript | undefined;
  if (normalized.detectedLanguage === "hi") preferredScript = "hindi";
  else if (normalized.detectedLanguage === "roman") preferredScript = "roman";

  return {
    effectiveQuery,
    originalQuery: normalized.originalQuery,
    normalized,
    importantTokens,
    exactPhrases: normalized.phrases,
    prefixTokens,
    protectedTokens,
    detectedCategoryIds,
    detectedCategoryNames,
    preferredScript,
    tokenWeights,
  };
}
