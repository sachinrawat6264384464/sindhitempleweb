import { devanagariToPhonetic, normalizePhonetic } from "@/lib/search";
import type { DetectedLanguage, NormalizedQuery } from "./types";

const DEVANAGARI_CHAR_RE = /[\u0900-\u097F]/;
const LATIN_CHAR_RE = /[A-Za-z]/;
const INVISIBLE_DEV_MARKS_RE = /[\u200C\u200D\u0951\u0952\uFEFF]/g;
const DANDA_PUNCT_RE = /[।॥'"`~!@#$%^&*()_+=\[\]{};:\\|<>/?,.—–-]+/g;

// Valid doubled Latin vowels & consonants common in Hinglish/Sanskrit/Hindi names
// Conservative: only collapse 3+ identical consecutive characters (e.g., "satguruuuu" -> "satguru", "preeeeem" -> "preem")
const THREE_PLUS_REPEAT_RE = /([a-z\u0900-\u097F])\1{2,}/gi;

export const DEVOTIONAL_STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "from",
  "this",
  "that",
  "into",
  "your",
  "bhajan",
  "bhajans",
  "raag",
  "raga",
  "shri",
  "sri",
  "ka",
  "ki",
  "ke",
  "ko",
  "me",
  "mein",
  "se",
  "par",
  "hai",
  "hain",
  "ho",
  "का",
  "की",
  "के",
  "को",
  "में",
  "से",
  "पर",
  "है",
  "हैं",
  "हो",
  "और",
  "श्री",
  "राग",
  "भजन",
]);

export function detectScriptLanguage(text: string): DetectedLanguage {
  if (!text || !text.trim()) return "empty";
  const hasDev = DEVANAGARI_CHAR_RE.test(text);
  const hasLat = LATIN_CHAR_RE.test(text);
  if (hasDev && hasLat) return "mixed";
  if (hasDev) return "hi";
  if (hasLat) return "roman";
  return "empty";
}

export function cleanTextPreservingScript(input: string): string {
  return String(input || "")
    .normalize("NFC")
    .replace(INVISIBLE_DEV_MARKS_RE, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Normalizes a text string for lexical indexing & token matching while respecting Devanagari + Hinglish.
 * Never blindly translates Hindi words into English.
 */
export function normalizeLexicalText(input: string): string {
  return cleanTextPreservingScript(input)
    .toLowerCase()
    .replace(THREE_PLUS_REPEAT_RE, "$1$1")
    .replace(DANDA_PUNCT_RE, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function tokenizeNormalized(text: string): string[] {
  const norm = normalizeLexicalText(text);
  if (!norm) return [];
  const raw = norm.split(" ").filter(Boolean);
  const seen = new Set<string>();
  const tokens: string[] = [];
  for (const tok of raw) {
    if (tok.length < 1) continue;
    // Strip leading/trailing pure digits-only noise unless short meaningful verse marker
    if (!seen.has(tok)) {
      seen.add(tok);
      tokens.push(tok);
    }
  }
  return tokens;
}

/**
 * Returns ALL token occurrences (including duplicates) for term frequency & BM25 doc_length calculation.
 */
export function tokenizeAllOccurrences(text: string): string[] {
  const norm = normalizeLexicalText(text);
  if (!norm) return [];
  return norm.split(" ").filter((t) => t.length > 0 && !/^\d+$/.test(t));
}

export function extractBigrams(tokens: string[]): string[] {
  const bigrams: string[] = [];
  for (let i = 0; i < tokens.length - 1; i++) {
    const a = tokens[i];
    const b = tokens[i + 1];
    if (a.length >= 2 && b.length >= 2) {
      bigrams.push(`${a} ${b}`);
    }
  }
  return bigrams;
}

export function toSafePhoneticTerm(term: string): string {
  const cleaned = cleanTextPreservingScript(term);
  if (!cleaned) return "";
  const conv = DEVANAGARI_CHAR_RE.test(cleaned)
    ? devanagariToPhonetic(cleaned)
    : cleaned;
  return normalizePhonetic(conv).replace(/\s+/g, " ").trim();
}

/**
 * Phase 4: Full Query Normalization Pipeline.
 * Preserves originalQuery intact while producing normalized query, tokens, quoted phrases, and phonetic tokens.
 */
export function normalizeSearchQuery(rawQuery: string): NormalizedQuery {
  const originalQuery = String(rawQuery ?? "");
  const cleanedQuery = cleanTextPreservingScript(originalQuery).slice(0, 200);

  const phrases: string[] = [];
  const quoteRegex = /"([^"]+)"/g;
  let match: RegExpExecArray | null;
  while ((match = quoteRegex.exec(cleanedQuery)) !== null) {
    const phraseNorm = normalizeLexicalText(match[1]);
    if (phraseNorm && phraseNorm.includes(" ")) {
      phrases.push(phraseNorm);
    }
  }

  const withoutQuotes = cleanedQuery.replace(/"/g, " ");
  const collapsedBefore = cleanTextPreservingScript(withoutQuotes).toLowerCase();
  const normalizedQuery = normalizeLexicalText(withoutQuotes);
  const collapsedRepeats = collapsedBefore !== normalizedQuery && THREE_PLUS_REPEAT_RE.test(collapsedBefore);

  const tokens = tokenizeNormalized(normalizedQuery).slice(0, 12);
  const phoneticSet = new Set<string>();
  for (const tok of tokens) {
    const p = toSafePhoneticTerm(tok);
    if (p && p.length >= 2) {
      phoneticSet.add(p);
    }
  }

  return {
    originalQuery,
    cleanedQuery,
    normalizedQuery,
    tokens,
    phoneticTokens: Array.from(phoneticSet),
    phrases,
    detectedLanguage: detectScriptLanguage(cleanedQuery),
    metadata: {
      hadQuotes: phrases.length > 0,
      collapsedRepeats,
      tokenCount: tokens.length,
      characterCount: cleanedQuery.length,
    },
  };
}
