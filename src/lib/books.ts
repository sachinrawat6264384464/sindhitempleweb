export const HINDI_BOOK_ID = "shri-amarapur-vaani";
export const SINDHI_BOOK_ID = "shri-amarapur-vaani-sindhi";

export type BookFilterValue = "all" | typeof HINDI_BOOK_ID | typeof SINDHI_BOOK_ID;

export const BOOK_FILTER_OPTIONS = [
  { id: "all" as const, label: "All Books", shortLabel: "All Books", hiLabel: "सभी पुस्तकें" },
  {
    id: HINDI_BOOK_ID,
    label: "Hindi Edition",
    shortLabel: "Hindi",
    hiLabel: "हिंदी संस्करण",
  },
  {
    id: SINDHI_BOOK_ID,
    label: "Sindhi Edition",
    shortLabel: "Sindhi",
    hiLabel: "सिंधी संस्करण",
  },
] as const;

export function isSindhiEdition(bookId?: string | null): boolean {
  return bookId === SINDHI_BOOK_ID;
}

export function getBookEditionLabel(bookId?: string | null): string {
  return isSindhiEdition(bookId) ? "Sindhi Edition" : "Hindi Edition";
}

export function getBookShortBadge(bookId?: string | null): string {
  return isSindhiEdition(bookId) ? "Sindhi" : "Hindi";
}

export function getDevanagariScriptLabel(bookId?: string | null): string {
  return isSindhiEdition(bookId) ? "सिंधी (Devanagari)" : "हिंदी (Devanagari)";
}

export function formatBookPageMeta(item: {
  bookId?: string | null;
  pageNumber?: number | null;
  bhajanNumber?: number | null;
}): string {
  const parts: string[] = [getBookEditionLabel(item.bookId)];
  if (typeof item.pageNumber === "number" && item.pageNumber > 0) {
    parts.push(`Page ${item.pageNumber}`);
  }
  if (typeof item.bhajanNumber === "number" && item.bhajanNumber > 0) {
    parts.push(`Bhajan #${item.bhajanNumber}`);
  }
  return parts.join(" • ");
}
