import { query } from "@/lib/db";
import { findMatchingSnippet } from "@/lib/search";
import { computeBm25Scores, getCorpusStats, getTermDocumentFrequencies } from "./bm25";
import { normalizeLexicalText, tokenizeNormalized } from "./normalizer";
import { buildRankMap, computeRrfScore } from "./rrf";
import type {
  QueryExpansion,
  QueryUnderstanding,
  RetrievedCandidate,
  SearchScript,
  SearchSort,
} from "./types";

export interface SearchFilterOptions {
  categories?: string[];
  script?: SearchScript;
  tags?: string[];
  bookId?: string;
  sortBy?: SearchSort;
  page?: number;
  limit?: number;
}

type SqlRetrievedRow = {
  bhajan_id: string;
  slug: string;
  book_id: string;
  category_id: string;
  category_name: string;
  category_roman_name: string;
  title: string;
  roman_title: string;
  first_line: string;
  tek_text: string;
  roman_tek_text: string;
  tags: string[] | null;
  alternate_spellings: string[] | null;
  display_order: number;
  overall_order: number;
  page_number: number | null;
  page_label: string;
  bhajan_number: number | null;
  full_lyrics_text: string;
  full_roman_lyrics_text: string;
  phonetic_text: string;
  doc_length: number;
  exact_score: number;
  phrase_score: number;
  fts_score: number;
  prefix_score: number;
  trigram_score: number;
  synonym_score: number;
  phonetic_score: number;
  total_matches?: number;
};

function sanitizeTsToken(token: string): string {
  // Strip tsquery special operators & stray whitespace safely while keeping Devanagari & ASCII letters/digits
  return token.replace(/[:*&|!()'"\\<>?,\s]+/g, "").trim();
}

function toTsPhraseOrToken(raw: string, prefix = false): string {
  const words = raw
    .trim()
    .split(/\s+/)
    .map(sanitizeTsToken)
    .filter((w) => w.length >= (prefix ? 2 : 1));
  if (words.length === 0) return "";
  if (words.length === 1) return prefix ? `${words[0]}:*` : words[0];
  if (prefix) return words.map((w) => `${w}:*`).join(" | ");
  return `(${words.join(" <-> ")})`;
}

function buildOrTsQueryString(tokens: string[], prefix = false): string {
  const parts = tokens
    .map((t) => toTsPhraseOrToken(t, prefix))
    .filter(Boolean);
  if (parts.length === 0) return "";
  return Array.from(new Set(parts)).join(" | ");
}

function buildAndTsQueryString(tokens: string[]): string {
  const parts = tokens
    .map((t) => toTsPhraseOrToken(t, false))
    .filter(Boolean);
  if (parts.length === 0) return "";
  return Array.from(new Set(parts)).join(" & ");
}

export async function retrieveAndRankBhajans(
  understanding: QueryUnderstanding,
  expansion: QueryExpansion,
  filters: SearchFilterOptions
): Promise<{
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  candidates: RetrievedCandidate[];
}> {
  const page = Math.max(1, filters.page ?? 1);
  const limit = Math.min(50, Math.max(1, filters.limit ?? 20));
  const sortBy: SearchSort = filters.sortBy ?? "relevance";
  const script: SearchScript = filters.script ?? "all";
  const categories = (filters.categories ?? []).filter(Boolean);
  const tags = (filters.tags ?? []).filter(Boolean);
  const bookId = filters.bookId?.trim() || null;

  const effectiveQueryNorm = normalizeLexicalText(understanding.effectiveQuery);

  // Common filter SQL fragment ($1..$4 reserved or positional)
  // Build clean parameterized filter params
  if (!effectiveQueryNorm) {
    const offset = (page - 1) * limit;
    const orderClause =
      sortBy === "title"
        ? "b.title ASC, b.overall_order ASC"
        : "b.overall_order ASC, b.display_order ASC";

    const rows = await query<SqlRetrievedRow>(
      `SELECT
         b.id AS bhajan_id, b.slug, b.book_id, b.category_id,
         COALESCE(c.name, '') AS category_name,
         COALESCE(c.roman_name, '') AS category_roman_name,
         b.title, b.roman_title, b.first_line,
         COALESCE((SELECT string_agg(elem, E'\n') FROM jsonb_array_elements_text(b.tek) AS elem), '') AS tek_text,
         COALESCE((SELECT string_agg(elem, E'\n') FROM jsonb_array_elements_text(b.roman_tek) AS elem), '') AS roman_tek_text,
         b.tags, b.alternate_spellings, b.display_order, b.overall_order,
         b.page_number, COALESCE(b.page_label, '') AS page_label, b.bhajan_number,
         b.full_lyrics_text, b.full_roman_lyrics_text, b.phonetic_text,
         COALESCE(sd.doc_length, 60) AS doc_length,
         0::double precision AS exact_score,
         0::double precision AS phrase_score,
         0::double precision AS fts_score,
         0::double precision AS prefix_score,
         0::double precision AS trigram_score,
         0::double precision AS synonym_score,
         0::double precision AS phonetic_score,
         COUNT(*) OVER()::int AS total_matches
       FROM bhajans b
       LEFT JOIN categories c ON c.id = b.category_id
       LEFT JOIN search_documents sd ON sd.bhajan_id = b.id
       WHERE ($1::text[] IS NULL OR cardinality($1::text[]) = 0 OR b.category_id = ANY($1::text[]))
         AND ($2::text IS NULL OR b.book_id = $2)
         AND ($3::text[] IS NULL OR cardinality($3::text[]) = 0 OR b.tags && $3::text[])
         AND (
           $4::text = 'all'
           OR ($4::text = 'hindi' AND b.full_lyrics_text <> '')
           OR ($4::text = 'roman' AND b.full_roman_lyrics_text <> '')
           OR ($4::text = 'both' AND b.full_lyrics_text <> '' AND b.full_roman_lyrics_text <> '')
         )
       ORDER BY ${orderClause}
       LIMIT $5 OFFSET $6`,
      [categories, bookId, tags, script, limit, offset]
    );

    const total = rows[0]?.total_matches ?? 0;
    const candidates: RetrievedCandidate[] = rows.map((r) => ({
      bhajanId: r.bhajan_id,
      slug: r.slug,
      bookId: r.book_id,
      categoryId: r.category_id,
      categoryName: r.category_name,
      categoryRomanName: r.category_roman_name,
      title: r.title,
      romanTitle: r.roman_title,
      firstLine: r.first_line,
      tekText: r.tek_text,
      romanTekText: r.roman_tek_text,
      tags: r.tags || [],
      alternateSpellings: r.alternate_spellings || [],
      displayOrder: r.display_order,
      overallOrder: r.overall_order,
      pageNumber: r.page_number ?? null,
      pageLabel: r.page_label || "",
      bhajanNumber: r.bhajan_number ?? null,
      hasHindi: Boolean(r.full_lyrics_text),
      hasRoman: Boolean(r.full_roman_lyrics_text),
      snippet: r.first_line || r.roman_title || r.title,
      snippetScript: r.full_lyrics_text ? "hindi" : "roman",
      docLength: r.doc_length,
      fullLyricsText: r.full_lyrics_text,
      fullRomanLyricsText: r.full_roman_lyrics_text,
      phoneticText: r.phonetic_text,
      signals: {
        exactRank: null,
        phraseRank: null,
        ftsRank: null,
        prefixRank: null,
        trigramRank: null,
        synonymRank: null,
        phoneticRank: null,
        bm25Rank: null,
        ftsScore: 0,
        trigramScore: 0,
        bm25Score: 0,
        rrfScore: 0,
      },
      matchedIn: [],
    }));

    return {
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      candidates,
    };
  }

  // Multi-stage lexical retrieval query (bounded to top 160 candidates before BM25 + RRF)
  const importantTokens = understanding.importantTokens.length
    ? understanding.importantTokens
    : tokenizeNormalized(effectiveQueryNorm);
  const ftsAndStr = buildAndTsQueryString(importantTokens);
  const contentTokens = importantTokens.filter((t) => Array.from(t).length >= 4);
  const ftsContentOrStr = buildOrTsQueryString(
    contentTokens.length > 0 ? contentTokens : importantTokens,
    false
  );
  const ftsOrStr = buildOrTsQueryString(importantTokens, false);
  const prefixTsStr = buildOrTsQueryString(understanding.prefixTokens, true);
  const synonymTsStr = buildOrTsQueryString(expansion.expandedTokens, false);
  const phraseQuery =
    understanding.exactPhrases[0] || (importantTokens.length >= 2 ? effectiveQueryNorm : "");
  const phoneticString = expansion.phoneticVariants.join(" ");

  const CANDIDATE_CAP = 100;

  const rows = await query<SqlRetrievedRow>(
    `WITH filtered_bhajans AS (
       SELECT id, title, roman_title, first_line, search_vector, search_normalized_text, phonetic_text
       FROM bhajans
       WHERE ($8::text[] IS NULL OR cardinality($8::text[]) = 0 OR category_id = ANY($8::text[]))
         AND ($9::text IS NULL OR book_id = $9)
         AND ($10::text[] IS NULL OR cardinality($10::text[]) = 0 OR tags && $10::text[])
         AND (
           $11::text = 'all'
           OR ($11::text = 'hindi' AND full_lyrics_text <> '')
           OR ($11::text = 'roman' AND full_roman_lyrics_text <> '')
           OR ($11::text = 'both' AND full_lyrics_text <> '' AND full_roman_lyrics_text <> '')
         )
     ),
     candidate_ids AS (
       SELECT id FROM (
         -- Tier 0: ALL query tokens matched OR exact phrase/title match
         SELECT id, 0 AS tier FROM filtered_bhajans
         WHERE ($3::text <> '' AND search_vector @@ to_tsquery('simple', $3))
            OR ($2::text <> '' AND (search_vector @@ phraseto_tsquery('simple', $2) OR search_normalized_text LIKE '%' || $2 || '%'))
            OR lower(title) LIKE '%' || $1 || '%'
            OR lower(roman_title) LIKE '%' || $1 || '%'
         UNION ALL
         -- Tier 1: Rare/content query tokens (>=4 chars) matched so common words ("tu") never crowd them out
         SELECT id, 1 AS tier FROM filtered_bhajans
         WHERE ($13::text <> '' AND search_vector @@ to_tsquery('simple', $13))
         UNION ALL
         -- Tier 2: General FTS OR / Prefix / Synonym / Trigram title/first-line matches
         SELECT id, 2 AS tier FROM filtered_bhajans
         WHERE ($4::text <> '' AND search_vector @@ to_tsquery('simple', $4))
            OR ($5::text <> '' AND search_vector @@ to_tsquery('simple', $5))
            OR ($6::text <> '' AND search_vector @@ to_tsquery('simple', $6))
            OR title % $1 OR roman_title % $1 OR first_line % $1
         UNION ALL
         -- Tier 3: Fast phonetic trigram fallback on bounded phonetic key
         SELECT id, 3 AS tier FROM filtered_bhajans
         WHERE ($7::text <> '' AND char_length($7) >= 4 AND phonetic_text %> $7)
       ) tiered
       GROUP BY id
       ORDER BY MIN(tier) ASC, id ASC
       LIMIT 160
     ),
     scored AS (
       SELECT
         b.id AS bhajan_id, b.slug, b.book_id, b.category_id,
         COALESCE(c.name, '') AS category_name,
         COALESCE(c.roman_name, '') AS category_roman_name,
         b.title, b.roman_title, b.first_line,
         ''::text AS tek_text,
         ''::text AS roman_tek_text,
         b.tags, b.alternate_spellings, b.display_order, b.overall_order,
         b.page_number, COALESCE(b.page_label, '') AS page_label, b.bhajan_number,
         left(b.full_lyrics_text, 600) AS full_lyrics_text,
         left(b.full_roman_lyrics_text, 600) AS full_roman_lyrics_text,
         ''::text AS phonetic_text,
         COALESCE(sd.doc_length, 60) AS doc_length,

         -- Stage 1: Exact match signals (Title / Roman Title / Slug / First line)
         (
           CASE WHEN lower(b.title) = $1 OR lower(b.roman_title) = $1 OR lower(b.slug) = $1 THEN 10.0
                WHEN lower(b.title) LIKE '%' || $1 || '%' OR lower(b.roman_title) LIKE '%' || $1 || '%' THEN 5.0
                WHEN lower(b.first_line) LIKE '%' || $1 || '%' THEN 3.5
                ELSE 0.0 END
         )::double precision AS exact_score,

         -- Stage 2: Phrase matching
         (
           CASE WHEN $2::text <> '' AND b.search_vector @@ phraseto_tsquery('simple', $2) THEN 5.5
                WHEN $2::text <> '' AND b.search_normalized_text LIKE '%' || $2 || '%' THEN 6.0
                ELSE 0.0 END
         )::double precision AS phrase_score,

         -- Stage 3: Weighted PostgreSQL Full-Text Search (ts_rank_cd)
         (
           CASE WHEN $3::text <> '' AND b.search_vector @@ to_tsquery('simple', $3)
                  THEN 2.0 * ts_rank_cd(b.search_vector, to_tsquery('simple', $3), 32)::double precision
                WHEN $4::text <> '' AND b.search_vector @@ to_tsquery('simple', $4)
                  THEN ts_rank_cd(b.search_vector, to_tsquery('simple', $4), 32)::double precision
                ELSE 0.0 END
         )::double precision AS fts_score,

         -- Stage 4: Prefix match
         (
           CASE WHEN $5::text <> '' AND b.search_vector @@ to_tsquery('simple', $5)
                  THEN ts_rank(b.search_vector, to_tsquery('simple', $5))::double precision
                ELSE 0.0 END
         )::double precision AS prefix_score,

         -- Stage 5: pg_trgm Fuzzy similarity (skipped on exact/strong FTS hits when redundant for speed)
         GREATEST(
           similarity(lower(b.title), $1),
           similarity(lower(b.roman_title), $1),
           similarity(lower(b.first_line), $1)
         )::double precision AS trigram_score,

         -- Stage 6: Approved Synonym match
         (
           CASE WHEN $6::text <> '' AND b.search_vector @@ to_tsquery('simple', $6)
                  THEN ts_rank_cd(b.search_vector, to_tsquery('simple', $6), 32)::double precision
                ELSE 0.0 END
         )::double precision AS synonym_score,

         -- Stage 7: Phonetic similarity bridge (only computed when FTS/Title missed)
         (
           CASE WHEN $7::text <> '' AND char_length($7) >= 4
                     AND NOT ($4::text <> '' AND b.search_vector @@ to_tsquery('simple', $4))
                  THEN word_similarity($7, left(b.phonetic_text, 250))::double precision
                ELSE 0.0 END
         )::double precision AS phonetic_score

       FROM candidate_ids cid
       JOIN bhajans b ON b.id = cid.id
       LEFT JOIN categories c ON c.id = b.category_id
       LEFT JOIN search_documents sd ON sd.bhajan_id = b.id
       WHERE ($8::text[] IS NULL OR cardinality($8::text[]) = 0 OR b.category_id = ANY($8::text[]))
         AND ($9::text IS NULL OR b.book_id = $9)
         AND ($10::text[] IS NULL OR cardinality($10::text[]) = 0 OR b.tags && $10::text[])
         AND (
           $11::text = 'all'
           OR ($11::text = 'hindi' AND b.full_lyrics_text <> '')
           OR ($11::text = 'roman' AND b.full_roman_lyrics_text <> '')
           OR ($11::text = 'both' AND b.full_lyrics_text <> '' AND b.full_roman_lyrics_text <> '')
         )
     )
     SELECT *
     FROM scored
     WHERE (exact_score > 0 OR phrase_score > 0 OR fts_score > 0 OR prefix_score > 0 OR trigram_score >= 0.30 OR synonym_score > 0 OR phonetic_score >= 0.45)
     ORDER BY
       (exact_score * 3.0 + phrase_score * 2.0 + fts_score * 2.0 + trigram_score * 1.5 + synonym_score + phonetic_score) DESC,
       overall_order ASC
     LIMIT $12`,
    [
      effectiveQueryNorm,
      phraseQuery,
      ftsAndStr,
      ftsOrStr,
      prefixTsStr,
      synonymTsStr,
      phoneticString,
      categories,
      bookId,
      tags,
      script,
      CANDIDATE_CAP,
      ftsContentOrStr,
    ]
  );

  if (rows.length === 0) {
    return { total: 0, page, limit, totalPages: 1, candidates: [] };
  }

  // Stage 11: Compute true Okapi BM25 over retrieved candidates
  const bm25Terms = Array.from(new Set([...importantTokens, ...expansion.expandedTokens]));
  const [corpusStats, dfMap] = await Promise.all([
    getCorpusStats(),
    getTermDocumentFrequencies(bm25Terms),
  ]);

  const bm25Map = computeBm25Scores(
    bm25Terms,
    rows.map((r) => ({
      bhajanId: r.bhajan_id,
      titleText: `${r.title} ${r.roman_title} ${r.first_line} ${r.tek_text} ${r.roman_tek_text}`,
      bodyText: `${r.full_lyrics_text} ${r.full_roman_lyrics_text} ${(r.alternate_spellings || []).join(" ")}`,
      docLength: r.doc_length,
    })),
    corpusStats,
    dfMap
  );

  // Distinct query-token coverage score (strongly prefers matching 2/3 or 3/3 words over repeating one particle like "tu")
  const coverageScores = rows.map((r) => {
    if (importantTokens.length < 2) return { id: r.bhajan_id, score: 0 };
    const hay = normalizeLexicalText(
      `${r.title} ${r.roman_title} ${r.first_line} ${(r.alternate_spellings || []).join(" ")} ${r.full_lyrics_text} ${r.full_roman_lyrics_text}`
    );
    const haySet = new Set(hay.split(" ").filter(Boolean));
    let weightedHits = 0;
    let contentHits = 0;
    for (const tok of importantTokens) {
      const matched = haySet.has(tok) || (Array.from(tok).length >= 4 && hay.includes(tok));
      if (matched) {
        const isContent = Array.from(tok).length >= 4;
        if (isContent) contentHits += 1;
        weightedHits += isContent ? 3 : 1;
      }
    }
    return {
      id: r.bhajan_id,
      score: contentHits * 10 + weightedHits,
    };
  });

  // Stage 12: Reciprocal Rank Fusion (RRF) across all retrieval signals
  const exactRanks = buildRankMap(rows.map((r) => ({ id: r.bhajan_id, score: r.exact_score })));
  const phraseRanks = buildRankMap(rows.map((r) => ({ id: r.bhajan_id, score: r.phrase_score })));
  const coverageRanks = buildRankMap(coverageScores);
  const ftsRanks = buildRankMap(rows.map((r) => ({ id: r.bhajan_id, score: r.fts_score })));
  const prefixRanks = buildRankMap(rows.map((r) => ({ id: r.bhajan_id, score: r.prefix_score })));
  const trigramRanks = buildRankMap(rows.map((r) => ({ id: r.bhajan_id, score: r.trigram_score })));
  const synonymRanks = buildRankMap(rows.map((r) => ({ id: r.bhajan_id, score: r.synonym_score })));
  const phoneticRanks = buildRankMap(rows.map((r) => ({ id: r.bhajan_id, score: r.phonetic_score })));
  const bm25Ranks = buildRankMap(
    rows.map((r) => ({ id: r.bhajan_id, score: bm25Map.get(r.bhajan_id) ?? 0 }))
  );

  const merged: RetrievedCandidate[] = rows.map((r) => {
    const signals = {
      exactRank: exactRanks.get(r.bhajan_id) ?? null,
      phraseRank: phraseRanks.get(r.bhajan_id) ?? null,
      coverageRank: coverageRanks.get(r.bhajan_id) ?? null,
      ftsRank: ftsRanks.get(r.bhajan_id) ?? null,
      prefixRank: prefixRanks.get(r.bhajan_id) ?? null,
      trigramRank: trigramRanks.get(r.bhajan_id) ?? null,
      synonymRank: synonymRanks.get(r.bhajan_id) ?? null,
      phoneticRank: phoneticRanks.get(r.bhajan_id) ?? null,
      bm25Rank: bm25Ranks.get(r.bhajan_id) ?? null,
      ftsScore: Math.round(r.fts_score * 10000) / 10000,
      trigramScore: Math.round(r.trigram_score * 10000) / 10000,
      bm25Score: bm25Map.get(r.bhajan_id) ?? 0,
      rrfScore: 0,
    };
    signals.rrfScore = computeRrfScore({
      exact: signals.exactRank,
      phrase: signals.phraseRank,
      coverage: signals.coverageRank,
      fts: signals.ftsRank,
      prefix: signals.prefixRank,
      trigram: signals.trigramRank,
      synonym: signals.synonymRank,
      phonetic: signals.phoneticRank,
      bm25: signals.bm25Rank,
    });

    const matchedIn: string[] = [];
    if (signals.exactRank) matchedIn.push("Exact Title/Line");
    if (signals.phraseRank) matchedIn.push("Phrase");
    if (signals.ftsRank) matchedIn.push("Full-Text");
    if (signals.bm25Rank && signals.bm25Score > 0) matchedIn.push("BM25");
    if (signals.prefixRank) matchedIn.push("Prefix");
    if (signals.trigramRank) matchedIn.push("Fuzzy");
    if (signals.synonymRank) matchedIn.push("Synonym");
    if (signals.phoneticRank) matchedIn.push("Pronunciation");

    const snippetQuery = [
      understanding.effectiveQuery,
      ...expansion.expandedTokens.slice(0, 3),
    ].find((candidateTerm) => {
      if (!candidateTerm) return false;
      return findMatchingSnippet(
        {
          id: r.bhajan_id,
          slug: r.slug,
          categoryId: r.category_id,
          categoryName: r.category_name,
          title: r.title,
          romanTitle: r.roman_title,
          firstLine: r.first_line,
          alternateSpellings: r.alternate_spellings || [],
          tags: r.tags || [],
          normalizedLyricsSnippet: r.first_line || "",
          fullLyricsText: r.full_lyrics_text,
          fullRomanLyricsText: r.full_roman_lyrics_text,
          hasHindi: Boolean(r.full_lyrics_text),
          hasRoman: Boolean(r.full_roman_lyrics_text),
          displayOrder: r.display_order,
          isDemo: false,
        },
        candidateTerm
      );
    });

    const snippetText = findMatchingSnippet(
      {
        id: r.bhajan_id,
        slug: r.slug,
        categoryId: r.category_id,
        categoryName: r.category_name,
        title: r.title,
        romanTitle: r.roman_title,
        firstLine: r.first_line,
        alternateSpellings: r.alternate_spellings || [],
        tags: r.tags || [],
        normalizedLyricsSnippet: r.first_line || "",
        fullLyricsText: r.full_lyrics_text,
        fullRomanLyricsText: r.full_roman_lyrics_text,
        hasHindi: Boolean(r.full_lyrics_text),
        hasRoman: Boolean(r.full_roman_lyrics_text),
        displayOrder: r.display_order,
        isDemo: false,
      },
      snippetQuery || understanding.effectiveQuery
    );

    const detectedHindiSnippet = snippetText ? /[\u0900-\u097F]/.test(snippetText) : Boolean(r.full_lyrics_text);

    return {
      bhajanId: r.bhajan_id,
      slug: r.slug,
      bookId: r.book_id,
      categoryId: r.category_id,
      categoryName: r.category_name,
      categoryRomanName: r.category_roman_name,
      title: r.title,
      romanTitle: r.roman_title,
      firstLine: r.first_line,
      tekText: r.tek_text,
      romanTekText: r.roman_tek_text,
      tags: r.tags || [],
      alternateSpellings: r.alternate_spellings || [],
      displayOrder: r.display_order,
      overallOrder: r.overall_order,
      pageNumber: r.page_number ?? null,
      pageLabel: r.page_label || "",
      bhajanNumber: r.bhajan_number ?? null,
      hasHindi: Boolean(r.full_lyrics_text),
      hasRoman: Boolean(r.full_roman_lyrics_text),
      snippet: snippetText || r.first_line || r.roman_title || r.title,
      snippetScript: detectedHindiSnippet ? "hindi" : "roman",
      docLength: r.doc_length,
      fullLyricsText: r.full_lyrics_text,
      fullRomanLyricsText: r.full_roman_lyrics_text,
      phoneticText: r.phonetic_text,
      signals,
      matchedIn,
    };
  });

  if (sortBy === "title") {
    merged.sort((a, b) => a.title.localeCompare(b.title, "hi"));
  } else if (sortBy === "order") {
    merged.sort((a, b) => a.overallOrder - b.overallOrder);
  } else {
    merged.sort((a, b) => b.signals.rrfScore - a.signals.rrfScore || a.overallOrder - b.overallOrder);
  }

  const total = merged.length;
  const start = (page - 1) * limit;
  const paginated = merged.slice(start, start + limit);

  return {
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
    candidates: paginated,
  };
}
