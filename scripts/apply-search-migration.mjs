import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import pg from "pg";

const { Pool } = pg;

function loadEnvLocal() {
  const envPath = path.join(process.cwd(), ".env.local");
  const out = {};
  if (!fs.existsSync(envPath)) return out;
  const raw = fs.readFileSync(envPath, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const eq = trimmed.indexOf("=");
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

function ensureAdminSecretInEnvLocal() {
  const envPath = path.join(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return false;
  const content = fs.readFileSync(envPath, "utf8");
  if (/^ADMIN_API_SECRET=/m.test(content)) return false;
  const secret = crypto.randomBytes(24).toString("hex");
  const nl = content.endsWith("\n") ? "" : "\n";
  fs.appendFileSync(envPath, `${nl}ADMIN_API_SECRET="${secret}"\n`, "utf8");
  return true;
}

async function main() {
  const env = loadEnvLocal();
  const connStr =
    env.DATABASE_URL_UNPOOLED ||
    env.NEON_DATABASE_URL_UNPOOLED ||
    env.DATABASE_URL ||
    env.NEON_DATABASE_URL;

  if (!connStr) {
    console.error("Missing Neon connection string in .env.local");
    process.exit(1);
  }

  const secretAdded = ensureAdminSecretInEnvLocal();
  console.log(`ADMIN_API_SECRET check: ${secretAdded ? "generated in .env.local" : "already present"}`);

  const sqlPath = path.join(process.cwd(), "db", "migrations", "001_search_foundation.sql");
  const sql = fs.readFileSync(sqlPath, "utf8");

  const pool = new Pool({
    connectionString: connStr,
    ssl: { rejectUnauthorized: true },
  });

  try {
    await pool.query(sql);

    const tablesRes = await pool.query(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename"
    );
    const trigRes = await pool.query(
      "SELECT tgname FROM pg_trigger WHERE NOT tgisinternal AND tgname = 'trg_bhajans_mark_search_outdated'"
    );
    const countsRes = await pool.query(
      "SELECT (SELECT count(*)::int FROM books) AS books, (SELECT count(*)::int FROM categories) AS categories, (SELECT count(*)::int FROM bhajans) AS bhajans"
    );

    console.log("Migration 001_search_foundation.sql applied successfully.");
    console.log("Public tables:", tablesRes.rows.map((r) => r.tablename).join(", "));
    console.log("Triggers:", trigRes.rows.map((r) => r.tgname).join(", "));
    console.log("Existing row counts preserved:", JSON.stringify(countsRes.rows[0]));
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Migration failed:", err.message);
  process.exit(1);
});
