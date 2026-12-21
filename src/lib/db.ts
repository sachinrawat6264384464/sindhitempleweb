import fs from "fs";
import path from "path";
import { Pool } from "pg";

function readEnvLocalValue(key: string): string | undefined {
  try {
    const envPath = path.join(process.cwd(), ".env.local");
    if (!fs.existsSync(envPath)) return undefined;
    const raw = fs.readFileSync(envPath, "utf-8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eqIdx = trimmed.indexOf("=");
      if (eqIdx === -1) continue;
      const k = trimmed.slice(0, eqIdx).trim();
      if (k !== key) continue;
      let val = trimmed.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      return val;
    }
  } catch {
    // Ignore file read errors in edge/restricted runtimes
  }
  return undefined;
}

/**
 * Resolves the pooled Neon connection string for application queries.
 * Prefers NEON_DATABASE_URL or a Neon host DATABASE_URL so unrelated global
 * machine env vars (e.g. Prisma Postgres) cannot shadow .env.local.
 */
export function getPooledDatabaseUrl(): string {
  if (process.env.NEON_DATABASE_URL) {
    return process.env.NEON_DATABASE_URL;
  }
  if (process.env.DATABASE_URL && process.env.DATABASE_URL.includes("neon.tech")) {
    return process.env.DATABASE_URL;
  }
  const fromLocal =
    readEnvLocalValue("NEON_DATABASE_URL") || readEnvLocalValue("DATABASE_URL");
  if (fromLocal) {
    return fromLocal;
  }
  if (process.env.DATABASE_URL) {
    return process.env.DATABASE_URL;
  }
  throw new Error(
    "Missing Neon DATABASE_URL / NEON_DATABASE_URL in environment or .env.local"
  );
}

/**
 * Resolves the direct (unpooled) Neon connection string for migrations & DDL.
 */
export function getDirectDatabaseUrl(): string {
  if (process.env.NEON_DATABASE_URL_UNPOOLED) {
    return process.env.NEON_DATABASE_URL_UNPOOLED;
  }
  if (
    process.env.DATABASE_URL_UNPOOLED &&
    process.env.DATABASE_URL_UNPOOLED.includes("neon.tech")
  ) {
    return process.env.DATABASE_URL_UNPOOLED;
  }
  const fromLocal =
    readEnvLocalValue("NEON_DATABASE_URL_UNPOOLED") ||
    readEnvLocalValue("DATABASE_URL_UNPOOLED");
  if (fromLocal) {
    return fromLocal;
  }
  const pooled = getPooledDatabaseUrl();
  return pooled.replace("-pooler.", ".");
}

declare global {
  // eslint-disable-next-line no-var
  var __neonPool: Pool | undefined;
}

export function getPool(): Pool {
  if (!globalThis.__neonPool) {
    const pool = new Pool({
      connectionString: getPooledDatabaseUrl(),
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 25000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10000,
    });
    // Prevent idle Neon serverless TLS disconnects (ECONNRESET) from crashing the Node process
    pool.on("error", (err) => {
      console.error("[neon-pool] idle client error:", err.message);
    });
    globalThis.__neonPool = pool;
  }
  return globalThis.__neonPool;
}

export async function query<T extends Record<string, unknown> = Record<string, unknown>>(
  text: string,
  params?: unknown[]
): Promise<T[]> {
  const pool = getPool();
  const result = await pool.query<T>(text, params);
  return result.rows;
}
