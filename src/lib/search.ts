import type { SearchRecord } from "./types";

const DEVA_CONSONANTS: Record<string, string> = {
  क: "k", ख: "kh", ग: "g", घ: "gh", ङ: "ng",
  च: "ch", छ: "chh", ज: "j", झ: "jh", ञ: "ny",
  ट: "t", ठ: "th", ड: "d", ढ: "dh", ण: "n",
  त: "t", थ: "th", द: "d", ध: "dh", न: "n",
  प: "p", फ: "ph", ब: "b", भ: "bh", म: "m",
  य: "y", र: "r", ल: "l", व: "v",
  श: "sh", ष: "sh", स: "s", ह: "h",
  "क़": "q", "ख़": "kh", "ग़": "gh", "ज़": "z", "ड़": "r", "ढ़": "rh", "फ़": "f",
  "ॻ": "g", "ॼ": "j", "ॾ": "d", "ॿ": "b",
};

const DEVA_VOWELS: Record<string, string> = {
  अ: "a", आ: "aa", इ: "i", ई: "ee", उ: "u", ऊ: "oo",
  ऋ: "ri", ॠ: "ri", ए: "e", ऐ: "ai", ओ: "o", औ: "au", ऑ: "o", ऍ: "e",
  अं: "an", अँ: "an", अः: "ah", ॐ: "om",
};

const DEVA_MATRAS: Record<string, string> = {
  "ा": "aa", "ि": "i", "ी": "ee", "ु": "u", "ू": "oo",
  "ृ": "ri", "ॄ": "ri", "े": "e", "ै": "ai", "ो": "o", "ौ": "au", "ॉ": "aa", "ॅ": "e",
};

/**
 * Phonetic Devanagari to Roman transliteration with conjunct & schwa handling.
 */
export function devanagariToPhonetic(text: string): string {
  if (!text) return "";
  const cleaned = text.replace(/[\u200c\u200d\ufeff\u00ad\u0951\u0952]/g, "");
  const words = cleaned.split(/(\s+|[^\u0900-\u097F]+)/);

  return words
    .map((chunk) => {
      if (!/[\u0900-\u097F]/.test(chunk)) return chunk;
      let out = "";
      const len = chunk.length;
      for (let i = 0; i < len; i++) {
        const ch = chunk[i];
        if (ch === "ऽ") continue;

        // Handle ज्ञ (ज + ् + ञ) -> gy
        if (i + 2 < len && chunk[i] === "ज" && chunk[i + 1] === "्" && chunk[i + 2] === "ञ") {
          const next = i + 3 < len ? chunk[i + 3] : null;
          if (next && DEVA_MATRAS[next]) {
            out += "gy" + DEVA_MATRAS[next];
            i += 3;
          } else {
            out += "gya";
            i += 2;
          }
          continue;
        }

        if (DEVA_VOWELS[ch]) {
          out += DEVA_VOWELS[ch];
        } else if (i + 1 < len && chunk[i + 1] === "़" && DEVA_CONSONANTS[ch + "़"]) {
          const cons = DEVA_CONSONANTS[ch + "़"];
          const next = i + 2 < len ? chunk[i + 2] : null;
          if (next === "्") {
            out += cons;
            i += 2;
          } else if (next && DEVA_MATRAS[next]) {
            out += cons + DEVA_MATRAS[next];
            i += 2;
          } else {
            out += i + 2 === len ? cons : cons + "a";
            i += 1;
          }
        } else if (DEVA_CONSONANTS[ch]) {
          const next = i + 1 < len ? chunk[i + 1] : null;
          if (next === "्") {
            out += DEVA_CONSONANTS[ch];
            i++;
          } else if (next && DEVA_MATRAS[next]) {
            out += DEVA_CONSONANTS[ch] + DEVA_MATRAS[next];
            i++;
          } else {
            out += i === len - 1 ? DEVA_CONSONANTS[ch] : DEVA_CONSONANTS[ch] + "a";
          }
        } else if (DEVA_MATRAS[ch]) {
          out += DEVA_MATRAS[ch];
        } else if (ch === "ं" || ch === "ँ") {
          out += "n";
        } else if (ch === "ः") {
          out += "h";
        }
      }
      return out;
    })
    .join("");
}

/**
 * Normalizes text for cross-script & spelling-tolerant search.
 */
export function normalizePhonetic(text: string): string {
  if (!text) return "";

  let t = text;
  if (/[\u0900-\u097F]/.test(t)) {
    t = devanagariToPhonetic(t);
  }

  t = t.normalize("NFKD").toLowerCase();
  t = t.replace(/[^a-z0-9\s]/g, " ");

  const tokens = t.split(/\s+/).filter(Boolean);
  const normalizedTokens = tokens.map((word) => {
    let w = word;

    // Specific word synonyms / roots (Sindhi & Hindi Bhajan vocabulary)
    if (/^(maine|mainne|mene|menne)$/.test(w)) return "maine";
    if (/^(tumne|tumane)$/.test(w)) return "tumne";
    if (/^(hamne|humne|humane)$/.test(w)) return "hamne";
    if (/^(kyon|kyun|kyu|kyoon)$/.test(w)) return "kyon";
    if (/^(nahin|nahi|naahin|nahiin)$/.test(w)) return "nahin";
    if (/^(mai|main|me|mein|men|maen|mei)$/.test(w)) return "mai";
    if (/^(tu|tun|toon|too)$/.test(w)) return "tu";
    if (/^(hun|hoon|hu|hoo)$/.test(w)) return "hun";
    if (/^(hai|he|hain|hen)$/.test(w)) return "hai";
    if (/^(yah|yeh|ye)$/.test(w)) return "ya";
    if (/^(vah|voh|woh|wo|vo)$/.test(w)) return "va";
    if (/^(satnam|satnaam|satanam|satnaama)$/.test(w)) return "satnam";
    if (/^(satguru|sadguru|sataguru|satgur|sadgur)$/.test(w)) return "satguru";
    if (/^(dayal|dayalu|dayala|dayaa|dayaalaa)$/.test(w)) return "dayal";
    if (/^(guru|guroo|gurudev)$/.test(w)) return "guru";
    if (/^(swami|svaami|swamee|svami)$/.test(w)) return "svami";
    if (/^(teunram|teuram|teunraam|teun|teu|teoon)$/.test(w)) return "teun";
    if (/^(hari|haree|hare)$/.test(w)) return "hari";
    if (/^(bhajan|bhajana|bhajanu|bhajans)$/.test(w)) return "bhajan";
    if (/^(raag|rag|raaga)$/.test(w)) return "raag";
    if (/^(jnyaan|gyan|gyaan|giyan|gyani|gyaani)$/.test(w)) return "gyan";
    if (/^(dhyaan|dhyan|dhyaanaa)$/.test(w)) return "dyan";
    if (/^(prabhu|parbhu)$/.test(w)) return "prabhu";
    if (/^(sant|santo|santon|saadho|sadho|sadhu|saadhu)$/.test(w)) return "sant";
    if (/^(naam|nam|naamu)$/.test(w)) return "nam";
    if (/^(paap|paapu|paapon)$/.test(w)) return "pap";
    if (/^(charan|charnan|charnau|charnon|charno)$/.test(w)) return "caran";
    if (/^(kripa|kripaa|krupa|krupaa|kirpa)$/.test(w)) return "kripa";
    if (/^(amrit|amrut|amruth)$/.test(w)) return "amrit";
    if (/^(sumiran|sumran|simran|smaran|sumar)$/.test(w)) return "sumran";
    if (/^(darshan|darashan|daras)$/.test(w)) return "darsan";
    if (/^(sharan|sharni|sharnaa|sharanam)$/.test(w)) return "saran";

    // Handle older 'jnya' spelling -> 'gya'
    w = w.replace(/jnya/g, "gya");
    w = w.replace(/jny/g, "gy");
    w = w.replace(/x/g, "ks");

    // General phonetic vowel collapsing
    w = w.replace(/aa+/g, "a");
    w = w.replace(/ee+|ii+/g, "i");
    w = w.replace(/oo+|uu+/g, "u");
    w = w.replace(/ai+|ay+|ei+|ey+/g, "e");
    w = w.replace(/au+|ou+/g, "o");
    // Common Hinglish e/a before h (kehte/kahte, rehte/rahte, pehchan/pahichan, sehaj/sahaj)
    w = w.replace(/^([krsmp])eh/, "$1ah");
    w = w.replace(/^peh/, "pah");

    // Consonant collapses
    w = w.replace(/w/g, "v");
    w = w.replace(/sh/g, "s");
    w = w.replace(/z/g, "j");
    w = w.replace(/chh/g, "c");
    w = w.replace(/ch/g, "c");
    w = w.replace(/kh/g, "k");
    w = w.replace(/gh/g, "g");
    w = w.replace(/th/g, "t");
    w = w.replace(/dh/g, "d");
    w = w.replace(/bh/g, "b");
    w = w.replace(/ph/g, "f");
    w = w.replace(/q/g, "k");
    w = w.replace(/rh/g, "r");

    // Collapse geminate / doubled consonants (mann -> man, chitt -> cit, siddh -> sid, uttam -> utam)
    w = w.replace(/([a-z])\1+/g, "$1");

    // Trailing nasal removal
    if (w.length > 3 && (w.endsWith("n") || w.endsWith("m"))) {
      w = w.slice(0, -1);
    }

    return w;
  });

  return normalizedTokens.join(" ");
}

/**
 * Broad pronunciation-equivalent key ("same sound" across dialect & spelling variants):
 * - Schwa-insensitive internal short vowels removed (bhagavaan <-> bhagvaan <-> bhagwan)
 * - Dialect equivalences: b <-> v (vaani <-> baani, vichaar <-> bichaar),
 *   y <-> j (yog <-> jog, yug <-> jug, yam <-> jam),
 *   r <-> d for retroflex ड़/ढ़ (chhor <-> chhod, parho <-> padho, baraa <-> bada),
 *   m <-> n for anusvara (ahamkar <-> ahankar),
 *   av/au/ao vowel-glide equivalence (aavo <-> aao, hoy <-> hove).
 */
export function toBroadPronunciationKey(phoneticToken: string): string {
  if (!phoneticToken) return "";
  let t = phoneticToken
    .replace(/([bcdfghjklmnpqrstvwxyz])m(?=[bcdfghjklmnpqrstvwxyz])/g, "$1n")
    .replace(/v/g, "b")
    .replace(/^y/, "j")
    .replace(/d/g, "r")
    .replace(/avo$/g, "ao")
    .replace(/eve$/g, "e");

  if (t.length <= 2) return t;
  const first = t[0];
  const rest = t
    .slice(1)
    .replace(/[aiu]/g, "")
    .replace(/(.)\1+/g, "$1");
  return first + rest;
}

/**
 * Strict schwa-insensitive skeleton (keeps b/v, y/j, d/r distinct for higher confidence).
 */
export function toPhoneticSkeletonToken(phoneticToken: string): string {
  if (!phoneticToken) return "";
  let t = phoneticToken
    .replace(/([bcdfghjklmnpqrstvwxyz])m(?=[bcdfghjklmnpqrstvwxyz])/g, "$1n")
    .replace(/avo$/g, "ao")
    .replace(/eve$/g, "e");
  if (t.length <= 2) return t;
  const first = t[0];
  const rest = t
    .slice(1)
    .replace(/[aiu]/g, "")
    .replace(/(.)\1+/g, "$1");
  return first + rest;
}

/**
 * Fast 1-edit-distance check for minor spelling typos on tokens >= 5 chars.
 */
export function isWithinEditDistance1(a: string, b: string): boolean {
  if (a === b) return true;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > 1) return false;

  let i = 0;
  let j = 0;
  let diffs = 0;
  while (i < la && j < lb) {
    if (a[i] === b[j]) {
      i++;
      j++;
    } else {
      diffs++;
      if (diffs > 1) return false;
      if (la > lb) {
        i++;
      } else if (lb > la) {
        j++;
      } else {
        i++;
        j++;
      }
    }
  }
  if (i < la || j < lb) diffs++;
  return diffs <= 1;
}

export function normalizeSearchText(text: string): string {
  if (!text) return "";
  return text
    .normalize("NFC")
    .toLowerCase()
    .replace(/[\u200c\u200d\ufeff\u00ad\u0951\u0952]/g, "")
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export interface FilterState {
  query: string;
  categories: string[];
  tags: string[];
  bookId?: string;
  script: "all" | "hindi" | "roman" | "both";
  sortBy: "relevance" | "title" | "order";
}

export interface SearchResultItem {
  record: SearchRecord;
  score: number;
}

interface PreparedRecord {
  normTitle: string;
  normRomanTitle: string;
  normFirstLine: string;
  normAliases: string[];
  normTags: string[];
  normFullLyrics: string;
  pTitle: string;
  pRomanTitle: string;
  pFirstLine: string;
  pLyrics: string;
  pSpacelessAll: string;
  pTagString: string;
  allPhoneticWords: string[];
  allPhoneticWordSet: Set<string>;
  allSkeletonWords: Set<string>;
  allBroadPronWords: Set<string>;
}

const preparedCache = new WeakMap<SearchRecord, PreparedRecord>();

const BOILERPLATE_TAGS = new Set([
  "shri-amarapur-vaani",
  "sadguru-swami-teunram",
  "bhajan",
]);

function getPrepared(record: SearchRecord): PreparedRecord {
  const cached = preparedCache.get(record);
  if (cached) return cached;

  const normTitle = normalizeSearchText(record.title);
  const normRomanTitle = normalizeSearchText(record.romanTitle);
  const normFirstLine = normalizeSearchText(record.firstLine);
  const normAliases = (record.alternateSpellings || []).map((a) => normalizeSearchText(a));
  const specificTags = (record.tags || []).filter((t) => !BOILERPLATE_TAGS.has(t));
  const normTags = specificTags.map((t) => normalizeSearchText(t));
  const fullLyrics = `${record.fullLyricsText || ""} ${record.fullRomanLyricsText || ""} ${record.normalizedLyricsSnippet || ""} ${normAliases.join(" ")}`;
  const normFullLyrics = normalizeSearchText(fullLyrics);

  const pTitle = normalizePhonetic(record.title);
  const pRomanTitle = normalizePhonetic(record.romanTitle);
  const pFirstLine = normalizePhonetic(record.firstLine);
  const pLyrics = normalizePhonetic(fullLyrics);
  const pSpacelessAll = `${pTitle} ${pRomanTitle} ${pFirstLine} ${pLyrics}`.replace(/\s+/g, "");
  const pTagString = normTags.map((t) => normalizePhonetic(t)).join(" ");

  const allPhoneticWords = Array.from(
    new Set(
      `${pTitle} ${pRomanTitle} ${pFirstLine} ${pLyrics}`
        .split(" ")
        .filter((w) => w.length >= 2)
    )
  );
  const allPhoneticWordSet = new Set(allPhoneticWords);
  const allSkeletonWords = new Set(allPhoneticWords.map(toPhoneticSkeletonToken));
  const allBroadPronWords = new Set(allPhoneticWords.map(toBroadPronunciationKey));

  const prepared: PreparedRecord = {
    normTitle,
    normRomanTitle,
    normFirstLine,
    normAliases,
    normTags,
    normFullLyrics,
    pTitle,
    pRomanTitle,
    pFirstLine,
    pLyrics,
    pSpacelessAll,
    pTagString,
    allPhoneticWords,
    allPhoneticWordSet,
    allSkeletonWords,
    allBroadPronWords,
  };
  preparedCache.set(record, prepared);
  return prepared;
}

/**
 * Pre-warms phonetic & normalized search caches in small async chunks so the first keystroke never blocks typing.
 */
export function warmupSearchIndexRecords(records: SearchRecord[]): () => void {
  if (typeof window === "undefined" || records.length === 0) {
    return () => {};
  }
  let cancelled = false;
  let idx = 0;
  const CHUNK_SIZE = 100;

  const scheduleNext = () => {
    if (cancelled || idx >= records.length) return;
    const runSlice = () => {
      if (cancelled) return;
      const end = Math.min(idx + CHUNK_SIZE, records.length);
      for (; idx < end; idx++) {
        if (!preparedCache.has(records[idx])) {
          getPrepared(records[idx]);
        }
      }
      if (idx < records.length) {
        scheduleNext();
      }
    };
    const w = window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number };
    if (typeof w.requestIdleCallback === "function") {
      w.requestIdleCallback(runSlice, { timeout: 120 });
    } else {
      window.setTimeout(runSlice, 8);
    }
  };

  scheduleNext();
  return () => {
    cancelled = true;
  };
}

/**
 * Performs fast, multi-dimensional, cross-script & pronunciation-aware search over bhajans.
 */
export function filterAndRankBhajans(
  records: SearchRecord[],
  filters: FilterState
): SearchResultItem[] {
  const rawQuery = filters.query.trim();
  const normQuery = normalizeSearchText(rawQuery);
  const phoneticQuery = normalizePhonetic(rawQuery);
  const spacelessPhoneticQuery = phoneticQuery.replace(/\s+/g, "");

  const queryTokens = normQuery ? normQuery.split(" ").filter(Boolean) : [];
  const phoneticTokens = phoneticQuery ? phoneticQuery.split(" ").filter(Boolean) : [];

  const results: SearchResultItem[] = [];

  for (const record of records) {
    if (filters.bookId && filters.bookId !== "all" && record.bookId !== filters.bookId) {
      continue;
    }

    if (filters.categories.length > 0 && !filters.categories.includes(record.categoryId)) {
      continue;
    }

    if (filters.tags.length > 0) {
      const hasAnyTag = filters.tags.some((t) => record.tags.includes(t));
      if (!hasAnyTag) {
        continue;
      }
    }

    if (filters.script === "hindi" && !record.hasHindi) continue;
    if (filters.script === "roman" && !record.hasRoman) continue;
    if (filters.script === "both" && (!record.hasHindi || !record.hasRoman)) continue;

    let score = 0;

    if (queryTokens.length > 0 || phoneticTokens.length > 0) {
      const p = getPrepared(record);

      // Exact & title phrase matches
      if (
        p.normTitle === normQuery ||
        p.normRomanTitle === normQuery ||
        p.pTitle === phoneticQuery ||
        p.pRomanTitle === phoneticQuery
      ) {
        score += 1000;
      } else if (
        p.normTitle.includes(normQuery) ||
        p.normRomanTitle.includes(normQuery) ||
        p.pTitle.includes(phoneticQuery) ||
        p.pRomanTitle.includes(phoneticQuery)
      ) {
        score += 500;
      }

      // First line phrase match
      if (p.normFirstLine.includes(normQuery) || p.pFirstLine.includes(phoneticQuery)) {
        score += 300;
      }

      // Aliases phrase match
      if (p.normAliases.some((a) => a.includes(normQuery) || normalizePhonetic(a).includes(phoneticQuery))) {
        score += 250;
      }

      // Whole phrase in lyrics
      if (p.normFullLyrics.includes(normQuery) || p.pLyrics.includes(phoneticQuery)) {
        score += 200;
      } else if (spacelessPhoneticQuery.length >= 5 && p.pSpacelessAll.includes(spacelessPhoneticQuery)) {
        // Compound / split-word equivalence (e.g. "harinaam" <-> "hari naam", "bhavsaagar" <-> "bhav saagar")
        score += 160;
      }

      // Tags match (only specific tags, skip global book-wide tags)
      if (p.normTags.some((t) => t.includes(normQuery)) || (phoneticQuery.length >= 3 && p.pTagString.includes(phoneticQuery))) {
        score += 150;
      }

      // Direct token matches (avoid raw substring collisions on short <=3-char particles like "tu" in "satguru")
      let matchedDistinctCount = 0;
      let matchedContentCount = 0;
      for (const token of queryTokens) {
        let matched = false;
        if (token.length >= 4) {
          if (p.normTitle.includes(token) || p.normRomanTitle.includes(token)) { score += 60; matched = true; }
          if (p.normFirstLine.includes(token)) { score += 40; matched = true; }
          if (p.normAliases.some((a) => a.includes(token))) { score += 45; matched = true; }
          if (p.normFullLyrics.includes(token)) { score += 20; matched = true; }
        } else {
          const pTok = normalizePhonetic(token);
          if (pTok && p.allPhoneticWordSet.has(pTok)) { score += 25; matched = true; }
        }
        if (matched) {
          matchedDistinctCount += 1;
          if (token.length >= 4) matchedContentCount += 1;
        }
      }

      for (const pToken of phoneticTokens) {
        let tokenMatched = false;
        // Exact whole-word bonus so "ram" ranks above "vishraam"
        if (p.allPhoneticWordSet.has(pToken)) {
          score += pToken.length >= 4 ? 55 : 20;
          tokenMatched = true;
        }
        if (pToken.length >= 4 && p.pTitle.includes(pToken)) {
          score += 60;
          tokenMatched = true;
        } else if (pToken.length >= 4 && p.pRomanTitle.includes(pToken)) {
          score += 60;
          tokenMatched = true;
        }
        if (pToken.length >= 4 && p.pFirstLine.includes(pToken)) {
          score += 40;
          tokenMatched = true;
        }
        if (pToken.length >= 4 && p.pLyrics.includes(pToken)) {
          score += 20;
          tokenMatched = true;
        }

        // Pronunciation & "milte-julte" fallbacks
        if (!tokenMatched && pToken.length >= 3) {
          const skel = toPhoneticSkeletonToken(pToken);
          const broad = toBroadPronunciationKey(pToken);
          if (skel.length >= 2 && p.allSkeletonWords.has(skel)) {
            score += 18;
            tokenMatched = true;
          } else if (broad.length >= 2 && p.allBroadPronWords.has(broad)) {
            // Dialect / same-pronunciation variants (b<->v, y<->j, r<->d, aao<->aavo)
            score += 12;
            tokenMatched = true;
          } else if (pToken.length >= 5) {
            for (const cand of p.allPhoneticWords) {
              if (cand.length >= 4 && isWithinEditDistance1(pToken, cand)) {
                score += 10;
                tokenMatched = true;
                break;
              }
            }
          }
          if (tokenMatched && pToken.length >= 4) {
            matchedContentCount += 1;
          }
        }
      }

      if (queryTokens.length >= 2) {
        score += matchedDistinctCount * matchedDistinctCount * 220 + matchedContentCount * 350;
        const hasContentQueryTokens = queryTokens.some((t) => t.length >= 4);
        // Prevent single short particle ("tu", "ka", "me") from flooding multi-word queries
        if (hasContentQueryTokens && matchedContentCount === 0 && score < 120) {
          score = 0;
        }
      }

      if (score === 0) {
        continue;
      }
    }

    results.push({ record, score });
  }

  results.sort((a, b) => {
    if (filters.sortBy === "title") {
      return a.record.romanTitle.localeCompare(b.record.romanTitle);
    }
    if (filters.sortBy === "order") {
      return a.record.displayOrder - b.record.displayOrder;
    }
    if (filters.query && b.score !== a.score) {
      return b.score - a.score;
    }
    return a.record.displayOrder - b.record.displayOrder;
  });

  return results;
}

/**
 * Extracts a matching snippet line from bhajan lyrics for query preview
 */
export function findMatchingSnippet(record: SearchRecord, query: string): string | null {
  if (!query || query.trim().length === 0) return null;
  const normQuery = normalizeSearchText(query);
  const pQuery = normalizePhonetic(query);
  const spacelessPQuery = pQuery.replace(/\s+/g, "");

  const combined = `${record.fullLyricsText || ""}\n${record.fullRomanLyricsText || ""}\n${record.firstLine || ""}\n${(record.alternateSpellings || []).join("\n")}`;
  const lines = combined.split(/[\n\r]+/);

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const nLine = normalizeSearchText(trimmed);
    const pLine = normalizePhonetic(trimmed);
    if (
      nLine.includes(normQuery) ||
      pLine.includes(pQuery) ||
      (spacelessPQuery.length >= 5 && pLine.replace(/\s+/g, "").includes(spacelessPQuery))
    ) {
      return trimmed;
    }
  }

  const tokens = pQuery.split(" ").filter((t) => t.length >= 2);
  for (const token of tokens) {
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      if (normalizePhonetic(trimmed).includes(token)) {
        return trimmed;
      }
    }
  }

  for (const token of tokens) {
    if (token.length < 3) continue;
    const skel = toPhoneticSkeletonToken(token);
    const broad = toBroadPronunciationKey(token);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const lineWords = normalizePhonetic(trimmed).split(" ");
      if (
        lineWords.some(
          (w) =>
            toPhoneticSkeletonToken(w) === skel ||
            toBroadPronunciationKey(w) === broad ||
            (token.length >= 5 && isWithinEditDistance1(token, w))
        )
      ) {
        return trimmed;
      }
    }
  }

  return null;
}
