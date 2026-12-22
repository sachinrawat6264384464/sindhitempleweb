"use client";

import { useState, useMemo, useEffect, useCallback, useRef, useDeferredValue } from "react";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import {
  Search,
  X,
  SlidersHorizontal,
  RotateCcw,
  Filter,
  Check,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Sparkles,
} from "lucide-react";
import { SearchRecord, Category } from "@/lib/types";
import {
  filterAndRankBhajans,
  FilterState,
  warmupSearchIndexRecords,
} from "@/lib/search";
import type {
  AutocompleteSuggestion,
  SearchApiResponse,
} from "@/lib/search-engine/types";
import {
  BOOK_FILTER_OPTIONS,
  BookFilterValue,
  HINDI_BOOK_ID,
  isSindhiEdition,
} from "@/lib/books";
import BhajanCard from "./BhajanCard";

interface BhajanLibraryClientProps {
  initialRecords: SearchRecord[];
  categories: Category[];
}

const PAGE_SIZE = 20;

export default function BhajanLibraryClient({
  initialRecords,
  categories,
}: BhajanLibraryClientProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  // Extract all unique tags across records
  const allTags = useMemo(() => {
    const tagSet = new Set<string>();
    initialRecords.forEach((r) => r.tags.forEach((t) => tagSet.add(t)));
    return Array.from(tagSet).sort();
  }, [initialRecords]);

  // Read initial filter values from URL searchParams
  const getInitialFilters = useCallback((): FilterState & {
    page: number;
    noCorrect: boolean;
  } => {
    const q = searchParams.get("q") || "";
    const catParam = searchParams.get("categories");
    const categoriesList = catParam ? catParam.split(",").filter(Boolean) : [];
    const tagParam = searchParams.get("tags");
    const tagsList = tagParam ? tagParam.split(",").filter(Boolean) : [];
    const bookParam = (searchParams.get("book") || "all") as BookFilterValue;
    const bookId = BOOK_FILTER_OPTIONS.some((o) => o.id === bookParam) ? bookParam : "all";
    const scriptParam = (searchParams.get("script") || "all") as FilterState["script"];
    const sortParam = (searchParams.get("sort") || "relevance") as FilterState["sortBy"];
    const pageNum = Math.max(1, Number.parseInt(searchParams.get("page") || "1", 10) || 1);
    const noCorrect =
      searchParams.get("noCorrect") === "1" || searchParams.get("noCorrect") === "true";

    return {
      query: q,
      categories: categoriesList,
      tags: tagsList,
      bookId,
      script: ["all", "hindi", "roman", "both"].includes(scriptParam) ? scriptParam : "all",
      sortBy: ["relevance", "title", "order"].includes(sortParam) ? sortParam : "relevance",
      page: pageNum,
      noCorrect,
    };
  }, [searchParams]);

  const [filters, setFilters] = useState(getInitialFilters);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  // Server Neon search + autocomplete state
  const [apiResponse, setApiResponse] = useState<SearchApiResponse | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [autocompleteOpen, setAutocompleteOpen] = useState(false);
  const [autocompleteItems, setAutocompleteItems] = useState<AutocompleteSuggestion[]>([]);
  const [acActiveIndex, setAcActiveIndex] = useState(-1);

  const searchBoxRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const urlSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastPushedUrlRef = useRef<string | null>(null);
  const deferredQuery = useDeferredValue(filters.query);

  // Pre-warm phonetic index asynchronously so typing never freezes
  useEffect(() => {
    return warmupSearchIndexRecords(initialRecords);
  }, [initialRecords]);

  // Synchronize state when browser back/forward changes URL search parameters
  useEffect(() => {
    const currentUrl = `${pathname}${searchParams.toString() ? `?${searchParams.toString()}` : ""}`;
    if (lastPushedUrlRef.current === currentUrl) {
      return;
    }
    setFilters(getInitialFilters());
  }, [getInitialFilters, pathname, searchParams]);

  // Close autocomplete on outside click
  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setAutocompleteOpen(false);
        setAcActiveIndex(-1);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  // Update URL search parameters when filters change
  const updateUrl = useCallback(
    (newFilters: FilterState & { page: number; noCorrect: boolean }) => {
      const params = new URLSearchParams();

      if (newFilters.query.trim()) {
        params.set("q", newFilters.query.trim());
      }
      if (newFilters.categories.length > 0) {
        params.set("categories", newFilters.categories.join(","));
      }
      if (newFilters.tags.length > 0) {
        params.set("tags", newFilters.tags.join(","));
      }
      if (newFilters.bookId && newFilters.bookId !== "all") {
        params.set("book", newFilters.bookId);
      }
      if (newFilters.script !== "all") {
        params.set("script", newFilters.script);
      }
      if (newFilters.sortBy !== "relevance") {
        params.set("sort", newFilters.sortBy);
      }
      if (newFilters.page > 1) {
        params.set("page", String(newFilters.page));
      }
      if (newFilters.noCorrect && newFilters.query.trim()) {
        params.set("noCorrect", "1");
      }

      const queryString = params.toString();
      const newUrl = queryString ? `${pathname}?${queryString}` : pathname;
      lastPushedUrlRef.current = newUrl;
      router.replace(newUrl, { scroll: false });
    },
    [pathname, router]
  );

  const scheduleUrlSync = useCallback(
    (newFilters: FilterState & { page: number; noCorrect: boolean }) => {
      if (urlSyncTimerRef.current) clearTimeout(urlSyncTimerRef.current);
      urlSyncTimerRef.current = setTimeout(() => {
        updateUrl(newFilters);
      }, 350);
    },
    [updateUrl]
  );

  useEffect(() => {
    return () => {
      if (urlSyncTimerRef.current) clearTimeout(urlSyncTimerRef.current);
    };
  }, []);

  const hasTextQuery = filters.query.trim().length > 0;

  // Query Neon PostgreSQL Search Engine API whenever a text query is active
  useEffect(() => {
    const trimmed = filters.query.trim();
    if (!trimmed) {
      setApiResponse(null);
      setIsSearching(false);
      return;
    }

    const controller = new AbortController();
    setIsSearching(true);

    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({
          q: trimmed,
          page: String(filters.page),
          limit: String(PAGE_SIZE),
          script: filters.script,
          sort: filters.sortBy,
        });
        if (filters.categories.length > 0) {
          params.set("categories", filters.categories.join(","));
        }
        if (filters.bookId && filters.bookId !== "all") {
          params.set("book", filters.bookId);
        }
        if (filters.tags.length > 0) {
          params.set("tags", filters.tags.join(","));
        }
        if (filters.noCorrect) {
          params.set("noCorrect", "1");
        }

        const res = await fetch(`/api/search?${params.toString()}`, {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error("Search API failed");
        const data = (await res.json()) as SearchApiResponse;
        if (!controller.signal.aborted) {
          setApiResponse(data);
        }
      } catch (err) {
        if ((err as Error)?.name !== "AbortError") {
          setApiResponse(null);
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsSearching(false);
        }
      }
    }, 180);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    filters.query,
    filters.categories,
    filters.tags,
    filters.bookId,
    filters.script,
    filters.sortBy,
    filters.page,
    filters.noCorrect,
  ]);

  // Autocomplete API fetch with AbortController
  useEffect(() => {
    const trimmed = filters.query.trim();
    if (trimmed.length < 2) {
      setAutocompleteItems([]);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const catParam =
          filters.categories.length > 0
            ? `&categories=${encodeURIComponent(filters.categories.join(","))}`
            : "";
        const bookParam =
          filters.bookId && filters.bookId !== "all"
            ? `&book=${encodeURIComponent(filters.bookId)}`
            : "";
        const res = await fetch(
          `/api/search/autocomplete?q=${encodeURIComponent(trimmed)}&limit=6${catParam}${bookParam}`,
          { signal: controller.signal }
        );
        if (!res.ok) return;
        const data = (await res.json()) as { suggestions?: AutocompleteSuggestion[] };
        if (!controller.signal.aborted) {
          setAutocompleteItems(data.suggestions ?? []);
        }
      } catch {
        // ignore abort/network hiccups during typing
      }
    }, 130);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [filters.query, filters.categories, filters.bookId]);

  const handleQueryChange = (q: string, forceNoCorrect = false) => {
    const next = { ...filters, query: q, page: 1, noCorrect: forceNoCorrect };
    setFilters(next);
    // Debounce Next.js URL update while typing so router navigation never blocks keystrokes
    scheduleUrlSync(next);
  };

  const handleClearQuery = () => {
    if (urlSyncTimerRef.current) clearTimeout(urlSyncTimerRef.current);
    const next = { ...filters, query: "", page: 1, noCorrect: false };
    setFilters(next);
    updateUrl(next);
  };

  const toggleCategory = (catId: string) => {
    const exists = filters.categories.includes(catId);
    const updated = exists
      ? filters.categories.filter((c) => c !== catId)
      : [...filters.categories, catId];
    const next = { ...filters, categories: updated, page: 1 };
    setFilters(next);
    updateUrl(next);
  };

  const toggleTag = (tag: string) => {
    const exists = filters.tags.includes(tag);
    const updated = exists
      ? filters.tags.filter((t) => t !== tag)
      : [...filters.tags, tag];
    const next = { ...filters, tags: updated, page: 1 };
    setFilters(next);
    updateUrl(next);
  };

  const handleScriptChange = (script: FilterState["script"]) => {
    const next = { ...filters, script, page: 1 };
    setFilters(next);
    updateUrl(next);
  };

  const handleBookChange = (bookId: BookFilterValue) => {
    const next = { ...filters, bookId, categories: [], page: 1 };
    setFilters(next);
    updateUrl(next);
  };

  const handleSortChange = (sortBy: FilterState["sortBy"]) => {
    const next = { ...filters, sortBy, page: 1 };
    setFilters(next);
    updateUrl(next);
  };

  const handlePageChange = (newPage: number) => {
    const next = { ...filters, page: newPage };
    setFilters(next);
    updateUrl(next);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleResetAll = () => {
    const clean = {
      query: "",
      categories: [],
      tags: [],
      bookId: "all" as BookFilterValue,
      script: "all" as const,
      sortBy: "relevance" as const,
      page: 1,
      noCorrect: false,
    };
    setFilters(clean);
    updateUrl(clean);
  };

  const trackClick = useCallback(
    (bhajanId: string) => {
      if (!filters.query.trim()) return;
      fetch("/api/search/analytics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        keepalive: true,
        body: JSON.stringify({
          originalQuery: filters.query.trim(),
          correctedQuery: apiResponse?.correction.showingResultsFor ?? null,
          selectedBhajanId: bhajanId,
          resultCount: apiResponse?.total ?? 0,
          correctionAccepted: apiResponse?.correction.applied ? !filters.noCorrect : null,
        }),
      }).catch(() => {});
    },
    [filters.query, filters.noCorrect, apiResponse]
  );

  const isFiltered =
    Boolean(filters.query) ||
    Boolean(filters.bookId && filters.bookId !== "all") ||
    filters.categories.length > 0 ||
    filters.tags.length > 0 ||
    filters.script !== "all" ||
    filters.sortBy !== "relevance";

  const sidebarCategories = useMemo(() => {
    if (!filters.bookId || filters.bookId === "all") return categories;
    return categories.filter((c) => (c.bookId || HINDI_BOOK_ID) === filters.bookId);
  }, [categories, filters.bookId]);

  // Lookup map from initialRecords so API results render rich BhajanCard metadata seamlessly
  const recordById = useMemo(() => {
    const map = new Map<string, SearchRecord>();
    for (const r of initialRecords) map.set(r.id, r);
    return map;
  }, [initialRecords]);

  // Local client filtering used when browsing without a query (or as non-blocking instant fallback)
  const useServerResults = hasTextQuery && apiResponse !== null && apiResponse.query.trim().toLowerCase() === filters.query.trim().toLowerCase();

  const localFilteredResults = useMemo(() => {
    if (useServerResults) return [];
    return filterAndRankBhajans(initialRecords, { ...filters, query: deferredQuery });
  }, [useServerResults, initialRecords, filters, deferredQuery]);

  const totalCount = useServerResults
    ? apiResponse.total
    : localFilteredResults.length;
  const totalPages = useServerResults
    ? apiResponse.totalPages
    : Math.max(1, Math.ceil(localFilteredResults.length / PAGE_SIZE));
  const currentPage = Math.min(filters.page, totalPages);

  const displayCards = useMemo(() => {
    if (useServerResults) {
      return apiResponse.results.map((item) => {
        const base = recordById.get(item.id);
        const record: SearchRecord = base || {
          id: item.id,
          slug: item.slug,
          bookId: item.bookId,
          categoryId: item.categoryId,
          categoryName: item.categoryName,
          title: item.title,
          romanTitle: item.romanTitle,
          firstLine: item.firstLine,
          pageNumber: item.pageNumber,
          pageLabel: item.pageLabel,
          bhajanNumber: item.bhajanNumber,
          alternateSpellings: [],
          tags: item.tags,
          normalizedLyricsSnippet: item.snippet,
          fullLyricsText: "",
          fullRomanLyricsText: "",
          hasHindi: item.hasHindi,
          hasRoman: item.hasRoman,
          displayOrder: 0,
          isDemo: false,
        };
        return {
          record,
          snippet: item.snippet,
          matchedTerms: item.matchedTerms,
        };
      });
    }

    const start = (currentPage - 1) * PAGE_SIZE;
    return localFilteredResults.slice(start, start + PAGE_SIZE).map(({ record }) => ({
      record,
      snippet: undefined as string | undefined,
      matchedTerms: [] as string[],
    }));
  }, [useServerResults, apiResponse, recordById, localFilteredResults, currentPage]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      setAutocompleteOpen(false);
      setAcActiveIndex(-1);
      return;
    }
    if (e.key === "ArrowDown" && autocompleteItems.length > 0) {
      e.preventDefault();
      setAutocompleteOpen(true);
      setAcActiveIndex((prev) => (prev + 1) % autocompleteItems.length);
      return;
    }
    if (e.key === "ArrowUp" && autocompleteItems.length > 0) {
      e.preventDefault();
      setAcActiveIndex((prev) =>
        prev <= 0 ? autocompleteItems.length - 1 : prev - 1
      );
      return;
    }
    if (e.key === "Enter" && autocompleteOpen && acActiveIndex >= 0) {
      const picked = autocompleteItems[acActiveIndex];
      if (picked) {
        e.preventDefault();
        setAutocompleteOpen(false);
        setAcActiveIndex(-1);
        if (picked.type === "title" && picked.slug) {
          router.push(`/bhajans/${picked.slug}`);
        } else {
          handleQueryChange(picked.text, false);
        }
      }
    }
  };

  const correction = apiResponse?.correction;
  const suggestions = apiResponse?.suggestions;

  return (
    <div className="space-y-6">
      {/* Search Header Bar */}
      <div className="bg-white p-4 sm:p-6 rounded-2xl border border-stone-200/90 shadow-sm space-y-4">
        <div ref={searchBoxRef} className="relative">
          <label htmlFor="bhajan-search-input" className="sr-only">
            Search bhajans by title, Roman title, lyrics, alternate spellings, or tags
          </label>
          <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
            {isSearching ? (
              <Loader2 className="h-5 w-5 text-amber-600 animate-spin" aria-hidden="true" />
            ) : (
              <Search className="h-5 w-5 text-stone-400" aria-hidden="true" />
            )}
          </div>
          <input
            ref={searchInputRef}
            id="bhajan-search-input"
            type="search"
            value={filters.query}
            onChange={(e) => {
              handleQueryChange(e.target.value, false);
              setAutocompleteOpen(true);
              setAcActiveIndex(-1);
            }}
            onFocus={() => setAutocompleteOpen(true)}
            onKeyDown={handleKeyDown}
            placeholder="Search by title (हिंदी / Roman), first line, lyrics, or tags..."
            className="block w-full pl-11 pr-10 py-3 text-stone-900 bg-stone-50/70 border border-stone-200 rounded-xl text-sm sm:text-base focus:outline-none focus:ring-2 focus:ring-amber-500 focus:bg-white placeholder-stone-400 transition-colors"
            autoComplete="off"
          />
          {filters.query && (
            <button
              type="button"
              onClick={handleClearQuery}
              className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-stone-400 hover:text-stone-700 focus:outline-none"
              aria-label="Clear search input"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          )}

          {/* Autocomplete Dropdown */}
          {autocompleteOpen &&
            filters.query.trim().length >= 2 &&
            autocompleteItems.length > 0 && (
              <div
                onMouseDown={(e) => e.preventDefault()}
                className="absolute left-0 right-0 top-full mt-1.5 z-40 bg-white rounded-xl border border-stone-200 shadow-xl overflow-hidden divide-y divide-stone-100"
              >
                {autocompleteItems.map((ac, idx) => {
                  const active = idx === acActiveIndex;
                  return (
                    <button
                      key={`${ac.type}-${ac.normalized}`}
                      type="button"
                      onMouseEnter={() => {
                        if (ac.type === "title" && ac.slug) router.prefetch(`/bhajans/${ac.slug}`);
                      }}
                      onClick={() => {
                        setAutocompleteOpen(false);
                        setAcActiveIndex(-1);
                        if (ac.type === "title" && ac.slug) {
                          router.push(`/bhajans/${ac.slug}`);
                        } else {
                          handleQueryChange(ac.text, false);
                        }
                      }}
                      className={`w-full px-4 py-2.5 text-left text-sm flex items-center justify-between transition-colors ${
                        active
                          ? "bg-amber-50 text-amber-950 font-semibold"
                          : "hover:bg-stone-50 text-stone-800"
                      }`}
                    >
                      <span className="flex items-center gap-2 truncate">
                        <Search className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                        <span className="truncate">{ac.text}</span>
                      </span>
                      {ac.subtitle && (
                        <span className="text-[11px] text-stone-400 shrink-0 ml-2">
                          {ac.subtitle}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
        </div>

        {/* Google-Style Spell Correction / Did You Mean Banner */}
        {useServerResults && correction?.applied && correction.showingResultsFor && (
          <div className="px-4 py-2.5 rounded-xl bg-amber-50/90 border border-amber-200/80 text-xs sm:text-sm flex flex-wrap items-center gap-x-5 gap-y-1">
            <span className="text-stone-800">
              Showing results for{" "}
              <strong className="text-amber-950 font-bold">
                {correction.showingResultsFor}
              </strong>
            </span>
            {correction.searchInsteadFor && (
              <button
                type="button"
                onClick={() => handleQueryChange(correction.searchInsteadFor!, true)}
                className="text-amber-800 hover:underline font-medium"
              >
                Search instead for &ldquo;{correction.searchInsteadFor}&rdquo;
              </button>
            )}
          </div>
        )}

        {useServerResults && !correction?.applied && correction?.didYouMean && (
          <div className="px-4 py-2 rounded-xl bg-amber-50/60 border border-amber-200/60 text-xs sm:text-sm flex items-center gap-2">
            <span className="text-stone-600">Did you mean:</span>
            <button
              type="button"
              onClick={() => handleQueryChange(correction.didYouMean!, false)}
              className="font-bold italic text-amber-900 hover:underline"
            >
              {correction.didYouMean}
            </button>
          </div>
        )}

        {/* Quick controls bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-stone-100 text-xs sm:text-sm">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileFiltersOpen(!mobileFiltersOpen)}
              className="lg:hidden inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-stone-300 bg-stone-50 font-medium text-stone-700 hover:bg-stone-100"
              aria-expanded={mobileFiltersOpen}
            >
              <Filter className="w-4 h-4 text-amber-700" aria-hidden="true" />
              <span>Filters {isFiltered && "(Active)"}</span>
            </button>

            <span className="text-stone-600 font-medium">
              <strong className="text-stone-900">{totalCount}</strong>{" "}
              {totalCount === 1 ? "bhajan found" : "bhajans found"}
              {totalPages > 1 && (
                <span className="text-stone-400 font-normal ml-1.5">
                  (Page {currentPage} of {totalPages})
                </span>
              )}
            </span>
          </div>

          <div className="flex items-center gap-2 ml-auto">
            <label htmlFor="sort-select" className="text-stone-500 font-medium hidden sm:inline">
              Sort by:
            </label>
            <select
              id="sort-select"
              value={filters.sortBy}
              onChange={(e) => handleSortChange(e.target.value as FilterState["sortBy"])}
              className="bg-stone-50 border border-stone-200 text-stone-800 text-xs sm:text-sm rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-amber-500"
            >
              <option value="relevance">Relevance</option>
              <option value="title">Title (A-Z)</option>
              <option value="order">Original Order</option>
            </select>

            {isFiltered && (
              <button
                type="button"
                onClick={handleResetAll}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-amber-800 hover:text-amber-950 hover:bg-amber-50 rounded-lg transition-colors font-medium"
                title="Reset all filters and query"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Main Grid: Filters Sidebar + Results */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 items-start">
        {/* Filters Panel (Desktop sidebar & Mobile collapsible) */}
        <aside
          className={`lg:block bg-white p-5 rounded-2xl border border-stone-200/90 shadow-sm space-y-6 ${
            mobileFiltersOpen ? "block" : "hidden"
          }`}
          aria-label="Filter Options"
        >
          <div className="flex items-center justify-between pb-3 border-b border-stone-100">
            <div className="flex items-center gap-2 font-semibold text-stone-900 text-sm">
              <SlidersHorizontal className="w-4 h-4 text-amber-600" aria-hidden="true" />
              <span>Multi-Filters</span>
            </div>
            {isFiltered && (
              <button
                type="button"
                onClick={handleResetAll}
                className="text-xs text-amber-700 hover:text-amber-900 font-medium underline"
              >
                Clear all
              </button>
            )}
          </div>

          {/* Dimension 0: Book Edition (Optional Filter — Default: All Books) */}
          <fieldset className="space-y-2 pb-4 border-b border-stone-100">
            <legend className="text-xs font-semibold text-stone-700 uppercase tracking-wider mb-2">
              Book Edition
            </legend>
            <div className="grid grid-cols-1 gap-1.5 text-xs">
              {BOOK_FILTER_OPTIONS.map((bookOpt) => {
                const active = (filters.bookId || "all") === bookOpt.id;
                return (
                  <button
                    key={bookOpt.id}
                    type="button"
                    onClick={() => handleBookChange(bookOpt.id)}
                    className={`py-2 px-3 rounded-lg border text-left font-medium transition-colors flex items-center justify-between ${
                      active
                        ? "bg-amber-600 text-white border-amber-600 shadow-sm"
                        : "bg-stone-50 text-stone-700 border-stone-200 hover:bg-stone-100"
                    }`}
                  >
                    <span>{bookOpt.label}</span>
                    <span className={`text-[10px] ${active ? "text-amber-100" : "text-stone-400"}`}>
                      {bookOpt.hiLabel}
                    </span>
                  </button>
                );
              })}
            </div>
          </fieldset>

          {/* Dimension 1: Categories (OR) */}
          <fieldset className="space-y-2">
            <legend className="text-xs font-semibold text-stone-700 uppercase tracking-wider mb-2">
              Categories ({sidebarCategories.length})
            </legend>
            <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
              {sidebarCategories.map((cat) => {
                const checked = filters.categories.includes(cat.id);
                const sindhi = isSindhiEdition(cat.bookId);
                return (
                  <label
                    key={cat.id}
                    className={`flex items-center justify-between p-2 rounded-lg cursor-pointer text-xs sm:text-sm transition-colors ${
                      checked
                        ? "bg-amber-50 text-amber-950 font-semibold border border-amber-200"
                        : "text-stone-700 hover:bg-stone-50 border border-transparent"
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleCategory(cat.id)}
                        className="sr-only"
                      />
                      <div
                        className={`w-4 h-4 shrink-0 rounded flex items-center justify-center border transition-colors ${
                          checked
                            ? "bg-amber-600 border-amber-600 text-white"
                            : "border-stone-300 bg-white"
                        }`}
                      >
                        {checked && <Check className="w-3 h-3" />}
                      </div>
                      <span className="truncate">{cat.name}</span>
                    </div>
                    <span className="text-[10px] text-stone-400 font-normal shrink-0 ml-1">
                      {(!filters.bookId || filters.bookId === "all") && sindhi
                        ? "Sindhi"
                        : cat.romanName}
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          {/* Dimension 2: Available Script */}
          <fieldset className="space-y-2 pt-2 border-t border-stone-100">
            <legend className="text-xs font-semibold text-stone-700 uppercase tracking-wider mb-2">
              Available Script
            </legend>
            <div className="grid grid-cols-2 gap-1.5 text-xs">
              {(
                [
                  { id: "all", label: "All Scripts" },
                  { id: "hindi", label: "Devanagari" },
                  { id: "roman", label: "Roman" },
                  { id: "both", label: "Both" },
                ] as const
              ).map((scriptOpt) => (
                <button
                  key={scriptOpt.id}
                  type="button"
                  onClick={() => handleScriptChange(scriptOpt.id)}
                  className={`py-1.5 px-2 rounded-lg border text-center font-medium transition-colors ${
                    filters.script === scriptOpt.id
                      ? "bg-amber-600 text-white border-amber-600 shadow-sm"
                      : "bg-stone-50 text-stone-700 border-stone-200 hover:bg-stone-100"
                  }`}
                >
                  {scriptOpt.label}
                </button>
              ))}
            </div>
          </fieldset>

          {/* Dimension 3: Tags (OR) */}
          {allTags.length > 0 && (
            <fieldset className="space-y-2 pt-2 border-t border-stone-100">
              <legend className="text-xs font-semibold text-stone-700 uppercase tracking-wider mb-2">
                Themes & Tags (OR)
              </legend>
              <div className="flex flex-wrap gap-1.5">
                {allTags.map((tag) => {
                  const active = filters.tags.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => toggleTag(tag)}
                      className={`text-xs px-2.5 py-1 rounded-full border transition-colors ${
                        active
                          ? "bg-amber-700 text-white border-amber-700 font-medium"
                          : "bg-stone-100 text-stone-700 border-stone-200 hover:bg-stone-200/70"
                      }`}
                    >
                      #{tag}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          )}
        </aside>

        {/* Results Grid */}
        <section className="lg:col-span-3 space-y-5" aria-label="Search and Filter Results">
          {/* Loading Skeleton */}
          {isSearching && displayCards.length === 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {[1, 2, 3, 4].map((n) => (
                <div
                  key={n}
                  className="bg-white rounded-2xl p-6 border border-stone-200 animate-pulse space-y-3"
                >
                  <div className="h-4 bg-stone-200 rounded w-1/3" />
                  <div className="h-6 bg-stone-200 rounded w-3/4" />
                  <div className="h-14 bg-stone-100 rounded w-full" />
                </div>
              ))}
            </div>
          ) : displayCards.length > 0 ? (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {displayCards.map(({ record, snippet, matchedTerms }) => (
                  <BhajanCard
                    key={record.id}
                    bhajan={record}
                    snippet={snippet}
                    matchedTerms={matchedTerms}
                    onCardClick={trackClick}
                  />
                ))}
              </div>

              {/* Google-Style Related Searches Strip */}
              {useServerResults &&
                suggestions &&
                (suggestions.relatedQueries.length > 0 ||
                  suggestions.alternativeSpellings.length > 0) && (
                  <div className="bg-white rounded-2xl p-4 border border-stone-200/90 shadow-xs space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-600 uppercase tracking-wider">
                      <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                      <span>Related Devotional Searches</span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {Array.from(
                        new Set([
                          ...suggestions.alternativeSpellings,
                          ...suggestions.relatedQueries,
                        ])
                      )
                        .slice(0, 6)
                        .map((rel) => (
                          <button
                            key={rel}
                            type="button"
                            onClick={() => handleQueryChange(rel, false)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-stone-50 hover:bg-amber-50 text-stone-700 hover:text-amber-950 border border-stone-200 hover:border-amber-300 transition-colors"
                          >
                            <Search className="w-3 h-3 text-stone-400" />
                            <span>{rel}</span>
                          </button>
                        ))}
                    </div>
                  </div>
                )}

              {/* Pagination Controls */}
              {totalPages > 1 && (
                <div className="flex items-center justify-between bg-white px-4 py-3 rounded-xl border border-stone-200 text-xs sm:text-sm">
                  <button
                    type="button"
                    disabled={currentPage <= 1}
                    onClick={() => handlePageChange(currentPage - 1)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-stone-200 font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-40 disabled:pointer-events-none"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    <span>Previous</span>
                  </button>

                  <span className="text-stone-600 font-medium">
                    Page <strong className="text-stone-900">{currentPage}</strong> of{" "}
                    <strong className="text-stone-900">{totalPages}</strong>
                  </span>

                  <button
                    type="button"
                    disabled={currentPage >= totalPages}
                    onClick={() => handlePageChange(currentPage + 1)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-stone-200 font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-40 disabled:pointer-events-none"
                  >
                    <span>Next</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="bg-white rounded-2xl p-8 sm:p-12 text-center border border-dashed border-stone-300">
              <div className="w-12 h-12 rounded-full bg-amber-50 text-amber-700 flex items-center justify-center mx-auto mb-4">
                <Search className="w-6 h-6" aria-hidden="true" />
              </div>
              <h3 className="text-lg font-serif font-bold text-stone-900 mb-2">
                No devotional bhajans found
              </h3>
              <p className="text-sm text-stone-500 max-w-md mx-auto mb-4">
                We couldn&apos;t find any bhajans matching your current search query and filters.
              </p>

              {/* Zero-result alternatives */}
              {useServerResults &&
                suggestions?.zeroResultAlternatives &&
                suggestions.zeroResultAlternatives.length > 0 && (
                  <div className="mb-6 space-y-2">
                    <p className="text-xs font-semibold text-stone-600">
                      Try one of these database terms instead:
                    </p>
                    <div className="flex flex-wrap justify-center gap-2">
                      {suggestions.zeroResultAlternatives.map((alt) => (
                        <button
                          key={alt}
                          type="button"
                          onClick={() => handleQueryChange(alt, false)}
                          className="px-3 py-1.5 rounded-full text-xs font-medium bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200"
                        >
                          {alt}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

              <button
                type="button"
                onClick={handleResetAll}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-medium text-sm transition-colors shadow-sm"
              >
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
                <span>Reset all filters</span>
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
