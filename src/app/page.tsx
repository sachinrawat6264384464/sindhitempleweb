import Link from "next/link";
import Image from "next/image";
import { BookOpen, ArrowRight } from "lucide-react";
import { getAllCategories, getAllBhajans } from "@/lib/content";
import { SITE_CONFIG, getCanonicalUrl } from "@/lib/config";
import { getBookEditionLabel, isSindhiEdition } from "@/lib/books";
import BhajanCard from "@/components/BhajanCard";
import HomeLyricsPreview from "@/components/HomeLyricsPreview";
import HeroBhajanSearch from "@/components/HeroBhajanSearch";
import JsonLd from "@/components/JsonLd";

export const revalidate = 60; // ISR with Neon PostgreSQL

export default async function HomePage() {
  const categories = await getAllCategories();
  const allBhajans = await getAllBhajans();
  const hindiCategories = categories.filter((c) => !isSindhiEdition(c.bookId));
  const sindhiCategories = categories.filter((c) => isSindhiEdition(c.bookId));
  const hindiBhajans = allBhajans.filter((b) => !isSindhiEdition(b.bookId));
  const sindhiBhajans = allBhajans.filter((b) => isSindhiEdition(b.bookId));

  // Show a balanced sample from both Hindi and Sindhi editions on home
  const previewSample = [
    ...hindiBhajans.slice(0, 8),
    ...sindhiBhajans.slice(0, 7),
  ];
  const categoryShowcase = [
    ...hindiCategories.slice(0, 4),
    ...sindhiCategories.slice(0, 4),
  ];
  const featuredSelections = [
    ...hindiBhajans.slice(0, 3),
    ...sindhiBhajans.slice(0, 3),
  ];

  // Structured data (WebSite schema)
  const websiteSchema = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: SITE_CONFIG.name,
    alternateName: "Sindhi Bhajans",
    url: SITE_CONFIG.siteUrl,
    description: SITE_CONFIG.description,
    potentialAction: {
      "@type": "SearchAction",
      target: `${SITE_CONFIG.siteUrl}/bhajans?q={search_term_string}`,
      "query-input": "required name=search_term_string",
    },
  };

  return (
    <div className="space-y-12">
      <JsonLd data={websiteSchema} />

      {/* Hero Section */}
      <section className="text-center max-w-4xl mx-auto pt-0 pb-2">
        <div className="inline-flex items-center gap-3 mb-3 p-1.5 pr-4 rounded-full bg-[#f9d5a6]/35 border border-[#e5be8d] shadow-xs">
          <div className="relative w-10 h-10 rounded-full overflow-hidden border border-[#e5be8d] bg-white shrink-0">
            <Image
              src="/image.png"
              alt="Shri Amarapur Darbar Official Logo"
              fill
              className="object-cover"
              priority
            />
          </div>
          <div className="text-left">
            <p className="text-xs font-bold text-[#3b1e06] uppercase tracking-wide">
              श्री अमरापुर वाणी • Hindi &amp; Sindhi Editions
            </p>
            <p className="text-[11px] text-[#5c3714]">
              सद्गुरु स्वामी तेऊँराम जी महाराज • {allBhajans.length} भजन • {categories.length} राग व खंड
            </p>
          </div>
        </div>

        <h1 className="font-serif text-3xl sm:text-5xl md:text-6xl font-bold text-stone-900 tracking-tight leading-tight">
          सिंधी भजन लिरिक्स
          <span className="block text-xl sm:text-2xl md:text-3xl font-sans font-medium text-[#7a3e0f] mt-1.5">
            Devotional Bhajan Lyrics &amp; Transliteration
          </span>
        </h1>

        {/* Hero Full-Text Search with Category Filter */}
        <HeroBhajanSearch categories={categories} totalBhajans={allBhajans.length} />
      </section>

      {/* Interactive Live Lyrics Preview Section directly below Search */}
      <HomeLyricsPreview bhajans={previewSample} />

      {/* Categories Grid */}
      <section aria-labelledby="categories-heading" className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 border-b border-[#e5be8d]/50 pb-4">
          <div>
            <h2
              id="categories-heading"
              className="font-serif text-2xl sm:text-3xl font-bold text-stone-900"
            >
              Browse by Category (शास्त्रीय राग)
            </h2>
            <p className="text-sm text-stone-600 mt-1">
              Explore classical musical Raags across both Hindi ({hindiBhajans.length}) &amp; Sindhi (
              {sindhiBhajans.length}) Editions
            </p>
          </div>
          <Link
            href="/bhajans"
            className="text-xs sm:text-sm font-semibold text-[#8a4b12] hover:text-[#5c3714] inline-flex items-center gap-1"
          >
            <span>View all {allBhajans.length} bhajans</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {categoryShowcase.map((category) => {
            const count =
              category.bhajanCount ??
              allBhajans.filter((b) => b.categoryId === category.id).length;
            const sindhi = isSindhiEdition(category.bookId);
            return (
              <Link
                key={category.id}
                href={`/categories/${category.slug}`}
                className="group bg-white p-6 rounded-2xl border border-[#e5be8d]/50 shadow-xs hover:shadow-md hover:border-[#f9d5a6] transition-all flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-4">
                    <div className="w-10 h-10 rounded-xl bg-[#f9d5a6]/30 text-[#8a4b12] flex items-center justify-center group-hover:scale-105 transition-transform border border-[#e5be8d]/60">
                      <BookOpen className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                        sindhi
                          ? "bg-amber-100/80 text-amber-950 border-amber-300"
                          : "bg-stone-100 text-stone-700 border-stone-200"
                      }`}
                    >
                      {getBookEditionLabel(category.bookId)}
                    </span>
                  </div>
                  <h3 className="font-serif text-xl font-bold text-stone-900 group-hover:text-[#7a3e0f] transition-colors mb-1">
                    {category.name}
                  </h3>
                  <p className="text-xs font-semibold text-[#8a4b12] mb-2">
                    {category.romanName}
                  </p>
                  <p className="text-xs text-stone-600 line-clamp-3 leading-relaxed">
                    {category.description}
                  </p>
                </div>
                <div className="mt-6 pt-3 border-t border-stone-100 flex items-center justify-between text-xs font-semibold text-[#8a4b12]">
                  <span className="text-stone-500 font-normal">{count} bhajans</span>
                  <span className="inline-flex items-center gap-1 group-hover:translate-x-1 transition-transform">
                    <span>Explore</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Featured Demonstration Bhajans */}
      <section aria-labelledby="featured-heading" className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 border-b border-stone-200 pb-4">
          <div>
            <h2
              id="featured-heading"
              className="font-serif text-2xl sm:text-3xl font-bold text-stone-900"
            >
              Featured Devotional Selections
            </h2>
            <p className="text-sm text-stone-600 mt-1">
              Sample compositions rendered with full stanza line breaks and Roman transliteration
            </p>
          </div>
          <Link
            href="/bhajans"
            className="text-xs sm:text-sm font-semibold text-amber-800 hover:text-amber-950 inline-flex items-center gap-1"
          >
            <span>Open Library &amp; Multi-Filters</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {featuredSelections.map((bhajan) => (
            <BhajanCard key={bhajan.id} bhajan={bhajan} />
          ))}
        </div>
      </section>
    </div>
  );
}
