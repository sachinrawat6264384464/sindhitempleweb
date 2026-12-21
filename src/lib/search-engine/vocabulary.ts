import type { Pool, PoolClient } from "pg";
import {
  cleanTextPreservingScript,
  detectScriptLanguage,
  extractBigrams,
  normalizeLexicalText,
  toSafePhoneticTerm,
  tokenizeAllOccurrences,
  tokenizeNormalized,
} from "./normalizer";
import type { VocabEntry } from "./types";

const BOILERPLATE_TAGS = new Set(["shri-amarapur-vaani", "raag", "bhajan"]);
function filterTagNoise(raw: string): string {
  const c = cleanTextPreservingScript(raw).toLowerCase();
  if (!c || BOILERPLATE_TAGS.has(c)) return "";
  return cleanTextPreservingScript(raw);
}

const PROTECTED_TERMS = new Set([
  "teunram",
  "teoonram",
  "teu",
  "teun",
  "amarapur",
  "amrapur",
  "saakshi",
  "sakshi",
  "vaani",
  "vani",
  "satguru",
  "satgur",
  "sadguru",
  "satnam",
  "waheguru",
  "parmatma",
  "parabrahma",
  "krishna",
  "kanhaiya",
  "mohan",
  "govind",
  "gopal",
  "ram",
  "rama",
  "raghunath",
  "hari",
  "narayan",
  "kabeer",
  "kabir",
  "nanak",
  "shiva",
  "shankar",
  "bholenath",
  "ganesh",
  "hanuman",
  "sindhi",
  "raag",
  "tek",
  "bhajan",
  "kirtan",
  "aarti",
  "chalisa",
  "bhairav",
  "bilawal",
  "ramkali",
  "sarang",
  "kalyan",
  "kedar",
  "bihag",
  "khamaj",
  "todi",
  "bhairavi",
  "sorath",
  "maru",
  "pilu",
  "jog",
  "basant",
  "kafi",
  "maalkanso",
  "loraau",
  "salok",
  "pallav",
  "dhun",
  "tuhinjo",
  "muhinjo",
  "pahinjo",
  "aahin",
  "dhani",
  "सद्गुरु",
  "सतगुरु",
  "तेऊँराम",
  "अमरापुर",
  "साक्षी",
  "वाणी",
  "कृष्ण",
  "रागु",
  "भजनु",
  "भैरवु",
  "मालकंसो",
  "लोड़ाऊ",
  "सलोक",
  "पल्लव",
  "धुनि",
  "गोविन्द",
  "हरि",
  "राम",
  "कबीर",
  "नानक",
  "शिव",
  "सिंधी",
  "राग",
  "टेक",
  "भजन",
  "आरती",
]);

interface RawBhajanVocabRow {
  id: string;
  category_id: string;
  title: string;
  roman_title: string;
  first_line: string;
  tags: string[] | null;
  alternate_spellings: string[] | null;
  full_lyrics_text: string;
  full_roman_lyrics_text: string;
}

interface RawCategoryRow {
  id: string;
  name: string;
  roman_name: string;
}

const DEFAULT_SYNONYM_GROUPS: Array<{
  groupKey: string;
  term: string;
  synonyms: string[];
  language: "hi" | "roman" | "mixed";
  notes: string;
}> = [
  {
    groupKey: "satguru",
    term: "satguru",
    synonyms: ["satgur", "sadguru", "guru", "सद्गुरु", "सतगुरु", "गुरु"],
    language: "mixed",
    notes: "Guru / Spiritual Master spelling variants across Hindi and Hinglish",
  },
  {
    groupKey: "satguru",
    term: "सद्गुरु",
    synonyms: ["सतगुरु", "satguru", "satgur", "sadguru", "गुरु", "guru"],
    language: "mixed",
    notes: "Devanagari and Hinglish Satguru equivalence",
  },
  {
    groupKey: "teunram",
    term: "teunram",
    synonyms: ["teoonram", "teoram", "tewaram", "तेऊँराम", "टेऊँराम", "स्वामी तेऊँराम"],
    language: "mixed",
    notes: "Swami Teunram Maharaj name variants",
  },
  {
    groupKey: "teunram",
    term: "तेऊँराम",
    synonyms: ["टेऊँराम", "teunram", "teoonram", "teoram"],
    language: "mixed",
    notes: "Swami Teunram Maharaj Devanagari variants",
  },
  {
    groupKey: "amarapur",
    term: "amarapur",
    synonyms: ["amrapur", "अमरापुर", "अमरापुर वाणी", "vaani", "vani"],
    language: "mixed",
    notes: "Amarapur shrine & Shri Amarapur Vaani",
  },
  {
    groupKey: "gyaan",
    term: "gyaan",
    synonyms: ["gyan", "jnan", "ज्ञान", "ग्यान"],
    language: "mixed",
    notes: "Knowledge / Gyaan cross-script equivalents",
  },
  {
    groupKey: "gyaan",
    term: "ज्ञान",
    synonyms: ["gyaan", "gyan", "ग्यान"],
    language: "mixed",
    notes: "Devanagari Gyaan equivalents",
  },
  {
    groupKey: "kripa",
    term: "kripa",
    synonyms: ["kirpa", "daya", "mehr", "कृपा", "दया", "मेहर"],
    language: "mixed",
    notes: "Grace / Mercy synonyms",
  },
  {
    groupKey: "kripa",
    term: "कृपा",
    synonyms: ["kripa", "kirpa", "दया", "daya"],
    language: "mixed",
    notes: "Devanagari Grace synonyms",
  },
  {
    groupKey: "prem",
    term: "prem",
    synonyms: ["prema", "pyar", "pyaar", "प्रेम", "प्यार", "भक्ति", "bhakti"],
    language: "mixed",
    notes: "Devotional love",
  },
  {
    groupKey: "prem",
    term: "प्रेम",
    synonyms: ["prem", "प्यार", "भक्ति", "bhakti"],
    language: "mixed",
    notes: "Devanagari devotional love",
  },
  {
    groupKey: "hari",
    term: "hari",
    synonyms: ["hare", "prabhu", "ishwar", "bhagwan", "हरि", "प्रभु", "भगवान"],
    language: "mixed",
    notes: "Divine names",
  },
  {
    groupKey: "ram",
    term: "ram",
    synonyms: ["rama", "raghuvar", "raghunath", "राम", "रघुनाथ"],
    language: "mixed",
    notes: "Lord Ram variants",
  },
  {
    groupKey: "krishna",
    term: "krishna",
    synonyms: ["krishan", "kisan", "kanhaiya", "gopal", "govind", "कृष्ण", "कन्हैया", "गोपाल"],
    language: "mixed",
    notes: "Lord Krishna variants",
  },
  {
    groupKey: "chhod",
    term: "chhod",
    synonyms: ["chod", "chhodo", "chodo", "tyag", "छोड़", "छोड़ो"],
    language: "mixed",
    notes: "Aspirate Hinglish chh/ch variants",
  },
  {
    groupKey: "dhyan",
    term: "dhyan",
    synonyms: ["dhyaan", "sumiran", "simran", "जाप", "ध्यान", "सुमिरन"],
    language: "mixed",
    notes: "Meditation & remembrance",
  },
  {
    groupKey: "aarti",
    term: "aarti",
    synonyms: ["arti", "aarati", "आरती"],
    language: "mixed",
    notes: "Aarti spelling variations",
  },
  {
    groupKey: "mene",
    term: "mene",
    synonyms: ["mainne", "maine", "मैंने"],
    language: "mixed",
    notes: "Colloquial Hinglish mene <-> mainne / मैंने",
  },
  {
    groupKey: "kyon",
    term: "kyu",
    synonyms: ["kyon", "kyun", "क्यों", "काहे"],
    language: "mixed",
    notes: "Hinglish kyu <-> kyon / क्यों",
  },
  {
    groupKey: "nahin",
    term: "nahi",
    synonyms: ["nahin", "naahin", "नहीं", "नाहीं"],
    language: "mixed",
    notes: "Hinglish nahi <-> nahin / नहीं",
  },
  {
    groupKey: "mere",
    term: "mere",
    synonyms: ["mera", "meraa", "meri", "मेरे", "मेरा", "मेरी"],
    language: "mixed",
    notes: "Devotional possessives",
  },
  {
    groupKey: "raagu_sindhi",
    term: "raagu",
    synonyms: ["raag", "राग", "रागु"],
    language: "mixed",
    notes: "Sindhi Raagu <-> Hindi Raag",
  },
  {
    groupKey: "bhajanu_sindhi",
    term: "bhajanu",
    synonyms: ["bhajan", "भजन", "भजनु"],
    language: "mixed",
    notes: "Sindhi Bhajanu <-> Bhajan",
  },
  {
    groupKey: "salok_sindhi",
    term: "salok",
    synonyms: ["shlok", "slok", "सलोक", "श्लोक"],
    language: "mixed",
    notes: "Salok Mala spelling equivalents",
  },
  {
    groupKey: "maalkanso",
    term: "maalkanso",
    synonyms: ["malkans", "malkaso", "मालकंसो"],
    language: "mixed",
    notes: "Sindhi Raag Maalkanso variants",
  },
  {
    groupKey: "loraau",
    term: "loraau",
    synonyms: ["lorau", "larau", "लोड़ाऊ"],
    language: "mixed",
    notes: "Sindhi Raag Loraau variants",
  },
  {
    groupKey: "dhani_sindhi",
    term: "dhani",
    synonyms: ["धणी", "स्वामी", "prabhu"],
    language: "mixed",
    notes: "Sindhi Dhani (Master / Lord)",
  },
  {
    groupKey: "mahir_sindhi",
    term: "mahir",
    synonyms: ["mehar", "mehr", "kripa", "महिर", "मेहर"],
    language: "mixed",
    notes: "Sindhi Mahir (Grace/Mercy)",
  },
  {
    groupKey: "tuhinjo",
    term: "tuhinjo",
    synonyms: ["tuhinji", "tunhiji", "तुंहिंजो", "तुंहिंजी"],
    language: "mixed",
    notes: "Sindhi possessive pronouns",
  },
  {
    groupKey: "muhinjo",
    term: "muhinjo",
    synonyms: ["muhinji", "munhiji", "मुंहिंजो", "मुंहिंजी"],
    language: "mixed",
    notes: "Sindhi first-person possessive",
  },
];

function addVocabAgg(
  map: Map<string, VocabEntry>,
  rawTerm: string,
  termType: VocabEntry["termType"],
  sourceBhajanId: string | null,
  docIdsPerKey: Map<string, Set<string>>,
  incrementFreq: number,
  protectedOverride = false
) {
  const cleaned = cleanTextPreservingScript(rawTerm);
  const normalized = normalizeLexicalText(cleaned);
  if (!normalized || normalized.length < 2) return;
  if (/^\d+$/.test(normalized)) return;

  const lang = detectScriptLanguage(normalized);
  if (lang === "empty") return;
  const resolvedLang: VocabEntry["language"] = lang;
  const key = `${termType}::${normalized}`;

  let docSet = docIdsPerKey.get(key);
  if (!docSet) {
    docSet = new Set<string>();
    docIdsPerKey.set(key, docSet);
  }
  const docKey = sourceBhajanId ?? "__global__";
  const isNewDocForTerm = !docSet.has(docKey);
  if (isNewDocForTerm) {
    docSet.add(docKey);
  }

  const existing = map.get(key);
  const isProtected =
    protectedOverride ||
    PROTECTED_TERMS.has(normalized) ||
    termType === "category" ||
    (termType === "word" && /^[A-Z]/.test(cleaned) && cleaned.length >= 4);

  if (existing) {
    existing.totalFreq += incrementFreq;
    if (isNewDocForTerm) {
      existing.docFreq += 1;
    }
    if (isProtected) existing.isProtected = true;
    // Prefer a clean lowercase/readable representation
    if (existing.term.length > cleaned.length && termType === "word") {
      existing.term = cleaned;
    }
  } else {
    map.set(key, {
      term: cleaned,
      normalizedTerm: normalized,
      phoneticTerm: toSafePhoneticTerm(normalized),
      termType,
      language: resolvedLang,
      docFreq: 1,
      totalFreq: incrementFreq,
      isProtected,
      sourceBhajanId,
    });
  }
}

export async function seedDefaultSynonyms(client: Pool | PoolClient): Promise<number> {
  const groupKeys: string[] = [];
  const terms: string[] = [];
  const normTerms: string[] = [];
  const synArrays: string[][] = [];
  const langs: string[] = [];
  const notesArr: string[] = [];

  for (const item of DEFAULT_SYNONYM_GROUPS) {
    groupKeys.push(item.groupKey);
    terms.push(item.term);
    normTerms.push(normalizeLexicalText(item.term));
    synArrays.push(item.synonyms.map((s) => cleanTextPreservingScript(s)).filter(Boolean));
    langs.push(item.language);
    notesArr.push(item.notes);
  }

  const res = await client.query<{ id: string }>(
    `INSERT INTO search_synonyms (group_key, term, normalized_term, synonyms, language, enabled, notes)
     SELECT u.group_key, u.term, u.normalized_term, s.synonyms, u.language, true, u.notes
     FROM UNNEST($1::text[], $2::text[], $3::text[], $4::jsonb[], $5::text[], $6::text[])
       AS u(group_key, term, normalized_term, syn_json, language, notes)
     CROSS JOIN LATERAL (
       SELECT COALESCE(array_agg(val), '{}'::text[]) AS synonyms
       FROM jsonb_array_elements_text(u.syn_json) AS val
     ) s
     ON CONFLICT (group_key, normalized_term) DO NOTHING
     RETURNING id`,
    [
      groupKeys,
      terms,
      normTerms,
      synArrays.map((arr) => JSON.stringify(arr)),
      langs,
      notesArr,
    ]
  );

  return res.rowCount ?? 0;
}

/**
 * Rebuilds search_vocabulary from actual Neon PostgreSQL categories & bhajans rows using paginated batches.
 */
export async function rebuildVocabularyFromDatabase(
  client: Pool | PoolClient
): Promise<{ vocabCount: number; synonymsSeeded: number }> {
  const vocabMap = new Map<string, VocabEntry>();
  const docIdsPerKey = new Map<string, Set<string>>();

  // 1. Load categories (Raags)
  const catRes = await client.query<RawCategoryRow>(
    `SELECT id, name, roman_name FROM categories ORDER BY display_order ASC`
  );
  for (const cat of catRes.rows) {
    addVocabAgg(vocabMap, cat.name, "category", null, docIdsPerKey, 10, true);
    addVocabAgg(vocabMap, cat.roman_name, "category", null, docIdsPerKey, 10, true);
    for (const tok of tokenizeNormalized(`${cat.name} ${cat.roman_name}`)) {
      addVocabAgg(vocabMap, tok, "word", null, docIdsPerKey, 5, true);
    }
  }

  // 2. Paginated scan over bhajans (batch 150 rows) — never loads unbounded rows into RAM if corpus grows 10x
  const BATCH_SIZE = 150;
  let lastId = "";
  while (true) {
    const batchRes = await client.query<RawBhajanVocabRow>(
      `SELECT id, category_id, title, roman_title, first_line, tags, alternate_spellings,
              full_lyrics_text, full_roman_lyrics_text
       FROM bhajans
       WHERE id > $1
       ORDER BY id ASC
       LIMIT $2`,
      [lastId, BATCH_SIZE]
    );
    if (batchRes.rows.length === 0) break;

    for (const row of batchRes.rows) {
      lastId = row.id;

      // Full titles
      if (row.title) {
        addVocabAgg(vocabMap, row.title, "title", row.id, docIdsPerKey, 5, false);
      }
      if (row.roman_title) {
        addVocabAgg(vocabMap, row.roman_title, "title", row.id, docIdsPerKey, 5, false);
      }

      // Clean tags
      for (const rawTag of row.tags || []) {
        const cleaned = filterTagNoise(rawTag);
        if (cleaned) {
          addVocabAgg(vocabMap, cleaned, "tag", row.id, docIdsPerKey, 3, false);
        }
      }

      // Alternate spellings (explicit corpus variants)
      for (const alt of row.alternate_spellings || []) {
        for (const tok of tokenizeNormalized(alt)) {
          addVocabAgg(vocabMap, tok, "word", row.id, docIdsPerKey, 2, true);
        }
      }

      // Words from title + lyrics (Devanagari & Roman)
      const hiTokens = tokenizeAllOccurrences(
        `${row.title} ${row.first_line} ${row.full_lyrics_text}`
      );
      const romanTokens = tokenizeAllOccurrences(
        `${row.roman_title} ${row.full_roman_lyrics_text}`
      );

      for (const tok of hiTokens) {
        addVocabAgg(vocabMap, tok, "word", row.id, docIdsPerKey, 1, false);
      }
      for (const tok of romanTokens) {
        addVocabAgg(vocabMap, tok, "word", row.id, docIdsPerKey, 1, false);
      }

      // Meaningful 2-word phrases from title + first_line + roman_title
      const titleHiBigrams = extractBigrams(tokenizeNormalized(`${row.title} ${row.first_line}`));
      for (const bg of titleHiBigrams) {
        addVocabAgg(vocabMap, bg, "phrase", row.id, docIdsPerKey, 2, false);
      }
      const titleRomanBigrams = extractBigrams(tokenizeNormalized(row.roman_title));
      for (const bg of titleRomanBigrams) {
        addVocabAgg(vocabMap, bg, "phrase", row.id, docIdsPerKey, 2, false);
      }

      // Also extract frequent lyric bigrams per document (capped to keep vocabulary concise & signal-rich)
      const lyricHiBigrams = extractBigrams(tokenizeNormalized(row.full_lyrics_text)).slice(0, 12);
      for (const bg of lyricHiBigrams) {
        addVocabAgg(vocabMap, bg, "phrase", row.id, docIdsPerKey, 1, false);
      }
      const lyricRomanBigrams = extractBigrams(tokenizeNormalized(row.full_roman_lyrics_text)).slice(0, 12);
      for (const bg of lyricRomanBigrams) {
        addVocabAgg(vocabMap, bg, "phrase", row.id, docIdsPerKey, 1, false);
      }
    }
  }

  // Filter out 1-doc single-occurrence phrases that aren't from titles, keeping vocabulary sharp
  const entries: VocabEntry[] = [];
  for (const entry of vocabMap.values()) {
    if (entry.termType === "phrase" && entry.docFreq < 2 && entry.totalFreq < 2) {
      continue;
    }
    entries.push(entry);
  }

  // Replace search_vocabulary atomically inside transaction using fast UNNEST chunks
  await client.query("BEGIN");
  try {
    await client.query("DELETE FROM search_vocabulary");

    const CHUNK = 500;
    for (let i = 0; i < entries.length; i += CHUNK) {
      const slice = entries.slice(i, i + CHUNK);
      await client.query(
        `INSERT INTO search_vocabulary (
           term, normalized_term, phonetic_term, term_type, language,
           doc_freq, total_freq, is_protected, source_bhajan_id, updated_at
         )
         SELECT * FROM UNNEST(
           $1::text[], $2::text[], $3::text[], $4::text[], $5::text[],
           $6::int[], $7::int[], $8::boolean[], $9::text[]
         ) AS t(term, normalized_term, phonetic_term, term_type, language, doc_freq, total_freq, is_protected, source_bhajan_id),
         LATERAL (SELECT now() AS updated_at) ts
         ON CONFLICT (normalized_term, term_type) DO UPDATE SET
           doc_freq = EXCLUDED.doc_freq,
           total_freq = EXCLUDED.total_freq,
           is_protected = EXCLUDED.is_protected,
           phonetic_term = EXCLUDED.phonetic_term,
           updated_at = now()`,
        [
          slice.map((e) => e.term),
          slice.map((e) => e.normalizedTerm),
          slice.map((e) => e.phoneticTerm),
          slice.map((e) => e.termType),
          slice.map((e) => e.language),
          slice.map((e) => e.docFreq),
          slice.map((e) => e.totalFreq),
          slice.map((e) => e.isProtected),
          slice.map((e) => e.sourceBhajanId),
        ]
      );
    }

    await client.query(
      `UPDATE search_corpus_stats SET vocab_size = $1, updated_at = now() WHERE id = 'global'`,
      [entries.length]
    );

    const synonymsSeeded = await seedDefaultSynonyms(client);
    await client.query("COMMIT");

    return { vocabCount: entries.length, synonymsSeeded };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  }
}
