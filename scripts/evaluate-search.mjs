import { register } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

register(pathToFileURL(path.join(process.cwd(), "scripts", "ts-loader.mjs")).href);

const { runSearchEvaluation } = await import("../src/lib/search-engine/evaluator.ts");
const { getPool } = await import("../src/lib/db.ts");

const EVAL_DATASET = [
  { category: "exact", query: "satguru", expectedKeywordsInTop10: ["satguru", "sadguru", "सद्गुरु", "सतगुरु"] },
  { category: "exact", query: "teunram", expectedKeywordsInTop10: ["teunram", "teoonram", "तेऊँराम", "टेऊँराम"] },
  { category: "misspelled", query: "staguru", expectedKeywordsInTop10: ["satguru", "सद्गुरु"], expectSpellCorrectionTo: "satguru" },
  { category: "missing_char", query: "bharav", expectedKeywordsInTop10: ["bhairav", "भैरव"], expectSpellCorrectionTo: "bhairav" },
  { category: "extra_char", query: "satguruuuu", expectedKeywordsInTop10: ["satguru", "सद्गुरु"] },
  { category: "swapped_char", query: "amarapru", expectedKeywordsInTop10: ["amarapur", "अमरापुर"], expectSpellCorrectionTo: "amarapur" },
  { category: "partial", query: "prem", expectedKeywordsInTop10: ["prem", "प्रेम"] },
  { category: "phrase", query: '"ram naam"', expectedKeywordsInTop10: ["ram", "राम", "नाम"] },
  { category: "technical_raag", query: "raag bhairav", expectedKeywordsInTop10: ["भैरव", "bhairav"] },
  { category: "proper_noun", query: "kabeer", expectedKeywordsInTop10: ["kabeer", "kabir", "कबीर"] },
  { category: "hindi_devanagari", query: "सद्गुरु तेऊँराम", expectedKeywordsInTop10: ["तेऊँराम", "सद्गुरु"] },
  { category: "hindi_devanagari", query: "कृपा", expectedKeywordsInTop10: ["कृपा", "kripa"] },
  { category: "hinglish", query: "chhod", expectedKeywordsInTop10: ["chhod", "chod", "छोड़"] },
  { category: "hinglish", query: "gyaan", expectedKeywordsInTop10: ["gyaan", "gyan", "ज्ञान"] },
  { category: "zero_result", query: "quantumblockchain999xyz", expectedKeywordsInTop10: [], expectZeroResults: true },
];

const report = await runSearchEvaluation(EVAL_DATASET);
console.log("SEARCH EVALUATION REPORT:");
console.log(JSON.stringify(report, null, 2));

const pool = getPool();
try {
  const explainFts = await pool.query(
    `EXPLAIN ANALYZE
     SELECT id, title FROM bhajans
     WHERE search_vector @@ to_tsquery('simple', 'satguru')
     LIMIT 20`
  );
  const explainVocabPrefix = await pool.query(
    `EXPLAIN ANALYZE
     SELECT term FROM search_vocabulary
     WHERE normalized_term LIKE 'satg%'
     ORDER BY doc_freq DESC LIMIT 8`
  );
  const explainTrgm = await pool.query(
    `EXPLAIN ANALYZE
     SELECT normalized_term, similarity(normalized_term, 'staguru') AS sim
     FROM search_vocabulary
     WHERE term_type = 'word' AND normalized_term % 'staguru'
     ORDER BY sim DESC LIMIT 10`
  );

  console.log("\nEXPLAIN ANALYZE (FTS GIN):");
  console.log(explainFts.rows.map((r) => r["QUERY PLAN"]).join("\n"));

  console.log("\nEXPLAIN ANALYZE (Vocab Prefix):");
  console.log(explainVocabPrefix.rows.map((r) => r["QUERY PLAN"]).join("\n"));

  console.log("\nEXPLAIN ANALYZE (Vocab pg_trgm GIN):");
  console.log(explainTrgm.rows.map((r) => r["QUERY PLAN"]).join("\n"));
} finally {
  await pool.end();
}
