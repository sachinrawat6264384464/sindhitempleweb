"use client";

import { useState, useMemo, useRef, useEffect, useCallback } from "react";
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
import { Category } from "@/lib/types";
import type {
  AutocompleteSuggestion,
  SearchApiResponse,
} from "@/lib/search-engine/types";
import { HighlightText } from "./HighlightText";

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

export default function HeroBhajanSearch({
  categories,
  totalBhajans,
}: HeroBhajanSearchProps) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [noCorrect, setNoCorrect] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [autocompleteItems, setAutocompleteItems] = useState<AutocompleteSuggestion[]>([]);
  const [searchResponse, setSearchResponse] = useState<SearchApiResponse | null>(null);
  const [activeIndex, setActiveIndex] = useState<number>(-1);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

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

  // Debounced autocomplete + Neon PostgreSQL instant search with AbortController cancellation
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed && selectedCategory === "all") {
      setAutocompleteItems([]);
      setSearchResponse(null);
      setIsLoading(false);
      return;
    }

    const controller = new AbortController();
    setIsLoading(true);
    setActiveIndex(-1);

    const timer = setTimeout(async () => {
      try {
        const catParam =
          selectedCategory !== "all"
            ? `&categories=${encodeURIComponent(selectedCategory)}`
            : "";
        const ncParam = noCorrect ? "&noCorrect=1" : "";

        const searchPromise = fetch(
          `/api/search?q=${encodeURIComponent(trimmed)}&limit=7${catParam}${ncParam}`,
          { signal: controller.signal }
        ).then((r) => (r.ok ? r.json() : null));

        const acPromise =
          trimmed.length >= 2
            ? fetch(
                `/api/search/autocomplete?q=${encodeURIComponent(trimmed)}&limit=5${catParam}`,
                { signal: controller.signal }
              ).then((r) => (r.ok ? r.json() : null))
            : Promise.resolve(null);

        const [sData, acData] = await Promise.all([searchPromise, acPromise]);
        if (controller.signal.aborted) return;

        if (sData) setSearchResponse(sData as SearchApiResponse);
        if (acData && Array.isArray(acData.suggestions)) {
          setAutocompleteItems(acData.suggestions);
        } else {
          setAutocompleteItems([]);
        }
      } catch (err) {
        if ((err as Error)?.name !== "AbortError") {
          setSearchResponse(null);
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    }, 170);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, selectedCategory, noCorrect]);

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
          resultCount: searchResponse?.total ?? 0,
          correctionAccepted: searchResponse?.correction.applied ? !noCorrect : null,
        }),
      }).catch(() => {});
    },
    [query, searchResponse, noCorrect]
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

  const displayResults = useMemo(
    () => searchResponse?.results.slice(0, 7) ?? [],
    [searchResponse]
  );

  // Unified keyboard navigation list: autocomplete items first (except exact title duplicates), then bhajan results
  const visibleAutocomplete = useMemo(
    () => autocompleteItems.filter((a) => a.type !== "title").slice(0, 4),
    [autocompleteItems]
  );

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

      if (query.trim() || selectedCategory !== "all") {
        e.preventDefault();
        setIsFocused(false);
        const catParam =
          selectedCategory !== "all" ? `&categories=${selectedCategory}` : "";
        const ncParam = noCorrect ? "&noCorrect=1" : "";
        router.push(`/bhajans?q=${encodeURIComponent(query.trim())}${catParam}${ncParam}`);
      }
    }
  };

  const showDropdown = isFocused && (query.trim().length > 0 || selectedCategory !== "all");
  const totalCount = searchResponse?.total ?? 0;
  const correction = searchResponse?.correction;

  return (
    <div ref={containerRef} className="relative w-full max-w-3xl mx-auto mt-4 text-left">
      {/* Search Bar with Category Dropdown */}
      <div
        className={`relative flex flex-col sm:flex-row items-stretch bg-white rounded-2xl sm:rounded-full border-2 transition-all shadow-md ${
          isFocused
            ? "border-[#e5be8d] ring-4 ring-[#f9d5a6]/40 shadow-lg"
            : "border-[#e5be8d]/80 hover:border-[#f9d5a6]"
        }`}
      >
        {/* Category Dropdown */}
        <div className="relative sm:border-r border-[#e5be8d]/60 sm:max-w-[210px] shrink-0 border-b sm:border-b-0">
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
            className="w-full h-full py-3 sm:py-3.5 pl-4 pr-9 bg-transparent text-xs sm:text-sm font-semibold text-stone-800 focus:outline-none appearance-none cursor-pointer rounded-t-2xl sm:rounded-l-full sm:rounded-tr-none hover:bg-[#f9d5a6]/15 transition-colors"
          >
            <option value="all">सभी 25 राग ({totalBhajans} भजन)</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </select>
          <ChevronDown
            className="w-4 h-4 text-stone-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
        </div>

        {/* Text Input Field */}
        <div className="relative flex-1 flex items-center">
          <div className="pl-4 sm:pl-3 pointer-events-none text-[#8a4b12]">
            {isLoading ? (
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
            placeholder="भजन शीर्षक, टेक, या बोल का कोई भी शब्द खोजें..."
            className="w-full py-3.5 pl-3 pr-10 bg-transparent text-sm sm:text-base text-stone-900 placeholder:text-stone-400 focus:outline-none font-medium"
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
              className="p-1.5 mr-2 text-stone-400 hover:text-stone-700 rounded-full hover:bg-stone-100 transition-colors"
              aria-label="Clear search query"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Search Action Button */}
        <div className="p-1 sm:p-1.5 flex items-center justify-end">
          <Link
            href={
              query.trim() || selectedCategory !== "all"
                ? `/bhajans?q=${encodeURIComponent(query.trim())}${
                    selectedCategory !== "all" ? `&categories=${selectedCategory}` : ""
                  }${noCorrect ? "&noCorrect=1" : ""}`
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
      <div className="flex flex-wrap items-center gap-1.5 mt-2.5 px-2">
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#8a4b12]">
          <Sparkles className="w-3 h-3" />
          <span>सुझाव:</span>
        </span>
        {POPULAR_SUGGESTIONS.map((item, idx) => (
          <button
            key={idx}
            type="button"
            onClick={() => handleSuggestionClick(item)}
            className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-white/90 hover:bg-[#f9d5a6]/40 text-stone-700 hover:text-[#381c09] border border-[#e5be8d]/70 transition-colors shadow-2xs"
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Floating Google-Like Autocomplete & Results Dropdown */}
      {showDropdown && (
        <div
          className="absolute left-0 right-0 top-full mt-2 z-50 bg-white rounded-2xl border border-[#e5be8d] shadow-2xl overflow-hidden"
          role="listbox"
        >
          {/* Header Bar */}
          <div className="px-4 py-2.5 bg-[#f9d5a6]/25 border-b border-[#e5be8d]/60 flex items-center justify-between text-xs">
            <span className="font-semibold text-[#3b1e06] flex items-center gap-1.5">
              <Music2 className="w-3.5 h-3.5 text-[#8a4b12]" />
              <span>
                {isLoading && !searchResponse
                  ? "खोजा जा रहा है..."
                  : `${totalCount} भजन मिले ${selectedCategory !== "all" ? "(राग में)" : ""}`}
              </span>
            </span>
            <span className="text-stone-500 text-[11px] hidden sm:inline">
              ↑↓ नेविगेट करें • Enter चुनें • Esc बंद करें
            </span>
          </div>

          {/* Google-Style Spell Correction / Did You Mean Bar */}
          {correction?.applied && correction.showingResultsFor && (
            <div className="px-4 py-2 bg-amber-50/90 border-b border-amber-200/70 text-xs flex flex-wrap items-center gap-x-4 gap-y-1">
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
            <div className="px-4 py-2 bg-amber-50/60 border-b border-amber-200/60 text-xs flex items-center gap-2">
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
            <div className="px-3 py-2 bg-stone-50/70 border-b border-stone-100 flex flex-wrap items-center gap-1.5">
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
                    <Search className="w-3 h-3 opacity-60" />
                    <span>{ac.text}</span>
                    {ac.subtitle && (
                      <span
                        className={`text-[10px] ${
                          isSelected ? "text-amber-100" : "text-stone-400"
                        }`}
                      >
                        · {ac.subtitle}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* Loading Skeleton */}
          {isLoading && displayResults.length === 0 ? (
            <div className="p-4 space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="animate-pulse space-y-2 p-2">
                  <div className="h-4 bg-stone-200 rounded w-1/3" />
                  <div className="h-3 bg-stone-100 rounded w-2/3" />
                </div>
              ))}
            </div>
          ) : displayResults.length > 0 ? (
            <div className="max-h-[380px] overflow-y-auto divide-y divide-stone-100">
              {displayResults.map((bhajan, idx) => {
                const navIdx = visibleAutocomplete.length + idx;
                const isSelected = activeIndex === navIdx;
                return (
                  <button
                    key={bhajan.id}
                    type="button"
                    onClick={() => handleSelectBhajan(bhajan.slug, bhajan.id)}
                    className={`w-full p-3.5 sm:p-4 text-left transition-colors flex items-start justify-between gap-3 group ${
                      isSelected ? "bg-[#f9d5a6]/30" : "hover:bg-[#f9d5a6]/15"
                    }`}
                  >
                    <div className="space-y-1 overflow-hidden">
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-[#f9d5a6]/30 text-[#4a2a0d] border border-[#e5be8d]/60 shrink-0">
                          {bhajan.categoryName}
                        </span>
                        <h4 className="font-serif text-base sm:text-lg font-bold text-stone-900 group-hover:text-[#7a3e0f] transition-colors truncate">
                          <HighlightText text={bhajan.title} terms={bhajan.matchedTerms} />
                        </h4>
                      </div>
                      <p className="text-xs text-stone-500 italic truncate pl-1">
                        <HighlightText
                          text={bhajan.romanTitle}
                          terms={bhajan.matchedTerms}
                        />
                      </p>

                      {bhajan.snippet && (
                        <p className="text-xs text-stone-700 bg-stone-50 p-1.5 px-2.5 rounded-md border-l-2 border-[#e5be8d] font-serif leading-relaxed line-clamp-2">
                          <span className="text-[10px] uppercase font-sans font-semibold text-[#8a4b12] mr-1 block sm:inline">
                            लिरिक्स पंक्ति:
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
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="p-8 text-center space-y-3">
              <p className="font-serif text-base font-bold text-stone-800">
                कोई भजन नहीं मिला (&ldquo;{query}&rdquo;)
              </p>
              <p className="text-xs text-stone-500 max-w-sm mx-auto">
                कृपया शब्द की वर्तनी जांचें, कोई अन्य शब्द टाइप करें, या नीचे दिए सुझाव चुनें।
              </p>
              {searchResponse?.suggestions?.zeroResultAlternatives &&
                searchResponse.suggestions.zeroResultAlternatives.length > 0 && (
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

          {/* View All in Library Footer */}
          {totalCount > 7 && (
            <div className="p-2.5 bg-stone-50 border-t border-stone-200 text-center">
              <Link
                href={`/bhajans?q=${encodeURIComponent(query.trim())}${
                  selectedCategory !== "all" ? `&categories=${selectedCategory}` : ""
                }${noCorrect ? "&noCorrect=1" : ""}`}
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
