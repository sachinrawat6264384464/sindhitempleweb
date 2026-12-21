import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";

const BASE = process.env.TEST_BASE_URL || "http://127.0.0.1:3006";

function readAdminSecret() {
  if (process.env.ADMIN_API_SECRET) return process.env.ADMIN_API_SECRET;
  const envPath = path.join(process.cwd(), ".env.local");
  const raw = fs.readFileSync(envPath, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    if (line.startsWith("ADMIN_API_SECRET=")) {
      return line.slice("ADMIN_API_SECRET=".length).trim().replace(/^["']|["']$/g, "");
    }
  }
  return "";
}

async function fetchJson(pathname, init) {
  const res = await fetch(`${BASE}${pathname}`, init);
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // non-json
  }
  return { status: res.status, json, text };
}

async function main() {
  const secret = readAdminSecret();
  const checks = [];

  // 1. Existing & Sindhi Edition HTML pages
  for (const route of [
    "/",
    "/bhajans",
    "/categories/raag-bhairav",
    "/categories/sindhi-raag-bhairav",
    "/bhajans/guru-dayal-pratipal-prabhu-paar-taaro",
    "/bhajans/sindhi-he-dayal-guru-gopal-pratipal-tu-dhani",
    "/about",
  ]) {
    const res = await fetch(`${BASE}${route}`);
    assert.equal(res.status, 200, `Expected 200 on ${route}, got ${res.status}`);
    checks.push(`GET ${route} -> 200`);
  }

  // 2. Existing & new Health APIs
  const h1 = await fetchJson("/api/health");
  assert.equal(h1.status, 200);
  assert.equal(h1.json?.counts?.books, 2);
  assert.equal(h1.json?.counts?.categories, 52);
  assert.equal(h1.json?.counts?.bhajans, 1597);
  checks.push(`GET /api/health -> 200 (books=2, categories=52, bhajans=${h1.json.counts.bhajans})`);

  const h2 = await fetchJson("/api/search/health");
  assert.equal(h2.status, 200);
  assert.equal(h2.json?.indexedDocs, 1597);
  assert.ok(h2.json?.vocabSize > 30000);
  checks.push(`GET /api/search/health -> 200 (indexedDocs=${h2.json.indexedDocs}, vocab=${h2.json.vocabSize})`);

  // 3. Intelligent Search API (exact, typo spell correction, search instead for, bilingual, multi-book)
  const sExact = await fetchJson("/api/search?q=satguru&limit=5");
  assert.equal(sExact.status, 200);
  assert.ok(sExact.json.total > 50);
  checks.push(`GET /api/search?q=satguru -> 200 (total=${sExact.json.total})`);

  const sSindhiScoped = await fetchJson(
    "/api/search?q=satguru&book=shri-amarapur-vaani-sindhi&limit=5"
  );
  assert.equal(sSindhiScoped.status, 200);
  assert.ok(sSindhiScoped.json.total > 0, "Expected satguru hits in Sindhi Edition");
  assert.ok(
    sSindhiScoped.json.results.every((r) => r.bookId === "shri-amarapur-vaani-sindhi")
  );
  checks.push(
    `GET /api/search?q=satguru&book=sindhi -> 200 (total=${sSindhiScoped.json.total})`
  );

  const sSindhiDev = await fetchJson(
    `/api/search?q=${encodeURIComponent("खुह्यल")}&limit=5`
  );
  assert.equal(sSindhiDev.status, 200);
  assert.ok(sSindhiDev.json.total >= 1);
  assert.equal(sSindhiDev.json.results[0].pageNumber, 1);
  checks.push(
    `GET /api/search?q=खुह्यल -> 200 (total=${sSindhiDev.json.total}, page=${sSindhiDev.json.results[0].pageNumber})`
  );

  const sTypo = await fetchJson("/api/search?q=staguru&limit=5");
  assert.equal(sTypo.status, 200);
  assert.equal(sTypo.json.correction.applied, true);
  assert.equal(sTypo.json.correction.showingResultsFor, "satguru");
  assert.equal(sTypo.json.correction.searchInsteadFor, "staguru");
  checks.push(
    `GET /api/search?q=staguru -> 200 (showingResultsFor=${sTypo.json.correction.showingResultsFor}, total=${sTypo.json.total})`
  );

  const sInstead = await fetchJson("/api/search?q=staguru&noCorrect=1&limit=5");
  assert.equal(sInstead.status, 200);
  assert.equal(sInstead.json.correction.applied, false);
  checks.push(`GET /api/search?q=staguru&noCorrect=1 -> 200 (applied=false)`);

  const sHindi = await fetchJson(`/api/search?q=${encodeURIComponent("अमरापुर")}&limit=5`);
  assert.equal(sHindi.status, 200);
  assert.ok(sHindi.json.total > 5);
  checks.push(`GET /api/search?q=अमरापुर -> 200 (total=${sHindi.json.total})`);

  // 4. Autocomplete & Suggestions & Analytics click
  const ac = await fetchJson("/api/search/autocomplete?q=satg&limit=6");
  assert.equal(ac.status, 200);
  assert.ok(Array.isArray(ac.json.suggestions) && ac.json.suggestions.length > 0);
  checks.push(`GET /api/search/autocomplete?q=satg -> 200 (${ac.json.suggestions.length} items)`);

  const sug = await fetchJson("/api/search/suggestions?q=bhairv");
  assert.equal(sug.status, 200);
  assert.ok(sug.json.suggestions);
  checks.push(`GET /api/search/suggestions?q=bhairv -> 200`);

  const clk = await fetchJson("/api/search/analytics", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      originalQuery: "satguru",
      selectedBhajanId: sExact.json.results[0]?.id,
      resultCount: sExact.json.total,
    }),
  });
  assert.equal(clk.status, 200);
  assert.equal(clk.json.ok, true);
  checks.push(`POST /api/search/analytics -> 200`);

  // 5. Security: Admin endpoints must fail-closed without secret & succeed with secret
  const unauth = await fetchJson("/api/admin/search/index-status");
  assert.equal(unauth.status, 401);
  checks.push(`GET /api/admin/search/index-status (no auth) -> 401`);

  const authStatus = await fetchJson("/api/admin/search/index-status", {
    headers: { "x-admin-secret": secret },
  });
  assert.equal(authStatus.status, 200);
  assert.equal(authStatus.json.corpus.total_docs, 1597);
  checks.push(`GET /api/admin/search/index-status (auth) -> 200`);

  const authAnalytics = await fetchJson("/api/admin/search/analytics?days=7", {
    headers: { Authorization: `Bearer ${secret}` },
  });
  assert.equal(authAnalytics.status, 200);
  checks.push(`GET /api/admin/search/analytics (auth) -> 200 (searches=${authAnalytics.json.totalSearches})`);

  const authSyn = await fetchJson("/api/admin/search/synonyms", {
    headers: { "x-admin-secret": secret },
  });
  assert.equal(authSyn.status, 200);
  assert.ok(authSyn.json.synonyms.length >= 17);
  checks.push(`GET /api/admin/search/synonyms (auth) -> 200 (${authSyn.json.synonyms.length} groups)`);

  console.log("ALL E2E CHECKS PASSED:");
  checks.forEach((c) => console.log(" -", c));
}

main().catch((err) => {
  console.error("E2E verification failed:", err);
  process.exit(1);
});
