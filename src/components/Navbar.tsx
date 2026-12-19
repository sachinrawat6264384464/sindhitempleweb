"use client";

import { useState, useRef, useEffect } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { Menu, X, Instagram, Youtube, ChevronDown, Music2, ArrowRight } from "lucide-react";
import { SITE_CONFIG } from "@/lib/config";
import categoriesData from "../../content/categories.json";

interface CategoryItem {
  id: string;
  slug: string;
  name: string;
  romanName: string;
  displayOrder: number;
  bhajanCount?: number;
}

const allCategories: CategoryItem[] = categoriesData;

export default function Navbar() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [raagsDropdownOpen, setRaagsDropdownOpen] = useState(false);
  const [mobileRaagsExpanded, setMobileRaagsExpanded] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const pathname = usePathname();

  const isRaagsActive = pathname === "/categories" || pathname.startsWith("/categories/");
  const isBhajansActive = pathname === "/bhajans" || pathname.startsWith("/bhajans/");
  const isHomeActive = pathname === "/";
  const isAboutActive = pathname === "/about";

  // Close dropdown on outside click
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setRaagsDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Close dropdown when pathname changes
  useEffect(() => {
    setRaagsDropdownOpen(false);
    setMobileMenuOpen(false);
  }, [pathname]);

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-[#f9d5a6]/70 shadow-xs transition-shadow">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          {/* Logo & Brand */}
          <Link
            href="/"
            className="flex items-center gap-3 text-stone-900 group py-1"
            aria-label={`${SITE_CONFIG.name} Home`}
          >
            <div className="relative w-10 h-10 sm:w-11 sm:h-11 shrink-0 rounded-full overflow-hidden border border-[#e5be8d] shadow-xs group-hover:scale-105 transition-transform bg-[#f9d5a6]/30">
              <Image
                src="/image.png"
                alt="Amrapur Darbar Logo"
                fill
                sizes="44px"
                className="object-cover"
                priority
              />
            </div>
            <div className="flex flex-col">
              <span className="font-serif text-lg sm:text-xl font-bold tracking-tight text-stone-900 group-hover:text-amber-800 transition-colors block leading-tight">
                सिंधी भजन
              </span>
              <span className="text-[11px] sm:text-xs text-amber-900/90 font-medium tracking-wide">
                Shri Amarapur Vaani
              </span>
            </div>
          </Link>

          {/* Desktop Navigation */}
          <nav className="hidden lg:flex items-center gap-1.5" aria-label="Main Navigation">
            {/* Home */}
            <Link
              href="/"
              className={`px-3.5 py-2 rounded-xl text-sm font-semibold transition-colors ${
                isHomeActive
                  ? "bg-[#f9d5a6]/60 text-stone-900 border border-[#e5be8d]"
                  : "text-stone-700 hover:text-stone-900 hover:bg-[#f9d5a6]/20"
              }`}
            >
              Home
            </Link>

            {/* Bhajan Library */}
            <Link
              href="/bhajans"
              className={`px-3.5 py-2 rounded-xl text-sm font-semibold transition-colors ${
                isBhajansActive
                  ? "bg-[#f9d5a6]/60 text-stone-900 border border-[#e5be8d]"
                  : "text-stone-700 hover:text-stone-900 hover:bg-[#f9d5a6]/20"
              }`}
            >
              Bhajan Library
            </Link>

            {/* Classical Raags Dropdown Menu */}
            <div
              ref={dropdownRef}
              className="relative"
              onMouseEnter={() => setRaagsDropdownOpen(true)}
              onMouseLeave={() => setRaagsDropdownOpen(false)}
            >
              <div className="flex items-center">
                <Link
                  href="/categories"
                  className={`inline-flex items-center gap-1.5 pl-3.5 pr-2 py-2 rounded-l-xl text-sm font-semibold transition-colors ${
                    isRaagsActive
                      ? "bg-[#f9d5a6]/60 text-stone-900 border-y border-l border-[#e5be8d]"
                      : "text-stone-700 hover:text-stone-900 hover:bg-[#f9d5a6]/20"
                  }`}
                >
                  <Music2 className="w-4 h-4 text-amber-800" aria-hidden="true" />
                  <span>Classical Raags (25 राग)</span>
                </Link>
                <button
                  type="button"
                  onClick={() => setRaagsDropdownOpen(!raagsDropdownOpen)}
                  aria-expanded={raagsDropdownOpen}
                  aria-haspopup="true"
                  className={`py-2 pr-2.5 pl-1 rounded-r-xl text-sm transition-colors ${
                    isRaagsActive
                      ? "bg-[#f9d5a6]/60 text-stone-900 border-y border-r border-[#e5be8d]"
                      : "text-stone-700 hover:text-stone-900 hover:bg-[#f9d5a6]/20"
                  }`}
                  aria-label="Toggle all 25 raags menu"
                >
                  <ChevronDown
                    className={`w-4 h-4 transition-transform duration-200 ${
                      raagsDropdownOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>
              </div>

              {/* Mega Dropdown Panel for All 25 Raags */}
              {raagsDropdownOpen && (
                <div className="absolute left-1/2 -translate-x-1/2 top-full pt-2 w-[720px] max-w-[90vw] animate-in fade-in slide-in-from-top-2 duration-150 z-50">
                  <div className="bg-white rounded-2xl border border-[#e5be8d] shadow-xl p-5 space-y-4">
                    {/* Header inside dropdown */}
                    <div className="flex items-center justify-between pb-3 border-b border-stone-100">
                      <div>
                        <h3 className="font-serif text-base font-bold text-stone-900 flex items-center gap-2">
                          <Music2 className="w-4 h-4 text-[#8a4b12]" />
                          <span>25 शास्त्रीय राग (Classical Raags)</span>
                        </h3>
                        <p className="text-xs text-stone-500 mt-0.5">
                          Select any classical raag to read sacred bhajans and couplets
                        </p>
                      </div>
                      <Link
                        href="/categories"
                        className="text-xs font-bold text-amber-800 hover:text-amber-950 inline-flex items-center gap-1 hover:underline"
                      >
                        <span>View All Raags Overview</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                    </div>

                    {/* 3-Column Grid of All 25 Raags */}
                    <div className="grid grid-cols-3 gap-1.5 max-h-[380px] overflow-y-auto pr-1">
                      {allCategories.map((raag) => {
                        const isCurrentRaag = pathname === `/categories/${raag.slug}`;
                        return (
                          <Link
                            key={raag.id}
                            href={`/categories/${raag.slug}`}
                            className={`flex items-center justify-between px-2.5 py-2 rounded-xl text-xs transition-all ${
                              isCurrentRaag
                                ? "bg-[#f9d5a6]/70 text-[#3b1e06] font-bold border border-[#e5be8d]"
                                : "text-stone-700 hover:bg-[#f9d5a6]/25 hover:text-stone-900 border border-transparent hover:border-[#e5be8d]/50"
                            }`}
                          >
                            <div className="flex items-center gap-2 truncate">
                              <span className="w-5 h-5 rounded-md bg-stone-100 text-stone-600 flex items-center justify-center font-bold text-[10px] shrink-0">
                                {raag.displayOrder}
                              </span>
                              <div className="truncate text-left">
                                <span className="font-serif font-bold text-stone-900 block leading-tight truncate">
                                  {raag.name}
                                </span>
                                <span className="text-[10px] text-stone-500 font-sans block truncate">
                                  {raag.romanName}
                                </span>
                              </div>
                            </div>
                            <span className="text-[10px] font-semibold text-amber-800 bg-amber-50 px-1.5 py-0.5 rounded shrink-0 ml-1">
                              {raag.bhajanCount || 0}
                            </span>
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* About */}
            <Link
              href="/about"
              className={`px-3.5 py-2 rounded-xl text-sm font-semibold transition-colors ${
                isAboutActive
                  ? "bg-[#f9d5a6]/60 text-stone-900 border border-[#e5be8d]"
                  : "text-stone-700 hover:text-stone-900 hover:bg-[#f9d5a6]/20"
              }`}
            >
              About
            </Link>
          </nav>

          {/* Social Links, Search CTA & Mobile Menu Toggle */}
          <div className="flex items-center gap-2">
            {/* Social Media Links */}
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

            {/* Mobile Hamburger Toggle */}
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
        <div className="lg:hidden border-t border-[#f9d5a6]/70 bg-white/98 px-4 pt-3 pb-6 shadow-xl animate-fadeIn max-h-[85vh] overflow-y-auto">
          <nav className="flex flex-col gap-1.5" aria-label="Mobile Navigation">
            {/* Home */}
            <Link
              href="/"
              onClick={() => setMobileMenuOpen(false)}
              className={`px-3 py-2 rounded-xl text-sm font-semibold transition-colors ${
                isHomeActive
                  ? "bg-[#f9d5a6]/60 text-stone-900 border border-[#e5be8d]"
                  : "text-stone-700 hover:bg-[#f9d5a6]/20"
              }`}
            >
              Home
            </Link>

            {/* Bhajan Library */}
            <Link
              href="/bhajans"
              onClick={() => setMobileMenuOpen(false)}
              className={`px-3 py-2 rounded-xl text-sm font-semibold transition-colors ${
                isBhajansActive
                  ? "bg-[#f9d5a6]/60 text-stone-900 border border-[#e5be8d]"
                  : "text-stone-700 hover:bg-[#f9d5a6]/20"
              }`}
            >
              Bhajan Library
            </Link>

            {/* Classical Raags Accordion */}
            <div className="border border-[#e5be8d]/70 rounded-xl overflow-hidden bg-stone-50/50">
              <div className="flex items-center justify-between p-2.5">
                <Link
                  href="/categories"
                  onClick={() => setMobileMenuOpen(false)}
                  className="font-semibold text-sm text-stone-900 flex items-center gap-2"
                >
                  <Music2 className="w-4 h-4 text-amber-800" />
                  <span>Classical Raags (25 राग)</span>
                </Link>
                <button
                  type="button"
                  onClick={() => setMobileRaagsExpanded(!mobileRaagsExpanded)}
                  className="p-1 rounded text-stone-500 hover:text-stone-800"
                  aria-label="Expand all 25 raags"
                >
                  <ChevronDown
                    className={`w-4 h-4 transition-transform ${
                      mobileRaagsExpanded ? "rotate-180" : ""
                    }`}
                  />
                </button>
              </div>

              {mobileRaagsExpanded && (
                <div className="border-t border-[#e5be8d]/50 p-2 bg-white grid grid-cols-2 gap-1 max-h-[260px] overflow-y-auto">
                  {allCategories.map((raag) => (
                    <Link
                      key={raag.id}
                      href={`/categories/${raag.slug}`}
                      onClick={() => setMobileMenuOpen(false)}
                      className="px-2 py-1.5 rounded-lg text-xs hover:bg-[#f9d5a6]/30 text-stone-800 flex items-center justify-between"
                    >
                      <span className="font-serif font-bold truncate">{raag.name}</span>
                      <span className="text-[10px] text-stone-500 font-sans ml-1">({raag.bhajanCount})</span>
                    </Link>
                  ))}
                  <div className="col-span-2 pt-2 text-center border-t border-stone-100">
                    <Link
                      href="/categories"
                      onClick={() => setMobileMenuOpen(false)}
                      className="text-xs font-bold text-amber-800 hover:underline"
                    >
                      View All 25 Raags Page →
                    </Link>
                  </div>
                </div>
              )}
            </div>

            {/* About */}
            <Link
              href="/about"
              onClick={() => setMobileMenuOpen(false)}
              className={`px-3 py-2 rounded-xl text-sm font-semibold transition-colors ${
                isAboutActive
                  ? "bg-[#f9d5a6]/60 text-stone-900 border border-[#e5be8d]"
                  : "text-stone-700 hover:bg-[#f9d5a6]/20"
              }`}
            >
              About
            </Link>
          </nav>

          {/* Social Links inside Mobile Drawer */}
          <div className="mt-4 pt-3 border-t border-[#e5be8d]/60 flex items-center justify-between">
            <span className="text-xs font-medium text-stone-600">Amrapur Darbar Social:</span>
            <div className="flex items-center gap-2">
              <a
                href={SITE_CONFIG.socialLinks.instagram}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-md bg-[#f9d5a6]/30 text-stone-800 hover:bg-[#f9d5a6]/60 border border-[#e5be8d]"
              >
                <Instagram className="w-3.5 h-3.5 text-pink-600" />
                <span>Instagram</span>
              </a>
              <a
                href={SITE_CONFIG.socialLinks.youtube}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-md bg-[#f9d5a6]/30 text-stone-800 hover:bg-[#f9d5a6]/60 border border-[#e5be8d]"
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
