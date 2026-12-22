"use client";

import { useState, useMemo, useRef, useEffect, useCallback, useDeferredValue } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Search,
  X,
  Music2,
  ArrowRight,
  ChevronDown,
  Sparkles,
  Loader2,
  CornerDownLeft,
} from "lucide-react";
import { Category, SearchRecord } from "@/lib/types";
import {
  filterAndRankBhajans,
  findMatchingSnippet,
  warmupSearchIndexRecords,
} from "@/lib/search";
import type {
  AutocompleteSuggestion,
  SearchApiResponse,
} from "@/lib/search-engine/types";
import {
  BOOK_FILTER_OPTIONS,
  BookFilterValue,
  formatBookPageMeta,
  HINDI_BOOK_ID,
  isSindhiEdition,
} from "@/lib/books";
import { HighlightText } from "./HighlightText";

export interface SearchIndexItem {
  id: string;
  slug: string;
  bookId?: string;
  categoryId: string;
  categoryName: string;
  title: string;
  romanTitle: string;
  firstLine: string;
  alternateSpellings?: string[];
  pageNumber?: number | null;
  pageLabel?: string;
  bhajanNumber?: number | null;
  lyrics: string;
  romanLyrics: string;
  tags: string[];
  displayOrder: number;
}

interface HeroBhajanSearchProps {
  categories: Category[];
  totalBhajans: number;
}

const POPULAR_SUGGESTIONS = [
  { label: "सद्गुरु (Sadguru)", query: "सद्गुरु" },
  { label: "तेऊँराम (Teunram)", query: "teunram" },
  { label: "हरिनाम (Harinaam)", query: "हरिनाम" },
  { label: "छोड़ (Chhod)", query: "chhod" },
  { label: "ज्ञान (Gyaan)", query: "ज्ञान" },
  { label: "राग भैरव", category: "raag-bhairav" },
  { label: "राग प्रभाती", category: "raag-prabhaati" },
];

// Client-side instant index cache so keystrokes render in <5ms while DB enriches
let cachedIndex: SearchIndexItem[] | null = null;
let indexFetchPromise: Promise<SearchIndexItem[]> | null = null;

async function loadSearchIndex(): Promise<SearchIndexItem[]> {
  if (cachedIndex) return cachedIndex;
  if (indexFetchPromise) return indexFetchPromise;

  indexFetchPromise = fetch("/search-index.json")
    .then((res) => {
      if (!res.ok) throw new Error("Failed to load search index");
      return res.json();
    })
    .then((data: SearchIndexItem[]) => {
      cachedIndex = data;
      return data;
    })
    .catch(() => {
      indexFetchPromise = null;
      return [];
    });

  return indexFetchPromise;
}

export default function HeroBhajanSearch({
  categories,
  totalBhajans,
}: HeroBhajanSearchProps) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [selectedBook, setSelectedBook] = useState<BookFilterValue>("all");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [noCorrect, setNoCorrect] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [isFetchingDb, setIsFetchingDb] = useState(false);
  const [localIndex, setLocalIndex] = useState<SearchIndexItem[]>(cachedIndex || []);
  const [autocompleteItems, setAutocompleteItems] = useState<AutocompleteSuggestion[]>([]);
  const [searchResponse, setSearchResponse] = useState<SearchApiResponse | null>(null);
  const [activeIndex, setActiveIndex] = useState<number>(-1);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const isPointerInResultsRef = useRef(false);
  const pendingDbResponseRef = useRef<SearchApiResponse | null>(null);
  const deferredQuery = useDeferredValue(query);

  // Preload instant index cleanly in background
  useEffect(() => {
    if (!cachedIndex) {
      loadSearchIndex().then((data) => {
        if (data.length > 0) setLocalIndex(data);
      });
    }
  }, []);

  // Close dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsFocused(false);
        setActiveIndex(-1);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const localSearchRecords = useMemo<SearchRecord[]>(() => {
    return localIndex.map((b) => ({
      id: b.id,
      slug: b.slug,
      bookId: b.bookId || HINDI_BOOK_ID,
      categoryId: b.categoryId,
      categoryName: b.categoryName,
      title: b.title,
      romanTitle: b.romanTitle,
      firstLine: b.firstLine || "",
      pageNumber: b.pageNumber ?? null,
      pageLabel: b.pageLabel || "",
      bhajanNumber: b.bhajanNumber ?? null,
      alternateSpellings: b.alternateSpellings || [],
      tags: b.tags || [],
      normalizedLyricsSnippet: `${b.lyrics || ""} ${b.romanLyrics || ""}`.slice(0, 400),
      fullLyricsText: b.lyrics || "",
      fullRomanLyricsText: b.romanLyrics || "",
      hasHindi: Boolean(b.lyrics),
      hasRoman: Boolean(b.romanLyrics),
      displayOrder: b.displayOrder,
      isDemo: false,
    }));
  }, [localIndex]);

  // Pre-warm search tokenization in idle chunks so typing never lags on first keystroke
  useEffect(() => {
    if (localSearchRecords.length === 0) return;
    return warmupSearchIndexRecords(localSearchRecords);
  }, [localSearchRecords]);

  const visibleCategories = useMemo(() => {
    if (selectedBook === "all") return categories;
    return categories.filter((c) => (c.bookId || HINDI_BOOK_ID) === selectedBook);
  }, [categories, selectedBook]);

  // Non-blocking deferred local results shown immediately while DB RRF & spell-correction sync
  const instantLocalResults = useMemo(() => {
    const rawQuery = deferredQuery.trim();
    if (
      (!rawQuery && selectedCategory === "all" && selectedBook === "all") ||
      localSearchRecords.length === 0
    ) {
      return { total: 0, items: [] as SearchApiResponse["results"] };
    }
    const ranked = filterAndRankBhajans(localSearchRecords, {
      query: rawQuery,
      categories: selectedCategory !== "all" ? [selectedCategory] : [],
      bookId: selectedBook !== "all" ? selectedBook : undefined,
      tags: [],
      script: "all",
      sortBy: "relevance",
    });
    const highlightTerms = rawQuery
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length >= 2);
    return {
      total: ranked.length,
      items: ranked.slice(0, 7).map(({ record, score }) => ({
        id: record.id,
        slug: record.slug,
        bookId: record.bookId,
        title: record.title,
        romanTitle: record.romanTitle,
        categoryId: record.categoryId,
        categoryName: record.categoryName,
        categoryRomanName: record.categoryName,
        firstLine: record.firstLine,
        pageNumber: record.pageNumber ?? null,
        pageLabel: record.pageLabel || "",
        bhajanNumber: record.bhajanNumber ?? null,
        tags: record.tags,
        hasHindi: record.hasHindi,
        hasRoman: record.hasRoman,
        snippet:
          (rawQuery
            ? findMatchingSnippet(record, rawQuery) || record.firstLine || record.romanTitle
            : record.firstLine || record.romanTitle) || "",
        matchedTerms: highlightTerms,
        score,
      })),
    };
  }, [deferredQuery, selectedCategory, selectedBook, localSearchRecords]);

  // Debounced Neon PostgreSQL search + autocomplete enrichment
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed && selectedCategory === "all") {
      setAutocompleteItems([]);
      setSearchResponse(null);
      pendingDbResponseRef.current = null;
      setIsFetchingDb(false);
      return;
    }

    const controller = new AbortController();
    setIsFetchingDb(true);
    setActiveIndex(-1);

    const timer = setTimeout(async () => {
      try {
        const catParam =
          selectedCategory !== "all"
            ? `&categories=${encodeURIComponent(selectedCategory)}`
            : "";
        const bookParam =
          selectedBook !== "all" ? `&book=${encodeURIComponent(selectedBook)}` : "";
        const ncParam = noCorrect ? "&noCorrect=1" : "";

        const searchPromise = fetch(
          `/api/search?q=${encodeURIComponent(trimmed)}&limit=7${catParam}${bookParam}${ncParam}`,
          { signal: controller.signal }
        ).then((r) => (r.ok ? r.json() : null));

        const acPromise =
          trimmed.length >= 2
            ? fetch(
                `/api/search/autocomplete?q=${encodeURIComponent(trimmed)}&limit=5${catParam}${bookParam}`,
                { signal: controller.signal }
              ).then((r) => (r.ok ? r.json() : null))
            : Promise.resolve(null);

        const [sData, acData] = await Promise.all([searchPromise, acPromise]);
        if (controller.signal.aborted) return;

        if (sData) {
          const typed = sData as SearchApiResponse;
          // Do not unmount/reorder result rows while pointer is hovering/clicking inside dropdown
          if (isPointerInResultsRef.current) {
            pendingDbResponseRef.current = typed;
          } else {
            pendingDbResponseRef.current = null;
            setSearchResponse(typed);
          }
        }
        if (acData && Array.isArray(acData.suggestions)) {
          setAutocompleteItems(acData.suggestions);
        } else {
          setAutocompleteItems([]);
        }
      } catch {
        // Ignore aborts; instant local results remain visible
      } finally {
        if (!controller.signal.aborted) {
          setIsFetchingDb(false);
        }
      }
    }, 170);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, selectedCategory, selectedBook, noCorrect]);

  const trackClick = useCallback(
    (bhajanId: string) => {
      if (!query.trim()) return;
      fetch("/api/search/analytics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        keepalive: true,
        body: JSON.stringify({
          originalQuery: query.trim(),
          correctedQuery: searchResponse?.correction.showingResultsFor ?? null,
          selectedBhajanId: bhajanId,
          resultCount: searchResponse?.total ?? instantLocalResults.total,
          correctionAccepted: searchResponse?.correction.applied ? !noCorrect : null,
        }),
      }).catch(() => {});
    },
    [query, searchResponse, instantLocalResults.total, noCorrect]
  );

  const handleSuggestionClick = (item: {
    label: string;
    query?: string;
    category?: string;
  }) => {
    setNoCorrect(false);
    if (item.category) {
      setSelectedCategory(item.category);
      if (!item.query) setQuery("");
    }
    if (item.query) {
      setQuery(item.query);
    }
    setIsFocused(true);
    inputRef.current?.focus();
  };

  const handleSelectBhajan = useCallback(
    (slug: string, id?: string) => {
      if (id) trackClick(id);
      setIsFocused(false);
      setActiveIndex(-1);
      router.push(`/bhajans/${slug}`);
    },
    [router, trackClick]
  );

  const handleApplySuggestionTerm = useCallback((term: string, forceNoCorrect = false) => {
    setNoCorrect(forceNoCorrect);
    setQuery(term);
    setIsFocused(true);
    setActiveIndex(-1);
    inputRef.current?.focus();
  }, []);

  const dbMatchesCurrentQuery =
    searchResponse &&
    searchResponse.query.trim().toLowerCase() === query.trim().toLowerCase();

  const displayResults = useMemo(() => {
    if (dbMatchesCurrentQuery && searchResponse.results.length > 0) {
      return searchResponse.results.slice(0, 7);
    }
    if (instantLocalResults.items.length > 0) {
      return instantLocalResults.items;
    }
    return dbMatchesCurrentQuery ? searchResponse.results.slice(0, 7) : [];
  }, [dbMatchesCurrentQuery, searchResponse, instantLocalResults]);

  const totalCount = dbMatchesCurrentQuery
    ? Math.max(searchResponse.total, instantLocalResults.total)
    : instantLocalResults.total;

  const visibleAutocomplete = useMemo(
    () => autocompleteItems.filter((a) => a.type !== "title").slice(0, 4),
    [autocompleteItems]
  );

  // Prefetch top visible bhajan routes so clicking navigates instantaneously
  useEffect(() => {
    if (!isFocused || displayResults.length === 0) return;
    for (const item of displayResults.slice(0, 3)) {
      router.prefetch(`/bhajans/${item.slug}`);
    }
  }, [isFocused, displayResults, router]);

  const totalNavigable = visibleAutocomplete.length + displayResults.length;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      setIsFocused(false);
      setActiveIndex(-1);
      return;
    }
    if (e.key === "ArrowDown") {
      if (!isFocused) setIsFocused(true);
      if (totalNavigable > 0) {
        e.preventDefault();
        setActiveIndex((prev) => (prev + 1) % totalNavigable);
      }
      return;
    }
    if (e.key === "ArrowUp") {
      if (totalNavigable > 0) {
        e.preventDefault();
        setActiveIndex((prev) => (prev <= 0 ? totalNavigable - 1 : prev - 1));
      }
      return;
    }
    if (e.key === "Enter") {
      if (activeIndex >= 0 && activeIndex < totalNavigable) {
        e.preventDefault();
        if (activeIndex < visibleAutocomplete.length) {
          handleApplySuggestionTerm(visibleAutocomplete[activeIndex].text, false);
        } else {
          const item = displayResults[activeIndex - visibleAutocomplete.length];
          if (item) handleSelectBhajan(item.slug, item.id);
        }
        return;
      }
      if (query.trim() || selectedCategory !== "all" || selectedBook !== "all") {
        e.preventDefault();
        setIsFocused(false);
        const catParam =
          selectedCategory !== "all" ? `&categories=${selectedCategory}` : "";
        const bookParam = selectedBook !== "all" ? `&book=${selectedBook}` : "";
        const ncParam = noCorrect ? "&noCorrect=1" : "";
        router.push(
          `/bhajans?q=${encodeURIComponent(query.trim())}${catParam}${bookParam}${ncParam}`
        );
      }
    }
  };

  const showDropdown = isFocused && (query.trim().length > 0 || selectedCategory !== "all");
  const correction = dbMatchesCurrentQuery ? searchResponse.correction : undefined;

  return (
    <div ref={containerRef} className="relative w-full max-w-3xl mx-auto mt-4 text-left">
      {/* Optional Edition Filter Pills (Default = All Books) */}
      <div className="flex flex-wrap items-center justify-center gap-1.5 mb-2.5">
        {BOOK_FILTER_OPTIONS.map((opt) => {
          const active = selectedBook === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                setSelectedBook(opt.id);
                setSelectedCategory("all");
              }}
              className={`px-3 py-1 rounded-full text-xs font-semibold border transition-all ${
                active
                  ? "bg-[#f9d5a6] text-[#381c09] border-[#e5be8d] shadow-2xs"
                  : "bg-white/90 text-stone-700 border-[#e5be8d]/60 hover:bg-[#f9d5a6]/30"
              }`}
            >
              {opt.hiLabel} • {opt.shortLabel}
            </button>
          );
        })}
      </div>

      {/* Search Bar with Category Dropdown */}
      <div
        className={`relative flex flex-col sm:flex-row items-stretch bg-white rounded-2xl sm:rounded-full border-2 transition-all shadow-md ${
          isFocused
            ? "border-[#e5be8d] ring-4 ring-[#f9d5a6]/40 shadow-lg"
            : "border-[#e5be8d]/80 hover:border-[#f9d5a6]"
        }`}
      >
        {/* Category Dropdown */}
        <div className="relative sm:border-r border-[#e5be8d]/60 w-full sm:w-auto sm:max-w-[215px] shrink-0 border-b sm:border-b-0">
          <label htmlFor="hero-category-select" className="sr-only">
            Select Raag / Category
          </label>
          <select
            id="hero-category-select"
            value={selectedCategory}
            onChange={(e) => {
              setSelectedCategory(e.target.value);
              setIsFocused(true);
            }}
            className="w-full h-full py-2.5 sm:py-3.5 pl-4 pr-9 bg-transparent text-xs sm:text-sm font-semibold text-stone-800 focus:outline-none appearance-none cursor-pointer rounded-t-2xl sm:rounded-l-full sm:rounded-tr-none hover:bg-[#f9d5a6]/15 transition-colors"
          >
            <option value="all">
              सभी {visibleCategories.length || 52} राग (
              {selectedBook === "all"
                ? `${totalBhajans} भजन`
                : selectedBook === HINDI_BOOK_ID
                ? "Hindi Edition"
                : "Sindhi Edition"}
              )
            </option>
            {visibleCategories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {selectedBook === "all" && isSindhiEdition(cat.bookId)
                  ? `[Sindhi] ${cat.name}`
                  : cat.name}
              </option>
            ))}
          </select>
          <ChevronDown
            className="w-4 h-4 text-stone-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
        </div>

        {/* Text Input Field */}
        <div className="relative flex-1 flex items-center min-w-0">
          <div className="pl-3.5 sm:pl-3 pointer-events-none text-[#8a4b12] shrink-0">
            {isFetchingDb && displayResults.length === 0 ? (
              <Loader2 className="w-5 h-5 text-[#8a4b12] animate-spin" aria-hidden="true" />
            ) : (
              <Search className="w-5 h-5 text-[#8a4b12]" aria-hidden="true" />
            )}
          </div>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setNoCorrect(false);
              setIsFocused(true);
            }}
            onFocus={() => setIsFocused(true)}
            onKeyDown={handleKeyDown}
            placeholder="भजन शीर्षक, टेक, या कोई भी शब्द खोजें..."
            className="w-full min-w-0 py-3 sm:py-3.5 pl-2.5 sm:pl-3 pr-9 bg-transparent text-sm sm:text-base text-stone-900 placeholder:text-stone-400 focus:outline-none font-medium"
            aria-label="Search bhajans by title or lyrics words"
            aria-expanded={showDropdown}
            aria-autocomplete="list"
          />

          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setNoCorrect(false);
                setIsFocused(true);
                inputRef.current?.focus();
              }}
              className="p-1.5 mr-1.5 text-stone-400 hover:text-stone-700 rounded-full hover:bg-stone-100 transition-colors shrink-0"
              aria-label="Clear search query"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Search Action Button */}
        <div className="p-1.5 pt-0 sm:pt-1.5 flex items-center justify-end shrink-0">
          <Link
            href={
              query.trim() || selectedCategory !== "all" || selectedBook !== "all"
                ? `/bhajans?q=${encodeURIComponent(query.trim())}${
                    selectedCategory !== "all" ? `&categories=${selectedCategory}` : ""
                  }${selectedBook !== "all" ? `&book=${selectedBook}` : ""}${
                    noCorrect ? "&noCorrect=1" : ""
                  }`
                : "/bhajans"
            }
            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl sm:rounded-full bg-[#f9d5a6] hover:bg-[#f4be77] text-[#381c09] text-xs sm:text-sm font-bold border border-[#e5be8d] shadow-xs transition-all active:scale-95"
          >
            <span>खोजें</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </div>

      {/* Popular Suggestions Pills */}
      <div className="flex flex-wrap items-center gap-1.5 mt-2.5 px-1 sm:px-2">
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#8a4b12]">
          <Sparkles className="w-3 h-3" />
          <span>सुझाव:</span>
        </span>
        {POPULAR_SUGGESTIONS.map((item, idx) => (
          <button
            key={idx}
            type="button"
            onClick={() => handleSuggestionClick(item)}
            className="px-2.5 py-1 rounded-full text-[11px] sm:text-xs font-medium bg-white/90 hover:bg-[#f9d5a6]/40 text-stone-700 hover:text-[#381c09] border border-[#e5be8d]/70 transition-colors shadow-2xs"
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Floating Google-Like Autocomplete & Instant Results Dropdown */}
      {showDropdown && (
        <div
          className="absolute left-0 right-0 top-full mt-2 z-50 bg-white rounded-2xl border border-[#e5be8d] shadow-2xl overflow-hidden max-h-[75vh] flex flex-col"
          role="listbox"
          onMouseDown={(e) => {
            // Keep input focused & prevent blur-race swallowing clicks on dropdown controls
            e.preventDefault();
          }}
        >
          {/* Header Bar */}
          <div className="px-3 sm:px-4 py-2 bg-[#f9d5a6]/25 border-b border-[#e5be8d]/60 flex items-center justify-between text-xs shrink-0 gap-2">
            <span className="font-semibold text-[#3b1e06] flex items-center gap-1.5">
              <Music2 className="w-3.5 h-3.5 text-[#8a4b12] shrink-0" />
              <span>
                {isFetchingDb && displayResults.length === 0
                  ? "खोजा जा रहा है..."
                  : `${totalCount} भजन मिले${selectedCategory !== "all" ? " (राग में)" : ""}`}
              </span>
            </span>
            <span className="text-stone-500 text-[11px] hidden sm:inline">
              ↑↓ नेविगेट करें • Enter चुनें • Esc बंद करें
            </span>
          </div>

          {/* Google-Style Spell Correction / Did You Mean Bar */}
          {correction?.applied && correction.showingResultsFor && (
            <div className="px-3 sm:px-4 py-2 bg-amber-50/90 border-b border-amber-200/70 text-xs flex flex-wrap items-center gap-x-3 gap-y-1 shrink-0">
              <span className="text-stone-700">
                Showing results for{" "}
                <strong className="text-amber-950 font-bold">
                  {correction.showingResultsFor}
                </strong>
              </span>
              {correction.searchInsteadFor && (
                <button
                  type="button"
                  onClick={() =>
                    handleApplySuggestionTerm(correction.searchInsteadFor!, true)
                  }
                  className="text-[#8a4b12] hover:underline font-medium"
                >
                  Search instead for &ldquo;{correction.searchInsteadFor}&rdquo;
                </button>
              )}
            </div>
          )}

          {!correction?.applied && correction?.didYouMean && (
            <div className="px-3 sm:px-4 py-2 bg-amber-50/60 border-b border-amber-200/60 text-xs flex flex-wrap items-center gap-2 shrink-0">
              <span className="text-stone-600">Did you mean:</span>
              <button
                type="button"
                onClick={() => handleApplySuggestionTerm(correction.didYouMean!, false)}
                className="font-bold italic text-[#8a4b12] hover:underline"
              >
                {correction.didYouMean}
              </button>
            </div>
          )}

          {/* Autocomplete Vocabulary & Phrase Strip */}
          {visibleAutocomplete.length > 0 && (
            <div className="px-3 py-2 bg-stone-50/70 border-b border-stone-100 flex flex-wrap items-center gap-1.5 shrink-0">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-stone-400 mr-1">
                सुझाए गए शब्द:
              </span>
              {visibleAutocomplete.map((ac, idx) => {
                const isSelected = activeIndex === idx;
                return (
                  <button
                    key={`${ac.type}-${ac.normalized}`}
                    type="button"
                    onClick={() => handleApplySuggestionTerm(ac.text, false)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs transition-colors border ${
                      isSelected
                        ? "bg-amber-600 text-white border-amber-600 font-semibold"
                        : "bg-white text-stone-700 border-stone-200 hover:bg-amber-50 hover:border-amber-300"
                    }`}
                  >
                    <Search className="w-3 h-3 opacity-60 shrink-0" />
                    <span className="truncate max-w-[140px] sm:max-w-none">{ac.text}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Results List */}
          <div
            className="overflow-y-auto divide-y divide-stone-100 flex-1"
            onPointerEnter={() => {
              isPointerInResultsRef.current = true;
            }}
            onPointerLeave={() => {
              isPointerInResultsRef.current = false;
              if (pendingDbResponseRef.current) {
                const pending = pendingDbResponseRef.current;
                pendingDbResponseRef.current = null;
                setSearchResponse(pending);
              }
            }}
            onTouchStart={() => {
              isPointerInResultsRef.current = true;
            }}
          >
            {isFetchingDb && displayResults.length === 0 ? (
              <div className="p-4 space-y-3">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="animate-pulse space-y-2 p-2">
                    <div className="h-4 bg-stone-200 rounded w-1/3" />
                    <div className="h-3 bg-stone-100 rounded w-2/3" />
                  </div>
                ))}
              </div>
            ) : displayResults.length > 0 ? (
              displayResults.map((bhajan, idx) => {
                const navIdx = visibleAutocomplete.length + idx;
                const isSelected = activeIndex === navIdx;
                return (
                  <Link
                    key={bhajan.id}
                    href={`/bhajans/${bhajan.slug}`}
                    prefetch={true}
                    onMouseEnter={() => router.prefetch(`/bhajans/${bhajan.slug}`)}
                    onClick={() => {
                      isPointerInResultsRef.current = false;
                      pendingDbResponseRef.current = null;
                      trackClick(bhajan.id);
                      setIsFocused(false);
                      setActiveIndex(-1);
                    }}
                    className={`w-full p-3 sm:p-4 text-left transition-colors flex items-start justify-between gap-2.5 sm:gap-3 group ${
                      isSelected ? "bg-[#f9d5a6]/30" : "hover:bg-[#f9d5a6]/15"
                    }`}
                  >
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                        <span className="text-[10px] sm:text-[11px] font-semibold px-2 py-0.5 rounded-md bg-[#f9d5a6]/30 text-[#4a2a0d] border border-[#e5be8d]/60 shrink-0">
                          {bhajan.categoryName}
                        </span>
                        <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-stone-100 text-stone-600 border border-stone-200 shrink-0">
                          {formatBookPageMeta(bhajan)}
                        </span>
                        <h4 className="font-serif text-sm sm:text-lg font-bold text-stone-900 group-hover:text-[#7a3e0f] transition-colors truncate">
                          <HighlightText text={bhajan.title} terms={bhajan.matchedTerms} />
                        </h4>
                      </div>
                      <p className="text-[11px] sm:text-xs text-stone-500 italic truncate pl-0.5">
                        <HighlightText
                          text={bhajan.romanTitle}
                          terms={bhajan.matchedTerms}
                        />
                      </p>

                      {bhajan.snippet && (
                        <p className="text-xs text-stone-700 bg-stone-50 p-1.5 px-2.5 rounded-md border-l-2 border-[#e5be8d] font-serif leading-relaxed line-clamp-2">
                          <span className="text-[10px] uppercase font-sans font-semibold text-[#8a4b12] mr-1">
                            लिरिक्स:
                          </span>
                          &ldquo;
                          <HighlightText text={bhajan.snippet} terms={bhajan.matchedTerms} />
                          &rdquo;
                        </p>
                      )}
                    </div>

                    <div className="shrink-0 flex items-center text-xs font-semibold text-[#8a4b12] group-hover:translate-x-1 transition-transform self-center">
                      {isSelected ? (
                        <CornerDownLeft className="w-4 h-4 mr-1" />
                      ) : (
                        <span className="hidden sm:inline mr-1">लिरिक्स पढ़ें</span>
                      )}
                      <ArrowRight className="w-4 h-4" />
                    </div>
                  </Link>
                );
              })
            ) : (
              <div className="p-6 sm:p-8 text-center space-y-3">
                <p className="font-serif text-base font-bold text-stone-800">
                  कोई भजन नहीं मिला (&ldquo;{query}&rdquo;)
                </p>
                <p className="text-xs text-stone-500 max-w-sm mx-auto">
                  कृपया शब्द की वर्तनी जांचें, कोई अन्य शब्द टाइप करें, या नीचे दिए सुझाव चुनें।
                </p>
                {dbMatchesCurrentQuery &&
                  searchResponse.suggestions?.zeroResultAlternatives?.length > 0 && (
                    <div className="flex flex-wrap justify-center gap-1.5 pt-1">
                      {searchResponse.suggestions.zeroResultAlternatives.map((alt) => (
                        <button
                          key={alt}
                          type="button"
                          onClick={() => handleApplySuggestionTerm(alt, false)}
                          className="px-2.5 py-1 rounded-full text-xs font-medium bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200"
                        >
                          Try &ldquo;{alt}&rdquo;
                        </button>
                      ))}
                    </div>
                  )}
                <div>
                  <button
                    type="button"
                    onClick={() => {
                      setQuery("");
                      setSelectedCategory("all");
                      setNoCorrect(false);
                    }}
                    className="mt-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#f9d5a6]/30 hover:bg-[#f9d5a6]/60 text-[#381c09] border border-[#e5be8d]"
                  >
                    खोज रीसेट करें
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* View All in Library Footer */}
          {totalCount > 7 && (
            <div className="p-2.5 bg-stone-50 border-t border-stone-200 text-center shrink-0">
              <Link
                href={`/bhajans?q=${encodeURIComponent(query.trim())}${
                  selectedCategory !== "all" ? `&categories=${selectedCategory}` : ""
                }${selectedBook !== "all" ? `&book=${selectedBook}` : ""}${
                  noCorrect ? "&noCorrect=1" : ""
                }`}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-[#8a4b12] hover:text-[#381c09]"
                onClick={() => setIsFocused(false)}
              >
                <span>सभी {totalCount} परिणाम भजन लाइब्रेरी में देखें</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
