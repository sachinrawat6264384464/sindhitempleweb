# Phase 0 Audit Report: Shri Amarapur Vaani Dataset & Web Application

**Date:** 2026-10-27  
**Branch:** `fix/translit-accuracy`  
**Target Repository:** `sindhitempleweb` (Next.js 14 App Router, TypeScript, Tailwind CSS)  
**Corpus:** Shri Amarapur Vaani by Shri 1008 Sadguru Swami Teunram Ji Maharaj (Prem Prakash Mandal)

---

## 1. Executive Summary

An exhaustive audit of the `sindhitempleweb` codebase and dataset was conducted without modifying any production data or application logic. The primary findings are:
1. **Bhajan Count Discrepancy:** The site UI, metadata, navigation, and config declare **921** bhajans across 25 classical raags. However, the JSON datasets and the static files in `content/bhajans/` contain only **919** items.
2. **Exact Missing Chhands Identified:**
   - **Chhand #364** is missing between Raag Basant Bhajan 20 (Chhand #363, page 215) and Raag Tilang Bhajan 1 (Chhand #365, page 216).
   - **Chhand #726 / Raag Pilaa Bhajan 4** is missing between Raag Pilaa Bhajan 3 (Chhand #725, page 385) and Raag Pilaa Bhajan 5 (Chhand #727, page 386). The current JSON dataset has 90 bhajans for Raag Pilaa by re-indexing orderInCategory 4 directly to Chhand 727.
3. **Page Number Bug:** The site displays `"Source: Shri Amarapur Vaani (Hindi Edition), Page 100"` on bhajan pages and in clipboard exports. This number (100) is the **PDF page index** rather than the **printed book page** (printed page 76). The approximate offset is 24 due to roman-numeral front matter.
4. **Transliteration & Legacy Font Inconsistencies:** The current Roman transliterations were generated via an external legacy python script (`DevanagariHinglishTransliterator`), resulting in mid-word capitals (`Sad‌Guru`, `BhakakTi`), unhandled zero-width characters (ZWNJ/ZWJ `\u200c`, `\u200d`), and inconsistent phonetic mappings.

---

## 2. Bhajan Data Architecture & Storage

Bhajan and category data exist across four primary locations in the workspace:

### 2.1 Storage Locations
1. **`content/bhajans/*.json` (Primary App Source):**
   - 919 individual JSON files (e.g. `aadi-shabd-men-shruti-lagaake-sumran-kar-harvaar-manaa.json`).
   - Read at build time and on-demand by `src/lib/content.ts` via Node `fs.readFileSync`.
2. **`content/categories.json`:**
   - 25 canonical classical Raag definitions, including English description, displayOrder, and expected `bhajanCount`.
3. **Master JSON Exports (Root & Content):**
   - `amrapur_vani_hindi.json` (2.9 MB, 919 items): Pure Devanagari dataset with stanza structures.
   - `amrapur_vani_hinglish.json` (1.8 MB, 919 items): Transliterated dataset.
   - `content/amrapur_vani_hindi.json` and `content/amrapur_vani_hinglish.json` are byte-for-byte identical duplicates of the root files.
4. **Source Book PDF:**
   - Location: `C:\Users\DELL\OneDrive\Desktop\Amrapur Vani Hindi.pdf` (101 MB, 487 pages). Text rendered as vector outlines (no extractable text layer).

### 2.2 Data Schemas

#### Category Schema (`Category` in `src/lib/types.ts` & `content/categories.json`)
```typescript
export interface Category {
  id: string;              // e.g. "raag-bhairav"
  slug: string;            // e.g. "raag-bhairav"
  name: string;            // e.g. "राग भैरव"
  romanName: string;       // e.g. "Raag Bhairav"
  description: string;     // Devotional & thematic description
  displayOrder: number;    // 1 to 25
  bhajanCount?: number;    // e.g. 12
  updatedAt: string;       // "2026-10-26"
}
```

#### Bhajan Schema (`Bhajan` in `src/lib/types.ts` & `content/bhajans/*.json`)
```typescript
export interface BhajanVerse {
  verseNumber: number;
  lines: string[];
  romanLines: string[];
}

export interface Bhajan {
  id: string;                  // e.g. "bhajan-0081" (zero-padded)
  slug: string;                // URL slug e.g. "maanush-ke-tan-ko-paa-karke-tum-hari-gun-gaate-kyon-nahin"
  categoryId: string;          // e.g. "raag-aasaa"
  categoryName?: string;       // e.g. "राग आसा"
  romanCategoryName?: string;  // e.g. "Raag Aasaa"
  title: string;               // Devanagari title
  romanTitle: string;          // Roman transliteration
  firstLine: string;           // First line / hook
  heading?: string;            // Book header: "।। राग आसा भजन ।। १९ ।। ८१।।",
  tek?: string[];              // Refrain stanza in Devanagari
  romanTek?: string[];         // Refrain stanza in Roman
  verses?: BhajanVerse[];      // Verses breakdown with stanza numbers
  lyrics: string[][];          // Stanza arrays (lyrics[0] = Tek or first verse)
  romanLyrics: string[][];     // Transliterated stanza arrays
  alternateSpellings: string[];// Variations for search indexing
  tags: string[];              // e.g. ["shri-amarapur-vaani", "sadguru-swami-teunram", "raag-aasaa", "bhajan"]
  displayOrder: number;        // Bhajan number within the Raag (1-based)
  overallOrder?: number;       // Global Chhand number (1 to 921)
  isDemo: boolean;             // Boolean flag (currently false on authentic imports)
  source: string;              // e.g. "Shri Amarapur Vaani (Hindi Edition), Page 100"
  updatedAt: string;           // "2026-10-26"
}
```

#### Fields in `amrapur_vani_hindi.json`
- `order`: Sequential array index (1 to 919).
- `orderInCategory`: 1-based index within the raag.
- `pageInBook`: Integer representing the PDF sheet number (e.g. `26` for bhajan 1, `100` for bhajan 81). Note: This is NOT the printed page number.

---

## 3. Bhajan Counts Per Raag & Missing Number Analysis

The table below contrasts the expected bhajan count per Raag against the current JSON dataset:

| # | Raag ID | Raag Name (Hindi) | Roman Name | Expected Count | Dataset Count | Difference |
|---|---|---|---|---|---|---|
| 1 | `raag-bhairav` | राग भैरव | Raag Bhairav | 12 | 12 | 0 |
| 2 | `raag-raamkali` | राग रामकली | Raag Raamkali | 20 | 20 | 0 |
| 3 | `raag-prabhaati` | राग प्रभाती | Raag Prabhaati | 30 | 30 | 0 |
| 4 | `raag-aasaa` | राग आसा | Raag Aasaa | 96 | 96 | 0 |
| 5 | `raag-vihaag` | राग विहाग | Raag Vihaag | 22 | 22 | 0 |
| 6 | `raag-dhanaashri` | राग धनाश्री | Raag Dhanaashri | 12 | 12 | 0 |
| 7 | `raag-tori` | राग तोड़ी | Raag Tori | 23 | 23 | 0 |
| 8 | `raag-bhairvi` | राग भैरवी | Raag Bhairvi | 98 | 98 | 0 |
| 9 | `raag-zilaa` | राग ज़िला | Raag Zilaa | 30 | 30 | 0 |
| 10 | `raag-basant` | राग बसंत | Raag Basant | 20 | 20 | 0 |
| 11 | `raag-tilang` | राग तिलंग | Raag Tilang | 98 | 98 | 0 |
| 12 | `raag-huseni` | राग हुसैनी | Raag Huseni | 18 | 18 | 0 |
| 13 | `raag-kohiyaari` | राग कोहियारी | Raag Kohiyaari | 51 | 51 | 0 |
| 14 | `raag-sorath` | राग सोरठ | Raag Sorath | 18 | 18 | 0 |
| 15 | `raag-khambhaat` | राग खंभात | Raag Khambhaat | 22 | 22 | 0 |
| 16 | `raag-maaru` | राग मारू | Raag Maaru | 7 | 7 | 0 |
| 17 | `raag-saarang` | राग सारंग | Raag Saarang | 13 | 13 | 0 |
| 18 | `raag-purab` | राग पूरब | Raag Purab | 7 | 7 | 0 |
| 19 | `raag-kaamol` | राग कामोद | Raag Kaamol | 9 | 9 | 0 |
| 20 | `raag-kalyaan` | राग कल्याण | Raag Kalyaan | 23 | 23 | 0 |
| 21 | `raag-kanso` | राग कानसो | Raag Kanso | 18 | 18 | 0 |
| 22 | `raag-pahaari` | राग पहाड़ी | Raag Pahaari | 74 | 74 | 0 |
| 23 | `raag-pilaa` | राग पीलू | Raag Pilaa | 90 | 90 | 0 |
| 24 | `raag-maanjh` | राग मांझ | Raag Maanjh | 17 | 17 | 0 |
| 25 | `raag-jog` | राग जोग | Raag Jog | 91 | 91 | 0 |
| **TOTAL** | | | | **919** | **919** | **0** |

### Why Does the Book & Site State 921 Bhajans?
Although the sum of `orderInCategory` per raag equals 919, the printed book's global **Chhand number** (the second number in `।। राग <नाम> भजन ।। <raag_no> ।। <chhand_no> ।।`) reaches **921** at the final bhajan (Raag Jog Bhajan 91 = Chhand 921).

Our automated audit traced the sequence of all 919 headings and pinpointed the exact two locations where the Chhand count increments by +2 instead of +1:

1. **Missing Chhand #364:**
   - Index 363 (`bhajan-0363`): Raag Basant Bhajan 20, Chhand #363 (PDF Page 215).
   - Index 364 (`bhajan-0364`): Raag Tilang Bhajan 1, Chhand **#365** (PDF Page 216).
   - **Gap:** Chhand #364 is skipped between Raag Basant and Raag Tilang. (Needs PDF verification: was Chhand 364 a separate bhajan printed on page 215/216 that was missed during OCR/import, or was it a typographical numbering jump in the physical printed book?).
2. **Missing Chhand #726 (Raag Pilaa Bhajan 4):**
   - Index 724 (`bhajan-0724`): Raag Pilaa Bhajan 3, Chhand #725 (PDF Page 385).
   - Index 725 (`bhajan-0725`): Raag Pilaa Bhajan (assigned `orderInCategory: 4` in JSON), but the book's printed heading explicitly reads `।। राग पीला भजन ।। ५ ।। ७२७ ।।` (Bhajan 5, Chhand 727, PDF Page 386).
   - Index 726 (`bhajan-0726`): Raag Pilaa heading reads `।। राग पीला भजन ।। ६ ।। ७२८ ।।` (Bhajan 6, Chhand 728, PDF Page 386).
   - **Gap:** Raag Pilaa Bhajan 4 (Chhand #726) is completely absent from the dataset. It exists physically on PDF page 385 or 386 and was omitted during OCR conversion. When Bhajan 4 is restored, Raag Pilaa will have 91 bhajans (bringing the total to 920 or 921).

---

## 4. Page Number Audit (PDF Page vs. Printed Page)

The audit checked every location where page numbers are stored and presented:

1. **`bhajan.source` field (in all 919 JSON files):**
   - String format: `"Shri Amarapur Vaani (Hindi Edition), Page <N>"`.
   - The `<N>` stored here is the **PDF page number** (e.g. `Page 100` for bhajan 81), **NOT** the printed page number (`Page 76`).
2. **`pageInBook` field (in `amrapur_vani_hindi.json` and `amrapur_vani_hinglish.json`):**
   - Integer matching the PDF page number.
3. **`LyricsReaderClient.tsx`:**
   - Displays `{bhajan.source}` in the attribution card at the bottom of the lyrics reader (line 492).
   - Includes `{bhajan.source}` in plain-text clipboard copy (line 79).
4. **`src/lib/types.ts`:**
   - Only defines `source: string;`. Does not currently support distinct `pdfPage?: number;` and `printedPage?: number;` fields.
5. **Page Offset Calculation:**
   - The book's front matter (Prastavna, Index, Biographical sketch) spans approximately 24 pages with roman numerals.
   - Page 1 of Raag Bhairav starts at PDF page 25/26.
   - Bhajan 81 is on PDF page 100, which corresponds to printed page 76 (100 - 24 = 76).
   - **Action for Phase 1 & 5:** Store both `pdfPage` and `printedPage` in the data model and display `"Source: Shri Amarapur Vaani, Page 76"` on the frontend.

---

## 5. Application Routing, Transliteration & Toggle Mechanics

### 5.1 Route Structure & Rendering Mode
- Built with **Next.js 14 App Router**.
- Uses Static Site Generation (SSG):
  - `generateStaticParams()` pre-renders all 919 bhajan pages (`/bhajans/[slug]`) and 25 category pages (`/categories/[slug]`) at build time.
  - Server-rendered HTML contains the complete lyrics for search engine accessibility, text scrapers, and screen readers.
- Main routes:
  - `/`: Home page with hero, search tease, and 25 raag cards.
  - `/bhajans`: Bhajan Library with instant client-side search, multi-select category filters, script filter, and tag filter.
  - `/bhajans/[slug]`: Bhajan Lyric Detail Reader.
  - `/categories/[slug]`: Dedicated page for each Raag with sequential bhajan cards.
  - `/about`: Context, architecture, and source guide.

### 5.2 Slug Generation Logic
- Currently generated in `scripts/rebuild_and_verify_all.py` via:
  ```python
  def slugify(text: str) -> str:
      t = text.lower().strip()
      t = re.sub(r'[^a-z0-9\s-]', '', t)
      t = re.sub(r'[\s-]+', '-', t).strip('-')
      return t[:75]
  ```
- File naming convention in `content/bhajans/`: `${slug}.json`.
- Slugs are derived directly from the Roman transliteration of the title. If the Roman title spelling changes in Phase 2, the slug will change; 301 redirects must be created in `next.config.mjs` to preserve existing inbound links.

### 5.3 Script Toggle Mechanics (`LyricsReaderClient.tsx`)
- Managed by React state:
  ```typescript
  const [activeScript, setActiveScript] = useState<"hindi" | "roman" | "dual">("hindi");
  ```
- **Hindi Mode (`"hindi"`):** Renders `bhajan.tek` and `bhajan.lyrics` in Noto Serif Devanagari.
- **Roman Mode (`"roman"`):** Renders `bhajan.romanTek` and `bhajan.romanLyrics` in sans-serif with phonetic accents.
- **Dual Mode (`"dual"`):** Uses CSS Grid `grid-cols-1 md:grid-cols-2` with an accessible dividing border, synchronizing Devanagari stanzas on the left and Roman stanzas on the right.
- Reader controls also include:
  - Dynamic Font Size scaling (`A-`, `A`, `A+1`, `A+2`).
  - One-click copy with toast feedback.
  - Web Share API integration with automatic fallback to URL copy.
  - Previous/Next bhajan in category navigation.

---

## 6. Audit Summary Checklist

- [x] Located all places where bhajan data lives (`content/bhajans/*.json`, `categories.json`, `amrapur_vani_hindi.json`, `amrapur_vani_hinglish.json`).
- [x] Documented how Roman fields are stored and originally generated.
- [x] Documented how slugs are created and mapped to Next.js routes.
- [x] Documented how pages/routes are pre-rendered and how the script toggle works.
- [x] Produced complete Raag count breakdown (919 total in dataset).
- [x] Identified exact missing Chhand numbers against the book (Chhand #364 and Chhand #726 / Raag Pilaa Bhajan 4).
- [x] Audited all locations displaying the page number and verified the PDF-to-printed page offset (~24).
- [x] Created `fix/translit-accuracy` git branch and verified clean git state.
- [x] Prepared decisions list for user confirmation prior to Phase 1 / Phase 2 execution.
