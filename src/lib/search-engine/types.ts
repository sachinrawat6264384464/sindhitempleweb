export type SearchScript = "all" | "hindi" | "roman" | "both";
export type SearchSort = "relevance" | "title" | "order";
export type DetectedLanguage = "hi" | "roman" | "mixed" | "empty";
export type CorrectionConfidenceTier = "none" | "low" | "medium" | "high";
export type IndexStatus = "pending" | "processing" | "indexed" | "failed" | "outdated";

export interface NormalizedQuery {
  originalQuery: string;
  cleanedQuery: string;
  normalizedQuery: string;
  tokens: string[];
  phoneticTokens: string[];
  phrases: string[];
  detectedLanguage: DetectedLanguage;
  metadata: {
    hadQuotes: boolean;
    collapsedRepeats: boolean;
    tokenCount: number;
    characterCount: number;
  };
}

export interface TokenCorrection {
  original: string;
  corrected: string;
  confidence: number;
  tier: CorrectionConfidenceTier;
  distance: number;
  docFreq: number;
  reason: string;
}

export interface SpellCorrectionResult {
  originalQuery: string;
  correctedQuery: string;
  wasModified: boolean;
  shouldAutoCorrect: boolean;
  overallConfidence: number;
  tier: CorrectionConfidenceTier;
  tokenCorrections: TokenCorrection[];
}

export interface QueryUnderstanding {
  effectiveQuery: string;
  originalQuery: string;
  normalized: NormalizedQuery;
  importantTokens: string[];
  exactPhrases: string[];
  prefixTokens: string[];
  protectedTokens: string[];
  detectedCategoryIds: string[];
  detectedCategoryNames: string[];
  preferredScript?: SearchScript;
  tokenWeights: Record<string, number>;
}

export interface QueryExpansion {
  originalTokens: string[];
  expandedTokens: string[];
  approvedSynonyms: Array<{
    term: string;
    groupKey: string;
    expansions: string[];
  }>;
  phoneticVariants: string[];
  allSearchTokens: string[];
}

export interface RetrievedCandidate {
  bhajanId: string;
  slug: string;
  bookId: string;
  categoryId: string;
  categoryName: string;
  categoryRomanName: string;
  title: string;
  romanTitle: string;
  firstLine: string;
  tekText: string;
  romanTekText: string;
  tags: string[];
  alternateSpellings: string[];
  displayOrder: number;
  overallOrder: number;
  pageNumber: number | null;
  pageLabel: string;
  bhajanNumber: number | null;
  hasHindi: boolean;
  hasRoman: boolean;
  snippet: string;
  snippetScript: "hindi" | "roman";
  docLength: number;
  fullLyricsText: string;
  fullRomanLyricsText: string;
  phoneticText: string;
  signals: {
    exactRank: number | null;
    phraseRank: number | null;
    coverageRank?: number | null;
    ftsRank: number | null;
    prefixRank: number | null;
    trigramRank: number | null;
    synonymRank: number | null;
    phoneticRank: number | null;
    bm25Rank: number | null;
    ftsScore: number;
    trigramScore: number;
    bm25Score: number;
    rrfScore: number;
  };
  matchedIn: string[];
}

export interface SearchApiResponse {
  query: string;
  originalQuery: string;
  normalizedQuery: string;
  effectiveQuery: string;
  detectedLanguage: DetectedLanguage;
  correction: {
    applied: boolean;
    showingResultsFor: string | null;
    searchInsteadFor: string | null;
    didYouMean: string | null;
    confidence: number;
    tier: CorrectionConfidenceTier;
    tokens: TokenCorrection[];
  };
  expansion: {
    appliedSynonyms: Array<{ term: string; expansions: string[] }>;
    detectedCategories: string[];
  };
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  latencyMs: number;
  cached: boolean;
  results: Array<{
    id: string;
    bookId: string;
    slug: string;
    title: string;
    romanTitle: string;
    categoryId: string;
    categoryName: string;
    categoryRomanName: string;
    firstLine: string;
    tags: string[];
    pageNumber: number | null;
    pageLabel: string;
    bhajanNumber: number | null;
    hasHindi: boolean;
    hasRoman: boolean;
    snippet: string;
    matchedTerms: string[];
    score: number;
    debug?: RetrievedCandidate["signals"];
  }>;
  suggestions: {
    relatedQueries: string[];
    alternativeSpellings: string[];
    popularQueries: string[];
    zeroResultAlternatives: string[];
  };
}

export interface AutocompleteSuggestion {
  text: string;
  normalized: string;
  type: "title" | "phrase" | "word" | "category" | "popular";
  language: "hi" | "roman" | "mixed";
  slug?: string;
  subtitle?: string;
  score: number;
}

export interface VocabEntry {
  term: string;
  normalizedTerm: string;
  phoneticTerm: string;
  termType: "word" | "phrase" | "title" | "category" | "tag";
  language: "hi" | "roman" | "mixed";
  docFreq: number;
  totalFreq: number;
  isProtected: boolean;
  sourceBhajanId: string | null;
}

export interface CorpusStats {
  totalDocs: number;
  avgDocLength: number;
  totalTerms: number;
  vocabSize: number;
  lastReindexedAt: string | null;
}
