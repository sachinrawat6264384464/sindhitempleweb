import { query } from "./db";
import { Category, Bhajan, CategoryWithBhajans, SearchRecord, BhajanVerse } from "./types";

interface CategoryRow {
  id: string;
  book_id: string;
  slug: string;
  name: string;
  roman_name: string;
  description: string;
  display_order: number;
  bhajan_count: number;
  updated_at: string;
}

interface BhajanRow {
  id: string;
  book_id: string;
  category_id: string;
  category_name?: string;
  roman_category_name?: string;
  category_slug?: string;
  slug: string;
  title: string;
  roman_title: string;
  first_line: string;
  heading: string;
  tek: string[];
  roman_tek: string[];
  verses: BhajanVerse[];
  lyrics: string[][];
  roman_lyrics: string[][];
  alternate_spellings: string[];
  tags: string[];
  display_order: number;
  overall_order: number | null;
  bhajan_number?: number | null;
  page_number?: number | null;
  page_label?: string | null;
  is_demo: boolean;
  source: string;
  updated_at: string;
  full_lyrics_text: string;
  full_roman_lyrics_text: string;
}

function mapCategoryRow(row: CategoryRow): Category {
  return {
    id: row.id,
    bookId: row.book_id,
    slug: row.slug,
    name: row.name,
    romanName: row.roman_name,
    description: row.description,
    displayOrder: row.display_order,
    bhajanCount: row.bhajan_count ?? 0,
    updatedAt: row.updated_at,
  };
}

function mapBhajanRow(row: BhajanRow): Bhajan {
  return {
    id: row.id,
    bookId: row.book_id,
    slug: row.slug,
    categoryId: row.category_id,
    categoryName: row.category_name,
    romanCategoryName: row.roman_category_name,
    title: row.title,
    romanTitle: row.roman_title,
    firstLine: row.first_line,
    heading: row.heading,
    tek: Array.isArray(row.tek) ? row.tek : [],
    romanTek: Array.isArray(row.roman_tek) ? row.roman_tek : [],
    verses: Array.isArray(row.verses) ? row.verses : [],
    lyrics: Array.isArray(row.lyrics) ? row.lyrics : [],
    romanLyrics: Array.isArray(row.roman_lyrics) ? row.roman_lyrics : [],
    alternateSpellings: Array.isArray(row.alternate_spellings) ? row.alternate_spellings : [],
    tags: Array.isArray(row.tags) ? row.tags : [],
    displayOrder: row.display_order,
    overallOrder: row.overall_order ?? undefined,
    bhajanNumber: row.bhajan_number ?? null,
    pageNumber: row.page_number ?? null,
    pageLabel: row.page_label || "",
    isDemo: Boolean(row.is_demo),
    source: row.source,
    updatedAt: row.updated_at,
  };
}

// Short TTL cache (60s) so SSG build & ISR requests avoid redundant Neon round-trips
const CACHE_TTL_MS = 60_000;

interface BhajanCache {
  data: Bhajan[];
  bySlug: Map<string, Bhajan>;
  byCategory: Map<string, Bhajan[]>;
  searchIndex: SearchRecord[];
  expiresAt: number;
}

export interface NavCategoryItem {
  id: string;
  bookId: string;
  slug: string;
  name: string;
  romanName: string;
  bhajanCount: number;
}

let cachedCategories: { data: Category[]; nav: NavCategoryItem[]; totalBhajans: number; expiresAt: number } | null = null;
let cachedBhajans: BhajanCache | null = null;
let inflightCategories: Promise<{ data: Category[]; nav: NavCategoryItem[]; totalBhajans: number }> | null = null;
let inflightBhajans: Promise<BhajanCache> | null = null;

async function loadCategoryStore() {
  const now = Date.now();
  if (cachedCategories && cachedCategories.expiresAt > now) {
    return cachedCategories;
  }
  if (!inflightCategories) {
    inflightCategories = query<CategoryRow & Record<string, unknown>>(
      `SELECT id, book_id, slug, name, roman_name, description, display_order, bhajan_count, updated_at
       FROM categories
       ORDER BY display_order ASC`
    )
      .then((rows) => {
        const data = rows.map(mapCategoryRow);
        const nav = rows.map((r) => ({
          id: r.id,
          bookId: r.book_id,
          slug: r.slug,
          name: r.name,
          romanName: r.roman_name,
          bhajanCount: r.bhajan_count ?? 0,
        }));
        const totalBhajans = nav.reduce((sum, item) => sum + item.bhajanCount, 0);
        const store = { data, nav, totalBhajans, expiresAt: Date.now() + CACHE_TTL_MS };
        cachedCategories = store;
        inflightCategories = null;
        return store;
      })
      .catch((err) => {
        inflightCategories = null;
        throw err;
      });
  }
  return inflightCategories;
}

/**
 * Fetch all categories from Neon PostgreSQL ordered by display_order.
 */
export async function getAllCategories(): Promise<Category[]> {
  const store = await loadCategoryStore();
  return store.data;
}

/**
 * Fetch lightweight Raag categories + total bhajan count for navigation dropdowns.
 */
export async function getNavCategories(): Promise<{
  categories: NavCategoryItem[];
  totalBhajans: number;
}> {
  const store = await loadCategoryStore();
  return { categories: store.nav, totalBhajans: store.totalBhajans };
}

async function loadAllBhajanData(): Promise<BhajanCache> {
  const now = Date.now();
  if (cachedBhajans && cachedBhajans.expiresAt > now) {
    return cachedBhajans;
  }
  if (!inflightBhajans) {
    inflightBhajans = query<BhajanRow & Record<string, unknown>>(
      `SELECT b.id, b.book_id, b.category_id, c.name AS category_name, c.roman_name AS roman_category_name, c.slug AS category_slug,
              b.slug, b.title, b.roman_title, b.first_line, b.heading,
              b.tek, b.roman_tek, b.verses, b.lyrics, b.roman_lyrics,
              b.alternate_spellings, b.tags, b.display_order, b.overall_order,
              b.bhajan_number, b.page_number, b.page_label,
              b.is_demo, b.source, b.updated_at,
              b.full_lyrics_text, b.full_roman_lyrics_text
       FROM bhajans b
       JOIN categories c ON c.id = b.category_id
       ORDER BY b.book_id ASC, b.display_order ASC, b.overall_order ASC`
    )
      .then((rows) => {
        const data: Bhajan[] = [];
        const bySlug = new Map<string, Bhajan>();
        const byCategory = new Map<string, Bhajan[]>();
        const searchIndex: SearchRecord[] = [];

        for (const row of rows) {
          const bhajan = mapBhajanRow(row);
          data.push(bhajan);
          bySlug.set(bhajan.slug, bhajan);

          if (!byCategory.has(bhajan.categoryId)) {
            byCategory.set(bhajan.categoryId, []);
          }
          byCategory.get(bhajan.categoryId)!.push(bhajan);

          const fullLyricsText = row.full_lyrics_text || "";
          const fullRomanLyricsText = row.full_roman_lyrics_text || "";
          searchIndex.push({
            id: bhajan.id,
            bookId: bhajan.bookId,
            slug: bhajan.slug,
            categoryId: bhajan.categoryId,
            categoryName: row.category_name || bhajan.categoryId,
            categorySlug: row.category_slug || bhajan.categoryId,
            title: bhajan.title,
            romanTitle: bhajan.romanTitle,
            firstLine: bhajan.firstLine,
            alternateSpellings: bhajan.alternateSpellings,
            tags: bhajan.tags,
            normalizedLyricsSnippet: `${fullLyricsText} ${fullRomanLyricsText}`.replace(/\s+/g, " ").slice(0, 400),
            fullLyricsText,
            fullRomanLyricsText,
            hasHindi: bhajan.lyrics.length > 0,
            hasRoman: bhajan.romanLyrics.length > 0,
            displayOrder: bhajan.displayOrder,
            overallOrder: bhajan.overallOrder,
            bhajanNumber: bhajan.bhajanNumber ?? null,
            pageNumber: bhajan.pageNumber ?? null,
            pageLabel: bhajan.pageLabel || "",
            isDemo: bhajan.isDemo,
          });
        }

        cachedBhajans = {
          data,
          bySlug,
          byCategory,
          searchIndex,
          expiresAt: Date.now() + CACHE_TTL_MS,
        };
        inflightBhajans = null;
        return cachedBhajans;
      })
      .catch((err) => {
        inflightBhajans = null;
        throw err;
      });
  }
  return inflightBhajans;
}

/**
 * Get a single category by slug from Neon PostgreSQL.
 */
export async function getCategoryBySlug(slug: string): Promise<Category | null> {
  const categories = await getAllCategories();
  return categories.find((c) => c.slug === slug) || null;
}

/**
 * Fetch all bhajans from Neon PostgreSQL.
 */
export async function getAllBhajans(): Promise<Bhajan[]> {
  const loaded = await loadAllBhajanData();
  return loaded.data;
}

/**
 * Get a single bhajan by slug from Neon PostgreSQL.
 */
export async function getBhajanBySlug(slug: string): Promise<Bhajan | null> {
  const loaded = await loadAllBhajanData();
  return loaded.bySlug.get(slug) || null;
}

/**
 * Get all bhajans belonging to a specific category ID from Neon PostgreSQL.
 */
export async function getBhajansByCategory(categoryId: string): Promise<Bhajan[]> {
  const loaded = await loadAllBhajanData();
  return loaded.byCategory.get(categoryId) || [];
}

/**
 * Get category with its bhajans populated from Neon PostgreSQL.
 */
export async function getCategoryWithBhajans(slug: string): Promise<CategoryWithBhajans | null> {
  const category = await getCategoryBySlug(slug);
  if (!category) return null;
  const bhajans = await getBhajansByCategory(category.id);
  return {
    ...category,
    bhajans,
  };
}

/**
 * Get previous and next bhajans within the same category from Neon PostgreSQL.
 */
export async function getAdjacentBhajansInCategory(
  bhajanId: string,
  categoryId: string
): Promise<{ prev: Bhajan | null; next: Bhajan | null }> {
  const categoryBhajans = await getBhajansByCategory(categoryId);
  const currentIndex = categoryBhajans.findIndex((b) => b.id === bhajanId);

  if (currentIndex === -1) {
    return { prev: null, next: null };
  }

  const prev = currentIndex > 0 ? categoryBhajans[currentIndex - 1] : null;
  const next =
    currentIndex < categoryBhajans.length - 1 ? categoryBhajans[currentIndex + 1] : null;

  return { prev, next };
}

/**
 * Get related bhajans sharing category from Neon PostgreSQL (excluding current).
 */
export async function getRelatedBhajans(currentBhajan: Bhajan, limit: number = 3): Promise<Bhajan[]> {
  const categoryBhajans = await getBhajansByCategory(currentBhajan.categoryId);
  return categoryBhajans.filter((b) => b.id !== currentBhajan.id).slice(0, limit);
}

/**
 * Generate full search index from Neon PostgreSQL for library & search views.
 */
export async function getSearchIndex(): Promise<SearchRecord[]> {
  const loaded = await loadAllBhajanData();
  return loaded.searchIndex;
}
