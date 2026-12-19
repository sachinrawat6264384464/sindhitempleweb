import fs from "fs";
import path from "path";
import { Category, Bhajan, CategoryWithBhajans, SearchRecord } from "./types";

const contentDir = path.join(process.cwd(), "content");
const categoriesFilePath = path.join(contentDir, "categories.json");
const bhajansDirPath = path.join(contentDir, "bhajans");

const allBhajansFilePath = path.join(contentDir, "all-bhajans.json");

// In-memory cache for static read efficiency within Node runtime
let cachedCategories: Category[] | null = null;
let cachedBhajans: Bhajan[] | null = null;
let cachedBhajansBySlug: Map<string, Bhajan> | null = null;
let cachedCategoryBhajanMap: Map<string, Bhajan[]> | null = null;
let cachedSearchIndex: SearchRecord[] | null = null;

function ensureDataLoaded(): Bhajan[] {
  if (cachedBhajans) {
    return cachedBhajans;
  }

  let bhajans: Bhajan[] = [];

  // 1. Fast path: Read from consolidated JSON (0.01s instead of reading 919 files in 16s)
  if (fs.existsSync(allBhajansFilePath)) {
    try {
      const raw = fs.readFileSync(allBhajansFilePath, "utf-8");
      bhajans = JSON.parse(raw) as Bhajan[];
    } catch (e) {
      console.error("Error reading consolidated all-bhajans.json, falling back to directory:", e);
    }
  }

  // 2. Fallback: Read individual files if consolidated file is missing or failed
  if (bhajans.length === 0 && fs.existsSync(bhajansDirPath)) {
    const files = fs.readdirSync(bhajansDirPath).filter((f) => f.endsWith(".json"));
    for (const file of files) {
      try {
        const raw = fs.readFileSync(path.join(bhajansDirPath, file), "utf-8");
        bhajans.push(JSON.parse(raw) as Bhajan);
      } catch (err) {
        console.error(`Error reading ${file}:`, err);
      }
    }
  }

  bhajans.sort((a, b) => (a.overallOrder || 0) - (b.overallOrder || 0) || a.displayOrder - b.displayOrder);

  // Build high-performance lookup indexes
  cachedBhajansBySlug = new Map<string, Bhajan>();
  cachedCategoryBhajanMap = new Map<string, Bhajan[]>();

  for (const b of bhajans) {
    cachedBhajansBySlug.set(b.slug, b);
    if (!cachedCategoryBhajanMap.has(b.categoryId)) {
      cachedCategoryBhajanMap.set(b.categoryId, []);
    }
    cachedCategoryBhajanMap.get(b.categoryId)!.push(b);
  }

  for (const list of cachedCategoryBhajanMap.values()) {
    list.sort((a, b) => a.displayOrder - b.displayOrder);
  }

  cachedBhajans = bhajans;
  return bhajans;
}

/**
 * Reusable function to fetch all categories.
 * Can be swapped with a database query without changing UI consumers.
 */
export async function getAllCategories(): Promise<Category[]> {
  if (cachedCategories) {
    return cachedCategories;
  }
  const fileContent = fs.readFileSync(categoriesFilePath, "utf-8");
  const categories: Category[] = JSON.parse(fileContent);
  categories.sort((a, b) => a.displayOrder - b.displayOrder);
  cachedCategories = categories;
  return categories;
}

/**
 * Get category by its slug
 */
export async function getCategoryBySlug(slug: string): Promise<Category | null> {
  const categories = await getAllCategories();
  const found = categories.find((c) => c.slug === slug);
  return found || null;
}

/**
 * Reusable function to fetch all bhajans instantly.
 */
export async function getAllBhajans(): Promise<Bhajan[]> {
  return ensureDataLoaded();
}

/**
 * Get bhajan by slug directly from in-memory index or single file
 */
export async function getBhajanBySlug(slug: string): Promise<Bhajan | null> {
  // 1. Fast in-memory lookup if index already loaded
  if (cachedBhajansBySlug && cachedBhajansBySlug.has(slug)) {
    return cachedBhajansBySlug.get(slug)!;
  }

  // 2. Direct single file read
  const filePath = path.join(bhajansDirPath, `${slug}.json`);
  if (fs.existsSync(filePath)) {
    try {
      const raw = fs.readFileSync(filePath, "utf-8");
      return JSON.parse(raw) as Bhajan;
    } catch (e) {
      console.error(`Error reading bhajan file ${filePath}:`, e);
    }
  }

  // 3. Fallback to loaded bhajans
  const bhajans = ensureDataLoaded();
  return cachedBhajansBySlug?.get(slug) || bhajans.find((b) => b.slug === slug) || null;
}

/**
 * Get all bhajans belonging to a specific category ID
 */
export async function getBhajansByCategory(categoryId: string): Promise<Bhajan[]> {
  ensureDataLoaded();
  return cachedCategoryBhajanMap?.get(categoryId) || [];
}

/**
 * Get category with its bhajans populated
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
 * Get previous and next bhajans within the same category for navigation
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
  const next = currentIndex < categoryBhajans.length - 1 ? categoryBhajans[currentIndex + 1] : null;

  return { prev, next };
}

/**
 * Get related bhajans sharing category (excluding current)
 */
export async function getRelatedBhajans(currentBhajan: Bhajan, limit: number = 3): Promise<Bhajan[]> {
  const categoryBhajans = await getBhajansByCategory(currentBhajan.categoryId);
  const others = categoryBhajans.filter((b) => b.id !== currentBhajan.id);
  return others.slice(0, limit);
}

/**
 * Generate lightweight search index for in-browser client searching
 */
export async function getSearchIndex(): Promise<SearchRecord[]> {
  if (cachedSearchIndex) {
    return cachedSearchIndex;
  }

  const bhajans = await getAllBhajans();
  const categories = await getAllCategories();
  const categoryMap = new Map<string, { name: string; slug: string }>();
  for (const c of categories) {
    categoryMap.set(c.id, { name: c.name, slug: c.slug });
  }

  const searchIndex = bhajans.map((b) => {
    // Flatten tek + all lyrics stanzas for full-text middle-of-lyrics search
    const tekText = Array.isArray(b.tek) ? b.tek.join(" ") : "";
    const romanTekText = Array.isArray(b.romanTek) ? b.romanTek.join(" ") : "";
    const flattenedLyrics = (tekText ? tekText + " " : "") + b.lyrics.map((st) => st.join(" ")).join(" ");
    const flattenedRoman = (romanTekText ? romanTekText + " " : "") + b.romanLyrics.map((st) => st.join(" ")).join(" ");
    const snippet = (flattenedLyrics + " " + flattenedRoman).slice(0, 400);
    const catInfo = categoryMap.get(b.categoryId);

    return {
      id: b.id,
      slug: b.slug,
      categoryId: b.categoryId,
      categoryName: catInfo?.name || b.categoryId,
      categorySlug: catInfo?.slug || b.categoryId,
      title: b.title,
      romanTitle: b.romanTitle,
      firstLine: b.firstLine,
      alternateSpellings: b.alternateSpellings || [],
      tags: b.tags || [],
      normalizedLyricsSnippet: snippet,
      fullLyricsText: flattenedLyrics.trim(),
      fullRomanLyricsText: flattenedRoman.trim(),
      hasHindi: Array.isArray(b.lyrics) && b.lyrics.length > 0,
      hasRoman: Array.isArray(b.romanLyrics) && b.romanLyrics.length > 0,
      displayOrder: b.displayOrder,
      isDemo: b.isDemo,
    };
  });

  cachedSearchIndex = searchIndex;
  return searchIndex;
}
