export interface Category {
  id: string;
  bookId?: string;
  slug: string;
  name: string;
  romanName: string;
  description: string;
  displayOrder: number;
  bhajanCount?: number;
  updatedAt: string;
}

export interface BhajanVerse {
  verseNumber: number;
  lines: string[];
  romanLines: string[];
}

export interface Bhajan {
  id: string;
  bookId?: string;
  slug: string;
  categoryId: string;
  categoryName?: string;
  romanCategoryName?: string;
  title: string;
  romanTitle: string;
  firstLine: string;
  heading?: string;
  tek?: string[];
  romanTek?: string[];
  verses?: BhajanVerse[];
  lyrics: string[][]; // Array of stanzas, where lyrics[0] is Tek, followed by verses
  romanLyrics: string[][]; // Transliterated stanzas
  alternateSpellings: string[];
  tags: string[];
  displayOrder: number;
  overallOrder?: number;
  bhajanNumber?: number | null;
  pageNumber?: number | null;
  pageLabel?: string;
  isDemo: boolean;
  source: string;
  updatedAt: string;
}

export interface SearchRecord {
  id: string;
  bookId?: string;
  slug: string;
  categoryId: string;
  categoryName: string;
  categorySlug?: string;
  title: string;
  romanTitle: string;
  firstLine: string;
  alternateSpellings: string[];
  tags: string[];
  normalizedLyricsSnippet: string;
  fullLyricsText?: string;
  fullRomanLyricsText?: string;
  hasHindi: boolean;
  hasRoman: boolean;
  displayOrder: number;
  overallOrder?: number;
  bhajanNumber?: number | null;
  pageNumber?: number | null;
  pageLabel?: string;
  isDemo: boolean;
}

export interface CategoryWithBhajans extends Category {
  bhajans: Bhajan[];
}
