import { register } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

register(pathToFileURL(path.join(process.cwd(), "scripts", "ts-loader.mjs")).href);

const modeArg = process.argv.find((a) => a.startsWith("--mode="));
const mode = modeArg ? modeArg.split("=")[1] : "incremental";

const { getDirectDatabaseUrl } = await import("../src/lib/db.ts");
const { runSearchIndexing } = await import("../src/lib/search-engine/indexer.ts");
const { default: pg } = await import("pg");

const pool = new pg.Pool({
  connectionString: getDirectDatabaseUrl(),
  ssl: { rejectUnauthorized: true },
});

try {
  console.log(`Starting Neon search indexing (mode=${mode})...`);
  const summary = await runSearchIndexing(pool, {
    mode: mode === "full" || mode === "outdated" ? mode : "incremental",
    rebuildVocab: true,
  });
  console.log("Indexing summary:", JSON.stringify(summary, null, 2));

  const statusRes = await pool.query(
    `SELECT status, COUNT(*)::int AS count FROM search_documents GROUP BY status ORDER BY status`
  );
  const vocabTypeRes = await pool.query(
    `SELECT term_type, COUNT(*)::int AS count, SUM(CASE WHEN is_protected THEN 1 ELSE 0 END)::int AS protected_count
     FROM search_vocabulary GROUP BY term_type ORDER BY term_type`
  );
  const synRes = await pool.query(`SELECT COUNT(*)::int AS total FROM search_synonyms WHERE enabled = true`);

  console.log("search_documents breakdown:", JSON.stringify(statusRes.rows));
  console.log("search_vocabulary breakdown:", JSON.stringify(vocabTypeRes.rows));
  console.log("Active synonym groups:", synRes.rows[0]?.total ?? 0);
} finally {
  await pool.end();
}
