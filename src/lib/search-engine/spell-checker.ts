import { query } from "@/lib/db";
import { getSearchCacheVersion } from "./cache";
import { damerauLevenshteinDistance, editSimilarity, ngramJaccardSimilarity } from "./fuzzy";
import { DEVOTIONAL_STOP_WORDS, toSafePhoneticTerm } from "./normalizer";
import type {
  CorrectionConfidenceTier,
  NormalizedQuery,
  SpellCorrectionResult,
  TokenCorrection,
} from "./types";

interface KnownTermsCache {
  terms: Set<string>;
  version: number;
  expiresAt: number;
}

declare global {
  // eslint-disable-next-line no-var
  var __knownVocabTermsCache: KnownTermsCache | undefined;
}

async function getKnownVocabularyTermsSet(): Promise<Set<string>> {
  const version = getSearchCacheVersion();
  const now = Date.now();
  const existing = globalThis.__knownVocabTermsCache;
  if (existing && existing.version === version && now < existing.expiresAt) {
    return existing.terms;
  }

  const [vocabRows, synRows] = await Promise.all([
    query<{ normalized_term: string }>(
      `SELECT DISTINCT normalized_term
       FROM search_vocabulary
       WHERE term_type IN ('word', 'category', 'tag')`
    ),
    query<{ term: string }>(
      `SELECT DISTINCT lower(t) AS term
       FROM search_synonyms, UNNEST(ARRAY[normalized_term] || synonyms) AS t
       WHERE enabled = true`
    ),
  ]);

  const set = new Set<string>();
  for (const r of vocabRows) set.add(r.normalized_term);
  for (const r of synRows) set.add(r.term);

  globalThis.__knownVocabTermsCache = {
    terms: set,
    version,
    expiresAt: now + 300_000, // 5 min TTL, invalidated on cache version bump
  };
  return set;
}

export interface SpellCheckerConfig {
  highConfidenceThreshold: number;
  mediumConfidenceThreshold: number;
  maxEditDistanceShort: number;
  maxEditDistanceLong: number;
}

export const DEFAULT_SPELL_CONFIG: SpellCheckerConfig = {
  highConfidenceThreshold: 0.78,
  mediumConfidenceThreshold: 0.52,
  maxEditDistanceShort: 1, // <= 5 chars
  maxEditDistanceLong: 2, // >= 6 chars
};

type VocabCandidateRow = {
  normalized_term: string;
  term: string;
  phonetic_term: string;
  doc_freq: number;
  total_freq: number;
  is_protected: boolean;
  trgm_sim: number;
};

function classifyTier(
  confidence: number,
  cfg: SpellCheckerConfig
): CorrectionConfidenceTier {
  if (confidence >= cfg.highConfidenceThreshold) return "high";
  if (confidence >= cfg.mediumConfidenceThreshold) return "medium";
  if (confidence > 0) return "low";
  return "none";
}

function shouldSkipTokenForSpellCheck(token: string): boolean {
  if (!token || token.length < 3) return true;
  if (/^\d+$/.test(token) || /\d/.test(token)) return true; // IDs or numbers
  if (DEVOTIONAL_STOP_WORDS.has(token)) return true;
  return false;
}

/**
 * Phase 5: Database-Driven Spell Correction Engine.
 * - Checks exact vocabulary existence first.
 * - Uses pg_trgm + phonetic match in Neon search_vocabulary to fetch candidate corrections.
 * - Ranks candidates using Damerau-Levenshtein distance, bigram similarity, frequency & phrase context.
 */
export async function correctSpellingWithVocab(
  normalized: NormalizedQuery,
  cfg: SpellCheckerConfig = DEFAULT_SPELL_CONFIG
): Promise<SpellCorrectionResult> {
  const tokens = normalized.tokens;
  if (tokens.length === 0) {
    return {
      originalQuery: normalized.originalQuery,
      correctedQuery: normalized.normalizedQuery,
      wasModified: false,
      shouldAutoCorrect: false,
      overallConfidence: 0,
      tier: "none",
      tokenCorrections: [],
    };
  }

  // 1. Check which query tokens already exist verbatim in search_vocabulary OR active approved aliases (in-memory cached O(1) lookup)
  const exactSet = await getKnownVocabularyTermsSet();

  const correctedTokens: string[] = [];
  const tokenCorrections: TokenCorrection[] = [];
  let minAppliedConfidence = 1;
  let anyChanged = false;

  for (let idx = 0; idx < tokens.length; idx++) {
    const token = tokens[idx];

    if (exactSet.has(token) || shouldSkipTokenForSpellCheck(token)) {
      correctedTokens.push(token);
      continue;
    }

    const phoneticToken = toSafePhoneticTerm(token);
    const charLen = Array.from(token).length;
    const maxAllowedDist =
      charLen <= 5 ? cfg.maxEditDistanceShort : cfg.maxEditDistanceLong;

    // 2. Fetch candidate corrections from Neon search_vocabulary (bounded to top 30)
    const candidates = await query<VocabCandidateRow>(
      `SELECT normalized_term, term, phonetic_term, doc_freq, total_freq, is_protected,
              similarity(normalized_term, $1)::double precision AS trgm_sim
       FROM search_vocabulary
       WHERE term_type IN ('word', 'category', 'tag')
         AND ABS(char_length(normalized_term) - char_length($1)) <= $2
         AND (
           normalized_term % $1
           OR similarity(normalized_term, $1) >= 0.28
           OR (phonetic_term <> '' AND phonetic_term = $3)
           OR (char_length($1) >= 4 AND left(normalized_term, 2) = left($1, 2))
         )
       ORDER BY similarity(normalized_term, $1) DESC, doc_freq DESC
       LIMIT 30`,
      [token, maxAllowedDist, phoneticToken]
    );

    if (candidates.length === 0) {
      correctedTokens.push(token);
      continue;
    }

    // Optional phrase context: does candidate form a real corpus bigram with neighbor token?
    const prevTok = idx > 0 ? correctedTokens[idx - 1] : null;
    const nextTok = idx + 1 < tokens.length ? tokens[idx + 1] : null;
    let phraseCandidates = new Set<string>();
    if (prevTok || nextTok) {
      const potentialBigrams: string[] = [];
      for (const cand of candidates.slice(0, 12)) {
        if (prevTok) potentialBigrams.push(`${prevTok} ${cand.normalized_term}`);
        if (nextTok) potentialBigrams.push(`${cand.normalized_term} ${nextTok}`);
      }
      if (potentialBigrams.length > 0) {
        const phraseRes = await query<{ normalized_term: string }>(
          `SELECT normalized_term FROM search_vocabulary
           WHERE term_type = 'phrase' AND normalized_term = ANY($1::text[])`,
          [potentialBigrams]
        );
        phraseCandidates = new Set(phraseRes.map((r) => r.normalized_term));
      }
    }

    let best: {
      row: VocabCandidateRow;
      score: number;
      distance: number;
      reason: string;
    } | null = null;

    for (const cand of candidates) {
      const dist = damerauLevenshteinDistance(token, cand.normalized_term);
      if (dist === 0 || dist > maxAllowedDist) continue;

      const editSim = editSimilarity(token, cand.normalized_term);
      const bigramSim = ngramJaccardSimilarity(token, cand.normalized_term, 2);
      const freqBoost = Math.min(1, Math.log10(1 + cand.doc_freq) / 2.6);
      const phoneticScore =
        phoneticToken && cand.phonetic_term
          ? cand.phonetic_term === phoneticToken
            ? 0.14
            : editSimilarity(phoneticToken, cand.phonetic_term) * 0.10
          : 0;
      const protectedBonus = cand.is_protected ? 0.06 : 0;
      const samePrefix =
        Array.from(token)[0] === Array.from(cand.normalized_term)[0] ? 0.05 : 0;
      const frequentEdit1Boost =
        dist === 1 && charLen >= 5 && cand.doc_freq >= 10 ? 0.08 : 0;
      const hasPhraseContext =
        (prevTok && phraseCandidates.has(`${prevTok} ${cand.normalized_term}`)) ||
        (nextTok && phraseCandidates.has(`${cand.normalized_term} ${nextTok}`))
          ? 0.10
          : 0;

      const score = Math.min(
        0.99,
        editSim * 0.54 +
          bigramSim * 0.16 +
          freqBoost * 0.12 +
          phoneticScore +
          protectedBonus +
          samePrefix +
          frequentEdit1Boost +
          hasPhraseContext
      );

      if (!best || score > best.score) {
        const reasons: string[] = [`edit_dist=${dist}`];
        if (phoneticScore > 0.08) reasons.push("phonetic_match");
        if (cand.is_protected) reasons.push("protected_domain_term");
        if (hasPhraseContext > 0) reasons.push("phrase_context");
        reasons.push(`doc_freq=${cand.doc_freq}`);
        best = {
          row: cand,
          score,
          distance: dist,
          reason: reasons.join(", "),
        };
      }
    }

    if (best) {
      const tier = classifyTier(best.score, cfg);
      if (tier === "high" || tier === "medium") {
        tokenCorrections.push({
          original: token,
          corrected: best.row.normalized_term,
          confidence: Math.round(best.score * 1000) / 1000,
          tier,
          distance: best.distance,
          docFreq: best.row.doc_freq,
          reason: best.reason,
        });

        if (tier === "high") {
          correctedTokens.push(best.row.normalized_term);
          anyChanged = true;
          minAppliedConfidence = Math.min(minAppliedConfidence, best.score);
          continue;
        } else {
          // Medium confidence: suggest without forcing replacement unless aggregated below
          correctedTokens.push(token);
          minAppliedConfidence = Math.min(minAppliedConfidence, best.score);
          continue;
        }
      }
    }

    correctedTokens.push(token);
  }

  // Build suggested full query even if some suggestions were medium confidence
  const suggestedFullTokens = tokens.map((tok) => {
    const match = tokenCorrections.find((c) => c.original === tok);
    return match ? match.corrected : tok;
  });
  const suggestedQuery = suggestedFullTokens.join(" ").trim();
  const autoCorrectedQuery = correctedTokens.join(" ").trim();

  const hasAnySuggestion = tokenCorrections.length > 0 && suggestedQuery !== normalized.normalizedQuery;
  const maxTier: CorrectionConfidenceTier = anyChanged
    ? "high"
    : hasAnySuggestion
    ? "medium"
    : "none";

  const overallConfidence =
    tokenCorrections.length > 0
      ? Math.round(
          (tokenCorrections.reduce((acc, c) => acc + c.confidence, 0) / tokenCorrections.length) *
            1000
        ) / 1000
      : 0;

  return {
    originalQuery: normalized.originalQuery,
    correctedQuery: hasAnySuggestion ? suggestedQuery : normalized.normalizedQuery,
    wasModified: anyChanged && autoCorrectedQuery !== normalized.normalizedQuery,
    shouldAutoCorrect: maxTier === "high",
    overallConfidence,
    tier: maxTier,
    tokenCorrections,
  };
}
