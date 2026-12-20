/**
 * Stage 7: Fuzzy lexical matching algorithms.
 * Combines Damerau-Levenshtein distance, n-gram Jaccard similarity, and token overlap.
 * Database-side fuzzy matching uses PostgreSQL pg_trgm similarity() & word_similarity().
 */

export function damerauLevenshteinDistance(a: string, b: string): number {
  const s = Array.from(a);
  const t = Array.from(b);
  const n = s.length;
  const m = t.length;

  if (n === 0) return m;
  if (m === 0) return n;
  if (a === b) return 0;

  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = 0; i <= n; i++) dp[i][0] = i;
  for (let j = 0; j <= m; j++) dp[0][j] = j;

  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      let val = Math.min(
        dp[i - 1][j] + 1, // deletion
        dp[i][j - 1] + 1, // insertion
        dp[i - 1][j - 1] + cost // substitution
      );
      if (i > 1 && j > 1 && s[i - 1] === t[j - 2] && s[i - 2] === t[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + 1); // adjacent transposition
      }
      dp[i][j] = val;
    }
  }

  return dp[n][m];
}

export function editSimilarity(a: string, b: string): number {
  const lenA = Array.from(a).length;
  const lenB = Array.from(b).length;
  const maxLen = Math.max(lenA, lenB);
  if (maxLen === 0) return 1;
  const dist = damerauLevenshteinDistance(a, b);
  return Math.max(0, 1 - dist / maxLen);
}

export function getCharNgrams(text: string, n = 2): Set<string> {
  const chars = Array.from(text);
  const grams = new Set<string>();
  if (chars.length === 0) return grams;
  if (chars.length < n) {
    grams.add(text);
    return grams;
  }
  for (let i = 0; i <= chars.length - n; i++) {
    grams.add(chars.slice(i, i + n).join(""));
  }
  return grams;
}

export function ngramJaccardSimilarity(a: string, b: string, n = 2): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const setA = getCharNgrams(a, n);
  const setB = getCharNgrams(b, n);
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const g of setA) {
    if (setB.has(g)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function tokenOverlapRatio(queryTokens: string[], targetTokens: string[]): number {
  if (queryTokens.length === 0 || targetTokens.length === 0) return 0;
  const targetSet = new Set(targetTokens);
  let matched = 0;
  for (const tok of queryTokens) {
    if (targetSet.has(tok)) matched += 1;
  }
  return matched / queryTokens.length;
}
