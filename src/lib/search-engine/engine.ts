import { recordSearchEvent } from "./analytics";
import { getCachedValue, setCachedValue } from "./cache";
import { normalizeLexicalText, normalizeSearchQuery } from "./normalizer";
import { expandQueryTerms } from "./query-expander";
import { understandQuery } from "./query-understanding";
import { retrieveAndRankBhajans } from "./retriever";
import { correctSpellingWithVocab } from "./spell-checker";
import { buildSearchSuggestions } from "./suggestions";
import type { SearchApiResponse, SearchScript, SearchSort } from "./types";

export interface ExecuteSearchParams {
  query: string;
  categories?: string[];
  script?: SearchScript;
  tags?: string[];
  bookId?: string;
  sortBy?: SearchSort;
  page?: number;
  limit?: number;
  noCorrect?: boolean;
  includeDebug?: boolean;
  source?: "web" | "api";
  skipAnalytics?: boolean;
}

/**
 * Orchestrates the complete search pipeline:
 * Normalization -> Spell Correction -> Query Understanding -> Query Expansion
 * -> Multi-Stage Neon Retrieval -> BM25 + RRF -> Suggestions -> Analytics -> Cache.
 */
export async function executeIntelligentSearch(
  params: ExecuteSearchParams
): Promise<SearchApiResponse> {
  const startedAt = Date.now();
  const page = Math.max(1, params.page ?? 1);
  const limit = Math.min(50, Math.max(1, params.limit ?? 20));
  const script: SearchScript = params.script ?? "all";
  const sortBy: SearchSort = params.sortBy ?? "relevance";
  const categories = (params.categories ?? []).filter(Boolean).sort();
  const tags = (params.tags ?? []).filter(Boolean).sort();
  const bookId = params.bookId?.trim() || "";
  const noCorrect = Boolean(params.noCorrect);
  const includeDebug = Boolean(params.includeDebug);

  // Stage 4: Normalization
  const normalized = normalizeSearchQuery(params.query);

  const cacheKey = `search:v1:${normalized.normalizedQuery}:p${page}:l${limit}:s${script}:o${sortBy}:c${categories.join(",")}:t${tags.join(",")}:b${bookId}:nc${noCorrect ? 1 : 0}:dbg${includeDebug ? 1 : 0}`;

  const cached = getCachedValue<SearchApiResponse>(cacheKey);
  if (cached) {
    const cacheLatency = Math.max(1, Date.now() - startedAt);
    if (!params.skipAnalytics && normalized.normalizedQuery) {
      void recordSearchEvent({
        originalQuery: normalized.originalQuery,
        normalizedQuery: normalized.normalizedQuery,
        correctedQuery: cached.correction.showingResultsFor,
        correctionConfidence: cached.correction.confidence || null,
        correctionAccepted: noCorrect ? false : cached.correction.applied ? true : null,
        resultCount: cached.total,
        latencyMs: cacheLatency,
        source: params.source ?? "web",
      });
    }
    return { ...cached, cached: true, latencyMs: cacheLatency };
  }

  // Stage 5: DB-driven spell correction (skip automatic substitution if user clicked "Search instead for")
  let correction = normalized.normalizedQuery
    ? await correctSpellingWithVocab(normalized)
    : {
        originalQuery: normalized.originalQuery,
        correctedQuery: "",
        wasModified: false,
        shouldAutoCorrect: false,
        overallConfidence: 0,
        tier: "none" as const,
        tokenCorrections: [],
      };

  const applyCorrection = !noCorrect && correction.shouldAutoCorrect && correction.wasModified;
  let effectiveQuery = applyCorrection
    ? correction.correctedQuery
    : normalized.normalizedQuery;

  // Stage 8 & 9: Query Understanding + Query Expansion
  let understanding = await understandQuery(normalized, effectiveQuery);
  let expansion = await expandQueryTerms(understanding);

  // Stage 10-12: Multi-stage Retrieval + BM25 + RRF
  let retrieved = await retrieveAndRankBhajans(understanding, expansion, {
    categories,
    script,
    tags,
    bookId: bookId || undefined,
    sortBy,
    page,
    limit,
  });

  // Zero-result recovery auto-fallback when medium-confidence spelling suggestion exists and user didn't pass noCorrect
  let autoRecoveredFromMedium = false;
  if (
    !noCorrect &&
    retrieved.total === 0 &&
    !applyCorrection &&
    correction.tier === "medium" &&
    correction.correctedQuery &&
    correction.correctedQuery !== normalized.normalizedQuery
  ) {
    const recoveryUnderstanding = await understandQuery(normalized, correction.correctedQuery);
    const recoveryExpansion = await expandQueryTerms(recoveryUnderstanding);
    const recoveryRetrieved = await retrieveAndRankBhajans(
      recoveryUnderstanding,
      recoveryExpansion,
      {
        categories,
        script,
        tags,
        bookId: bookId || undefined,
        sortBy,
        page,
        limit,
      }
    );
    if (recoveryRetrieved.total > 0) {
      effectiveQuery = correction.correctedQuery;
      understanding = recoveryUnderstanding;
      expansion = recoveryExpansion;
      retrieved = recoveryRetrieved;
      autoRecoveredFromMedium = true;
    }
  }

  // Stage 13: Grounded Google-style suggestions & zero-result recovery
  const suggestions = await buildSearchSuggestions(
    normalized.normalizedQuery,
    correction,
    retrieved.total
  );

  const queryTermsForHighlight = Array.from(
    new Set([
      ...normalizeLexicalText(effectiveQuery).split(" ").filter((t) => t.length >= 2),
      ...expansion.expandedTokens.slice(0, 4),
    ])
  );

  const appliedCorrection = applyCorrection || autoRecoveredFromMedium;
  const didYouMean =
    !appliedCorrection &&
    !noCorrect &&
    correction.correctedQuery &&
    correction.correctedQuery !== normalized.normalizedQuery
      ? correction.correctedQuery
      : null;

  const latencyMs = Date.now() - startedAt;

  const response: SearchApiResponse = {
    query: params.query,
    originalQuery: normalized.originalQuery,
    normalizedQuery: normalized.normalizedQuery,
    effectiveQuery,
    detectedLanguage: normalized.detectedLanguage,
    correction: {
      applied: appliedCorrection,
      showingResultsFor: appliedCorrection ? effectiveQuery : null,
      searchInsteadFor: appliedCorrection ? normalized.originalQuery.trim() : null,
      didYouMean,
      confidence: correction.overallConfidence,
      tier: correction.tier,
      tokens: correction.tokenCorrections,
    },
    expansion: {
      appliedSynonyms: expansion.approvedSynonyms.map((s) => ({
        term: s.term,
        expansions: s.expansions,
      })),
      detectedCategories: understanding.detectedCategoryNames,
    },
    total: retrieved.total,
    page: retrieved.page,
    limit: retrieved.limit,
    totalPages: retrieved.totalPages,
    latencyMs,
    cached: false,
    results: retrieved.candidates.map((c) => ({
      id: c.bhajanId,
      slug: c.slug,
      bookId: c.bookId,
      title: c.title,
      romanTitle: c.romanTitle,
      categoryId: c.categoryId,
      categoryName: c.categoryName,
      categoryRomanName: c.categoryRomanName,
      firstLine: c.firstLine,
      pageNumber: c.pageNumber,
      pageLabel: c.pageLabel,
      bhajanNumber: c.bhajanNumber,
      tags: c.tags,
      hasHindi: c.hasHindi,
      hasRoman: c.hasRoman,
      snippet: c.snippet,
      matchedTerms: queryTermsForHighlight,
      score: Math.round(c.signals.rrfScore * 100000) / 100000,
      ...(includeDebug ? { debug: c.signals } : {}),
    })),
    suggestions,
  };

  setCachedValue(cacheKey, response, 60_000);

  if (!params.skipAnalytics && normalized.normalizedQuery) {
    void recordSearchEvent({
      originalQuery: normalized.originalQuery,
      normalizedQuery: normalized.normalizedQuery,
      correctedQuery: response.correction.showingResultsFor || response.correction.didYouMean,
      correctionConfidence: correction.overallConfidence || null,
      correctionAccepted: noCorrect ? false : appliedCorrection ? true : null,
      resultCount: response.total,
      latencyMs,
      source: params.source ?? "web",
    });
  }

  return response;
}
