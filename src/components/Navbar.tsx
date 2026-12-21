"use client";

import { useState, useRef, useEffect } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { Menu, X, Instagram, Youtube, ChevronDown, Music2 } from "lucide-react";
import { SITE_CONFIG } from "@/lib/config";
import {
  BookFilterValue,
  HINDI_BOOK_ID,
  SINDHI_BOOK_ID,
  isSindhiEdition,
} from "@/lib/books";
import type { NavCategoryItem } from "@/lib/content";

interface NavbarProps {
  categories?: NavCategoryItem[];
  totalBhajans?: number;
}

export default function Navbar({ categories = [], totalBhajans = 1597 }: NavbarProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [raagDropdownOpen, setRaagDropdownOpen] = useState(false);
  const [mobileRaagsOpen, setMobileRaagsOpen] = useState(false);
  const [raagEditionFilter, setRaagEditionFilter] = useState<BookFilterValue>("all");
  const dropdownRef = useRef<HTMLDivElement>(null);
  const pathname = usePathname();

  const countLabel = totalBhajans > 0 ? totalBhajans : 1597;
  const libraryLabel = `Bhajan Library (${countLabel})`;
  const raagLabel = `Raag (${categories.length || 52})`;
  const hindiCount = categories.filter((c) => !isSindhiEdition(c.bookId)).length;
  const sindhiCount = categories.filter((c) => isSindhiEdition(c.bookId)).length;
  const visibleRaags = categories.filter((c) =>
    raagEditionFilter === "all" ? true : c.bookId === raagEditionFilter
  );

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setRaagDropdownOpen(false);
      }
    }
    function handleEsc(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setRaagDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleEsc);
    };
  }, []);

  // Close menus on route change
  useEffect(() => {
    setRaagDropdownOpen(false);
    setMobileMenuOpen(false);
  }, [pathname]);

  const isCategoryRoute = pathname.startsWith("/categories/");
  const navItemClass = (active: boolean) =>
    `px-3 py-1.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${active
      ? "bg-[#f9d5a6]/60 text-stone-900 font-semibold border border-[#e5be8d]"
      : "text-stone-700 hover:text-stone-900 hover:bg-[#f9d5a6]/20"
    }`;

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-[#f9d5a6]/70 shadow-xs transition-shadow">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          {/* Logo & Brand */}
          <Link
            href="/"
            className="flex items-center gap-2.5 sm:gap-3 text-stone-900 group py-1 min-w-0"
            aria-label={`${SITE_CONFIG.name} Home`}
          >
            <div className="relative w-9 h-9 sm:w-11 sm:h-11 shrink-0 rounded-full overflow-hidden border border-[#e5be8d] shadow-xs group-hover:scale-105 transition-transform bg-[#f9d5a6]/30">
              <Image
                src="/image.png"
                alt="Amrapur Darbar Logo"
                fill
                sizes="44px"
                className="object-cover"
                priority
              />
            </div>
            <div className="flex flex-col min-w-0">
              <span className="font-serif text-base sm:text-xl font-bold tracking-tight text-stone-900 group-hover:text-amber-800 transition-colors block leading-tight truncate">
                सिंधी भजन
              </span>
              <span className="text-[10px] sm:text-xs text-amber-900/90 font-medium tracking-wide truncate">
                Shri Amarapur Vaani
              </span>
            </div>
          </Link>

          {/* Desktop Navigation */}
          <nav className="hidden lg:flex items-center gap-1.5" aria-label="Main Navigation">
            <Link href="/" className={navItemClass(pathname === "/")}>
              Home
            </Link>

            <Link
              href="/bhajans"
              className={navItemClass(
                pathname === "/bhajans" || pathname.startsWith("/bhajans/")
              )}
            >
              {libraryLabel}
            </Link>

            {/* Single Unified "Raag" Dropdown containing all 25 Raags */}
            <div className="relative" ref={dropdownRef}>
              <button
                type="button"
                onClick={() => setRaagDropdownOpen((o) => !o)}
                aria-expanded={raagDropdownOpen}
                aria-haspopup="menu"
                className={`inline-flex items-center gap-1.5 ${navItemClass(isCategoryRoute)}`}
              >
                <Music2 className="w-3.5 h-3.5 text-[#8a4b12]" aria-hidden="true" />
                <span>{raagLabel}</span>
                <ChevronDown
                  className={`w-4 h-4 transition-transform ${raagDropdownOpen ? "rotate-180" : ""
                    }`}
                  aria-hidden="true"
                />
              </button>

              {raagDropdownOpen && (
                <div
                  role="menu"
                  aria-label="All Classical Raags"
                  className="absolute left-1/2 -translate-x-1/2 top-full mt-2 w-[600px] max-w-[92vw] bg-white rounded-2xl border border-[#e5be8d] shadow-2xl p-3 z-50"
                >
                  <div className="px-2 pb-2.5 mb-2 border-b border-stone-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-[#3b1e06]">
                      शास्त्रीय राग व खंड ({visibleRaags.length})
                    </span>
                    <div className="flex items-center gap-1 bg-stone-100 p-0.5 rounded-lg">
                      {(
                        [
                          { id: "all", label: `All (${categories.length})` },
                          { id: HINDI_BOOK_ID, label: `Hindi (${hindiCount})` },
                          { id: SINDHI_BOOK_ID, label: `Sindhi (${sindhiCount})` },
                        ] as { id: BookFilterValue; label: string }[]
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setRaagEditionFilter(tab.id)}
                          className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                            raagEditionFilter === tab.id
                              ? "bg-[#f9d5a6] text-[#381c09] shadow-2xs"
                              : "text-stone-600 hover:text-stone-900"
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                    <Link
                      href="/bhajans"
                      onClick={() => setRaagDropdownOpen(false)}
                      className="text-[#8a4b12] hover:underline font-semibold"
                    >
                      Library →
                    </Link>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 max-h-[65vh] overflow-y-auto pr-1">
                    {visibleRaags.map((cat) => {
                      const active = pathname === `/categories/${cat.slug}`;
                      const sindhi = isSindhiEdition(cat.bookId);
                      return (
                        <Link
                          key={cat.id}
                          href={`/categories/${cat.slug}`}
                          role="menuitem"
                          onClick={() => setRaagDropdownOpen(false)}
                          className={`flex items-center justify-between px-3 py-2 rounded-xl text-xs transition-colors border ${active
                            ? "bg-[#f9d5a6]/55 border-[#e5be8d] text-[#381c09] font-bold"
                            : "border-transparent hover:bg-[#f9d5a6]/25 hover:border-[#e5be8d]/50 text-stone-800"
                            }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-serif font-bold text-sm truncate">
                                {cat.name}
                              </span>
                              {raagEditionFilter === "all" && (
                                <span
                                  className={`shrink-0 px-1 py-0.2 rounded text-[9px] font-semibold ${
                                    sindhi
                                      ? "bg-amber-100 text-amber-900"
                                      : "bg-stone-100 text-stone-600"
                                  }`}
                                >
                                  {sindhi ? "Sindhi" : "Hindi"}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-stone-500 truncate">
                              {cat.romanName}
                            </div>
                          </div>
                          {cat.bhajanCount > 0 && (
                            <span className="ml-2 shrink-0 px-1.5 py-0.5 rounded-md bg-stone-100 text-stone-600 text-[10px] font-semibold">
                              {cat.bhajanCount}
                            </span>
                          )}
                        </Link>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <Link
              href="/about"
              className={navItemClass(pathname === "/about")}
            >
              About
            </Link>
          </nav>

          {/* Social Links & Mobile Menu Toggle */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <div className="hidden sm:flex items-center gap-1.5 border-r border-[#e5be8d]/60 pr-2 mr-1">
              <a
                href={SITE_CONFIG.socialLinks.instagram}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Amrapur Darbar on Instagram"
                className="p-1.5 text-stone-600 hover:text-pink-600 hover:bg-pink-50 rounded-full transition-colors"
                title="Follow Amrapur Darbar on Instagram"
              >
                <Instagram className="w-4 h-4" />
              </a>
              <a
                href={SITE_CONFIG.socialLinks.youtube}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Amrapur Darbar on YouTube"
                className="p-1.5 text-stone-600 hover:text-red-600 hover:bg-red-50 rounded-full transition-colors"
                title="Subscribe to Amrapur Darbar on YouTube"
              >
                <Youtube className="w-4 h-4" />
              </a>
            </div>

            <button
              type="button"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="lg:hidden p-2 rounded-lg text-stone-700 hover:bg-[#f9d5a6]/30 focus:outline-none focus:ring-2 focus:ring-[#f9d5a6]"
              aria-expanded={mobileMenuOpen}
              aria-label="Toggle mobile menu"
            >
              {mobileMenuOpen ? (
                <X className="w-6 h-6" aria-hidden="true" />
              ) : (
                <Menu className="w-6 h-6" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Menu Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden border-t border-[#f9d5a6]/70 bg-white px-4 pt-3 pb-5 shadow-xl max-h-[82vh] overflow-y-auto">
          <nav className="flex flex-col gap-1.5" aria-label="Mobile Navigation">
            <Link
              href="/"
              onClick={() => setMobileMenuOpen(false)}
              className={`px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${pathname === "/"
                ? "bg-[#f9d5a6]/60 text-stone-900 font-semibold border border-[#e5be8d]"
                : "text-stone-700 hover:bg-[#f9d5a6]/20"
                }`}
            >
              Home
            </Link>

            <Link
              href="/bhajans"
              onClick={() => setMobileMenuOpen(false)}
              className={`px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${pathname === "/bhajans" || pathname.startsWith("/bhajans/")
                ? "bg-[#f9d5a6]/60 text-stone-900 font-semibold border border-[#e5be8d]"
                : "text-stone-700 hover:bg-[#f9d5a6]/20"
                }`}
            >
              {libraryLabel}
            </Link>

            {/* Mobile Raag Dropdown Accordion */}
            <div className="rounded-lg border border-[#e5be8d]/50 overflow-hidden bg-[#FAF8F5]">
              <button
                type="button"
                onClick={() => setMobileRaagsOpen((o) => !o)}
                aria-expanded={mobileRaagsOpen}
                className={`w-full flex items-center justify-between px-3 py-2.5 text-sm font-semibold transition-colors ${isCategoryRoute
                  ? "bg-[#f9d5a6]/50 text-[#381c09]"
                  : "text-stone-800 hover:bg-[#f9d5a6]/20"
                  }`}
              >
                <span className="inline-flex items-center gap-2">
                  <Music2 className="w-4 h-4 text-[#8a4b12]" aria-hidden="true" />
                  <span>{raagLabel}</span>
                </span>
                <ChevronDown
                  className={`w-4 h-4 transition-transform ${mobileRaagsOpen ? "rotate-180" : ""
                    }`}
                />
              </button>

              {mobileRaagsOpen && (
                <div className="border-t border-[#e5be8d]/40 bg-white">
                  <div className="flex items-center gap-1 p-2 border-b border-stone-100 bg-stone-50">
                    {(
                      [
                        { id: "all", label: `All (${categories.length})` },
                        { id: HINDI_BOOK_ID, label: `Hindi (${hindiCount})` },
                        { id: SINDHI_BOOK_ID, label: `Sindhi (${sindhiCount})` },
                      ] as { id: BookFilterValue; label: string }[]
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setRaagEditionFilter(tab.id)}
                        className={`flex-1 py-1 px-2 rounded-md text-[11px] font-semibold transition-colors ${
                          raagEditionFilter === tab.id
                            ? "bg-[#f9d5a6] text-[#381c09] border border-[#e5be8d]"
                            : "text-stone-600"
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 p-2 max-h-64 overflow-y-auto">
                    {visibleRaags.map((cat) => {
                      const active = pathname === `/categories/${cat.slug}`;
                      const sindhi = isSindhiEdition(cat.bookId);
                      return (
                        <Link
                          key={cat.id}
                          href={`/categories/${cat.slug}`}
                          onClick={() => setMobileMenuOpen(false)}
                          className={`flex items-center justify-between px-2.5 py-2 rounded-lg text-xs transition-colors ${active
                            ? "bg-[#f9d5a6]/55 text-[#381c09] font-bold"
                            : "text-stone-700 hover:bg-[#f9d5a6]/20"
                            }`}
                        >
                          <span className="truncate font-medium">
                            {cat.name} ({cat.romanName})
                            {raagEditionFilter === "all" && (
                              <span className="ml-1.5 text-[10px] text-amber-800 font-semibold">
                                [{sindhi ? "Sindhi" : "Hindi"}]
                              </span>
                            )}
                          </span>
                          {cat.bhajanCount > 0 && (
                            <span className="ml-2 text-[10px] text-stone-500 shrink-0">
                              {cat.bhajanCount}
                            </span>
                          )}
                        </Link>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <Link
              href="/about"
              onClick={() => setMobileMenuOpen(false)}
              className={`px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${pathname === "/about"
                ? "bg-[#f9d5a6]/60 text-stone-900 font-semibold border border-[#e5be8d]"
                : "text-stone-700 hover:bg-[#f9d5a6]/20"
                }`}
            >
              About
            </Link>
          </nav>

          {/* Social Links inside Mobile Drawer */}
          <div className="mt-4 pt-3 border-t border-[#e5be8d]/60 flex items-center justify-between gap-2 flex-wrap">
            <span className="text-xs font-medium text-stone-600">Amrapur Darbar Social:</span>
            <div className="flex items-center gap-2">
              <a
                href={SITE_CONFIG.socialLinks.instagram}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-md bg-[#f9d5a6]/30 text-stone-800 hover:bg-[#f9d5a6]/60 border border-[#e5be8d]"
              >
                <Instagram className="w-3.5 h-3.5 text-pink-600" />
                <span>Instagram</span>
              </a>
              <a
                href={SITE_CONFIG.socialLinks.youtube}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-md bg-[#f9d5a6]/30 text-stone-800 hover:bg-[#f9d5a6]/60 border border-[#e5be8d]"
              >
                <Youtube className="w-3.5 h-3.5 text-red-600" />
                <span>YouTube</span>
              </a>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
