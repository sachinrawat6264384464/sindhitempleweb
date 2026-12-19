import type { Metadata } from "next";
import Link from "next/link";
import { BookOpen, ArrowRight, Music2 } from "lucide-react";
import { getAllCategories } from "@/lib/content";
import { SITE_CONFIG, getCanonicalUrl } from "@/lib/config";
import Breadcrumbs from "@/components/Breadcrumbs";
import JsonLd from "@/components/JsonLd";

export const metadata: Metadata = {
  title: "25 Classical Raags (राग संग्रह) — Shri Amarapur Vaani",
  description:
    "Explore all 25 sacred classical Raags from Shri Amarapur Vaani composed by Shri 1008 Sadguru Swami Teunram Ji Maharaj, with Devanagari lyrics and Roman chanting guides.",
  alternates: {
    canonical: getCanonicalUrl("/categories"),
  },
  openGraph: {
    title: "25 Classical Raags (राग संग्रह) — Shri Amarapur Vaani",
    description:
      "Explore all 25 sacred classical Raags from Shri Amarapur Vaani composed by Shri 1008 Sadguru Swami Teunram Ji Maharaj.",
    url: getCanonicalUrl("/categories"),
    type: "website",
  },
  robots: SITE_CONFIG.enableIndexing
    ? { index: true, follow: true }
    : { index: false, follow: true },
};

export default async function CategoriesIndexPage() {
  const categories = await getAllCategories();
  const totalBhajans = categories.reduce((sum, c) => sum + (c.bhajanCount || 0), 0);

  const collectionSchema = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: "25 Classical Raags of Shri Amarapur Vaani",
    url: getCanonicalUrl("/categories"),
    description:
      "Complete index of 25 classical musical raags containing sacred bhajans by Shri 1008 Sadguru Swami Teunram Ji Maharaj.",
    mainEntity: {
      "@type": "ItemList",
      itemListElement: categories.map((cat, idx) => ({
        "@type": "ListItem",
        position: idx + 1,
        url: getCanonicalUrl(`/categories/${cat.slug}`),
        name: `${cat.name} (${cat.romanName})`,
        description: cat.description,
      })),
    },
  };

  return (
    <div className="space-y-8 max-w-7xl mx-auto">
      <JsonLd data={collectionSchema} />

      <Breadcrumbs items={[{ label: "Classical Raags (25 राग)" }]} />

      {/* Header Banner */}
      <header className="bg-gradient-to-br from-amber-50/80 via-white to-orange-50/60 p-6 sm:p-10 rounded-3xl border border-[#e5be8d]/60 shadow-xs space-y-4">
        <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#f9d5a6]/40 border border-[#e5be8d] text-[#7a3e0f] text-xs font-bold uppercase tracking-wider">
          <Music2 className="w-4 h-4" aria-hidden="true" />
          <span>श्री अमरापुर वाणी • 25 शास्त्रीय राग</span>
        </div>

        <h1 className="font-serif text-3xl sm:text-4xl md:text-5xl font-bold text-stone-900 tracking-tight">
          25 शास्त्रीय राग <span className="text-[#8a4b12] font-normal text-2xl sm:text-3xl block sm:inline sm:ml-2">(Classical Raag Collection)</span>
        </h1>

        <p className="text-sm sm:text-base text-stone-600 max-w-3xl leading-relaxed">
          The sacred hymns of Shri 1008 Sadguru Swami Teunram Ji Maharaj are classified across 25 classical musical raags. Each raag carries a distinct spiritual mood, contemplation time, and devotional essence.
        </p>

        <div className="flex flex-wrap items-center gap-4 pt-2 text-xs sm:text-sm font-semibold text-stone-700">
          <span className="inline-flex items-center gap-1.5 bg-white px-3 py-1.5 rounded-xl border border-stone-200 shadow-2xs">
            <strong className="text-amber-800 text-base">{categories.length}</strong> Raags
          </span>
          <span className="inline-flex items-center gap-1.5 bg-white px-3 py-1.5 rounded-xl border border-stone-200 shadow-2xs">
            <strong className="text-amber-800 text-base">{totalBhajans}</strong> Total Sacred Bhajans
          </span>
          <Link
            href="/bhajans"
            className="text-amber-800 hover:text-amber-950 font-bold ml-auto inline-flex items-center gap-1 hover:underline"
          >
            <span>Search all bhajans library</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </header>

      {/* 25 Raags Grid */}
      <section aria-label="List of 25 Raags" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {categories.map((category) => (
          <Link
            key={category.id}
            href={`/categories/${category.slug}`}
            className="group bg-white p-6 rounded-2xl border border-[#e5be8d]/50 shadow-xs hover:shadow-md hover:border-[#f9d5a6] transition-all flex flex-col justify-between"
          >
            <div>
              <div className="flex items-center justify-between mb-3">
                <span className="inline-flex items-center justify-center px-2.5 py-1 rounded-lg text-xs font-bold bg-[#f9d5a6]/30 text-[#7a3e0f] border border-[#e5be8d]/50">
                  राग {category.displayOrder}
                </span>
                <span className="text-xs font-semibold text-stone-500 bg-stone-100 px-2.5 py-1 rounded-lg">
                  {category.bhajanCount || 0} भजन
                </span>
              </div>

              <h2 className="font-serif text-2xl font-bold text-stone-900 group-hover:text-[#7a3e0f] transition-colors mb-0.5">
                {category.name}
              </h2>
              <p className="text-xs font-semibold text-[#8a4b12] uppercase tracking-wider mb-2.5">
                {category.romanName}
              </p>

              <p className="text-xs text-stone-600 line-clamp-3 leading-relaxed">
                {category.description}
              </p>
            </div>

            <div className="mt-5 pt-3 border-t border-stone-100 flex items-center justify-between text-xs font-semibold text-[#8a4b12]">
              <span className="text-stone-500 font-normal">View raag collection</span>
              <span className="inline-flex items-center gap-1 group-hover:translate-x-1 transition-transform">
                <span>Explore</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </span>
            </div>
          </Link>
        ))}
      </section>
    </div>
  );
}
