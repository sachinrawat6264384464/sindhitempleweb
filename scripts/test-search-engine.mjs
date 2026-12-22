import { register } from "node:module";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

register(pathToFileURL(path.join(process.cwd(), "scripts", "ts-loader.mjs")).href);

const { normalizeSearchQuery } = await import("../src/lib/search-engine/normalizer.ts");
const { damerauLevenshteinDistance, ngramJaccardSimilarity, tokenOverlapRatio } = await import(
  "../src/lib/search-engine/fuzzy.ts"
);
const { computeBm25Scores, computeIdf } = await import("../src/lib/search-engine/bm25.ts");
const { computeRrfScore, buildRankMap } = await import("../src/lib/search-engine/rrf.ts");
const { correctSpellingWithVocab } = await import("../src/lib/search-engine/spell-checker.ts");
const { getAutocompleteSuggestions } = await import("../src/lib/search-engine/autocomplete.ts");
const { executeIntelligentSearch } = await import("../src/lib/search-engine/engine.ts");
const { getPool } = await import("../src/lib/db.ts");

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL: ${name}`);
    console.error(err instanceof Error ? err.stack || err.message : err);
  }
}

// --- Unit Tests (Pure Algorithms) ---
await test("Normalization: preserves original query, detects Devanagari/Roman, extracts phrases", () => {
  const n1 = normalizeSearchQuery('  "Satguru   Dev"   krpaaaa  ');
  assert.equal(n1.originalQuery, '  "Satguru   Dev"   krpaaaa  ');
  assert.equal(n1.detectedLanguage, "roman");
  assert.deepEqual(n1.phrases, ["satguru dev"]);
  assert.ok(n1.tokens.includes("krpaa"));

  const n2 = normalizeSearchQuery("सद्गुरु तेऊँराम");
  assert.equal(n2.detectedLanguage, "hi");
  assert.equal(n2.normalizedQuery, "सद्गुरु तेऊँराम");
});

await test("Fuzzy: Damerau-Levenshtein detects transposition as distance 1", () => {
  assert.equal(damerauLevenshteinDistance("satguru", "satgruu"), 1); // adjacent transposition r<->u
  assert.equal(damerauLevenshteinDistance("satguru", "staguru"), 1); // adjacent transposition a<->t
  assert.equal(damerauLevenshteinDistance("bhairav", "bharav"), 1); // missing i
  assert.ok(ngramJaccardSimilarity("satguru", "satguru", 2) === 1);
  assert.ok(tokenOverlapRatio(["satguru", "prem"], ["satguru", "dayal", "prem"]) === 1);
});

await test("BM25: higher term frequency & shorter doc length yield higher score", () => {
  const corpus = { totalDocs: 919, avgDocLength: 170, totalTerms: 156230, vocabSize: 28000, lastReindexedAt: null };
  const dfMap = new Map([["satguru", 50]]);
  const scores = computeBm25Scores(
    ["satguru"],
    [
      { bhajanId: "d1", titleText: "satguru", bodyText: "satguru prem", docLength: 60 },
      { bhajanId: "d2", titleText: "other", bodyText: "satguru only once inside long text", docLength: 400 },
    ],
    corpus,
    dfMap
  );
  assert.ok((scores.get("d1") ?? 0) > (scores.get("d2") ?? 0));
  assert.ok(computeIdf(919, 5) > computeIdf(919, 500));
});

await test("RRF: computes weighted reciprocal rank fusion & deduplicates", () => {
  const r1 = buildRankMap([
    { id: "a", score: 10 },
    { id: "b", score: 5 },
  ]);
  const r2 = buildRankMap([
    { id: "b", score: 9 },
    { id: "a", score: 1 },
  ]);
  const scoreA = computeRrfScore({ exact: r1.get("a") ?? null, bm25: r2.get("a") ?? null });
  const scoreB = computeRrfScore({ exact: r1.get("b") ?? null, bm25: r2.get("b") ?? null });
  assert.ok(scoreA > scoreB);
});

// --- Live Neon DB Integration Tests ---
await test("Spell Correction: corrects misspelled Hinglish word using DB vocabulary & leaves valid words intact", async () => {
  const normTypo = normalizeSearchQuery("staguru");
  const corrTypo = await correctSpellingWithVocab(normTypo);
  assert.equal(corrTypo.correctedQuery, "satguru");
  assert.ok(corrTypo.overallConfidence >= 0.78);

  const normValid = normalizeSearchQuery("teunram");
  const corrValid = await correctSpellingWithVocab(normValid);
  assert.equal(corrValid.wasModified, false);
  assert.equal(corrValid.correctedQuery, "teunram");
});

await test("Multi-Stage Search: exact Hindi, Hinglish, phonetic & typo recovery return real DB results", async () => {
  const hi = await executeIntelligentSearch({ query: "सद्गुरु", limit: 5, skipAnalytics: true });
  assert.ok(hi.total > 10, `Expected >10 results for सद्गुरु, got ${hi.total}`);

  const hinglish = await executeIntelligentSearch({ query: "satguru", limit: 5, skipAnalytics: true });
  assert.ok(hinglish.total > 10, `Expected >10 results for satguru, got ${hinglish.total}`);

  const typo = await executeIntelligentSearch({ query: "staguru", limit: 5, skipAnalytics: true });
  assert.equal(typo.correction.applied, true);
  assert.equal(typo.correction.showingResultsFor, "satguru");
  assert.equal(typo.correction.searchInsteadFor, "staguru");
  assert.ok(typo.total > 10);

  const noCorr = await executeIntelligentSearch({
    query: "staguru",
    limit: 5,
    noCorrect: true,
    skipAnalytics: true,
  });
  assert.equal(noCorr.correction.applied, false);
});

await test("Autocomplete: returns grounded DB titles, categories, and phrases", async () => {
  const ac = await getAutocompleteSuggestions("satg", { limit: 6 });
  assert.ok(ac.suggestions.length >= 1);
  assert.ok(ac.suggestions.some((s) => s.normalized.includes("satg")));
});

await test("Multi-book Sindhi + Hindi Search: Sindhi Devanagari, Sindhi Hinglish, page numbers & book filter work", async () => {
  const sindhiDev = await executeIntelligentSearch({ query: "खुह्यल", limit: 5, skipAnalytics: true });
  assert.ok(sindhiDev.total >= 1, `Expected >=1 result for खुह्यल, got ${sindhiDev.total}`);
  assert.equal(sindhiDev.results[0].bookId, "shri-amarapur-vaani-sindhi");
  assert.equal(sindhiDev.results[0].pageNumber, 1);
  assert.equal(sindhiDev.results[0].bhajanNumber, 1);

  const sindhiHinglish = await executeIntelligentSearch({ query: "maalkanso", limit: 5, skipAnalytics: true });
  assert.ok(sindhiHinglish.total >= 1, `Expected >=1 result for maalkanso, got ${sindhiHinglish.total}`);

  const khuhyalHinglish = await executeIntelligentSearch({ query: "khuhyal", limit: 5, skipAnalytics: true });
  assert.ok(khuhyalHinglish.total >= 1, `Expected >=1 result for khuhyal, got ${khuhyalHinglish.total}`);
  assert.equal(khuhyalHinglish.results[0].pageNumber, 1);

  const pdfHinglishLine = await executeIntelligentSearch({ query: "Shatar Tu Bhavtar", limit: 5, skipAnalytics: true });
  assert.ok(pdfHinglishLine.total >= 1, `Expected >=1 result for Shatar Tu Bhavtar`);
  assert.equal(pdfHinglishLine.results[0].slug, "sindhi-om-dayal-guru-gopal-pratipal-tu-dhani");
  assert.equal(pdfHinglishLine.results[0].pageNumber, 1);

  const pdfHinglishWord = await executeIntelligentSearch({ query: "Shatar", limit: 5, skipAnalytics: true });
  assert.ok(pdfHinglishWord.total >= 1, `Expected >=1 result for Shatar`);
  assert.equal(pdfHinglishWord.results[0].slug, "sindhi-om-dayal-guru-gopal-pratipal-tu-dhani");

  const scopedSindhi = await executeIntelligentSearch({
    query: "dhani",
    bookId: "shri-amarapur-vaani-sindhi",
    limit: 5,
    skipAnalytics: true,
  });
  assert.ok(scopedSindhi.total >= 1);
  assert.ok(scopedSindhi.results.every((r) => r.bookId === "shri-amarapur-vaani-sindhi"));
});

await test("Security: handles SQL injection & tsquery special syntax safely without error", async () => {
  const evil = await executeIntelligentSearch({
    query: "'; DROP TABLE bhajans; -- () & | ! :*",
    limit: 5,
    skipAnalytics: true,
  });
  assert.equal(typeof evil.total, "number");
});

await test("Database Integrity: 2 books, 52 categories, 1597 authentic compositions verified in Neon", async () => {
  const pool = getPool();
  const res = await pool.query(
    `SELECT (SELECT count(*)::int FROM books) AS books, (SELECT count(*)::int FROM categories) AS categories, (SELECT count(*)::int FROM bhajans) AS bhajans`
  );
  assert.deepEqual(res.rows[0], { books: 2, categories: 52, bhajans: 1597 });
  await pool.end();
});

console.log(`\nSUMMARY: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
