import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { NextRequest } from "next/server";

/**
 * Phase 18: Search Security — input sanitization, length caps, rate limiting, and admin auth.
 */

interface RateBucket {
  count: number;
  resetAt: number;
}

declare global {
  // eslint-disable-next-line no-var
  var __searchRateLimits: Map<string, RateBucket> | undefined;
}

function getRateMap(): Map<string, RateBucket> {
  if (!globalThis.__searchRateLimits) {
    globalThis.__searchRateLimits = new Map();
  }
  return globalThis.__searchRateLimits;
}

export function getClientIdentifier(request: NextRequest): string {
  const fwd = request.headers.get("x-forwarded-for") || "";
  const realIp = request.headers.get("x-real-ip") || "";
  const raw = fwd.split(",")[0]?.trim() || realIp.trim() || "local-client";
  // Hash IP in memory so raw IPs are never echoed or persisted
  return crypto.createHash("sha256").update(raw).digest("hex").slice(0, 16);
}

export function checkRateLimit(
  request: NextRequest,
  bucketName: string,
  maxRequests = 90,
  windowMs = 60_000
): { allowed: boolean; remaining: number; retryAfterSeconds: number } {
  const id = `${bucketName}:${getClientIdentifier(request)}`;
  const store = getRateMap();
  const now = Date.now();

  if (store.size > 5000) {
    for (const [k, v] of store.entries()) {
      if (now >= v.resetAt) store.delete(k);
    }
  }

  const current = store.get(id);
  if (!current || now >= current.resetAt) {
    store.set(id, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: maxRequests - 1, retryAfterSeconds: 0 };
  }

  current.count += 1;
  if (current.count > maxRequests) {
    const retryAfterSeconds = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
    return { allowed: false, remaining: 0, retryAfterSeconds };
  }

  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - current.count),
    retryAfterSeconds: 0,
  };
}

export function sanitizeQueryInput(raw: string | null): string {
  if (!raw) return "";
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .trim()
    .slice(0, 200);
}

export function parseBoundedInt(
  raw: string | null,
  fallback: number,
  min: number,
  max: number
): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function readAdminSecretFromEnv(): string {
  if (process.env.ADMIN_API_SECRET?.trim()) {
    return process.env.ADMIN_API_SECRET.trim();
  }
  try {
    const envPath = path.join(process.cwd(), ".env.local");
    if (fs.existsSync(envPath)) {
      const content = fs.readFileSync(envPath, "utf8");
      for (const line of content.split(/\r?\n/)) {
        if (line.startsWith("ADMIN_API_SECRET=")) {
          return line
            .slice("ADMIN_API_SECRET=".length)
            .trim()
            .replace(/^["']|["']$/g, "");
        }
      }
    }
  } catch {
    // ignore fs read errors
  }
  return "";
}

/**
 * Fail-closed Admin authentication check using timing-safe comparison.
 */
export function verifyAdminAuthorization(request: NextRequest): {
  authorized: boolean;
  reason?: string;
} {
  const expected = readAdminSecretFromEnv();
  if (!expected) {
    return { authorized: false, reason: "Admin endpoint is not configured" };
  }

  const headerSecret = request.headers.get("x-admin-secret")?.trim() || "";
  const authHeader = request.headers.get("authorization")?.trim() || "";
  const bearerToken = authHeader.toLowerCase().startsWith("bearer ")
    ? authHeader.slice(7).trim()
    : "";

  const supplied = headerSecret || bearerToken;
  if (!supplied) {
    return { authorized: false, reason: "Missing admin credentials" };
  }

  const bufA = Buffer.from(supplied, "utf8");
  const bufB = Buffer.from(expected, "utf8");
  if (bufA.length !== bufB.length) {
    return { authorized: false, reason: "Invalid admin credentials" };
  }

  const ok = crypto.timingSafeEqual(bufA, bufB);
  return ok ? { authorized: true } : { authorized: false, reason: "Invalid admin credentials" };
}
