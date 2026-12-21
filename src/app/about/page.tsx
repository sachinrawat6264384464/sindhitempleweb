import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { BookOpen, Search, Languages, Sparkles, ArrowRight, Music2 } from "lucide-react";
import { SITE_CONFIG, getCanonicalUrl } from "@/lib/config";
import Breadcrumbs from "@/components/Breadcrumbs";
import JsonLd from "@/components/JsonLd";

export const metadata: Metadata = {
  title: "About Shri Amarapur Vaani — Sindhi Bhajan Lyrics",
  description:
    "Learn about Shri Amarapur Vaani, composed by Shri 1008 Sadguru Swami Teunram Ji Maharaj, Prem Prakash Mandal Trust (Amarapur Sthaan, Jaipur), and how to read and search bhajans.",
  alternates: {
    canonical: getCanonicalUrl("/about"),
  },
  robots: SITE_CONFIG.enableIndexing
    ? { index: true, follow: true }
    : { index: false, follow: true },
};

export default function AboutPage() {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "AboutPage",
    name: "About Shri Amarapur Vaani — Sindhi Bhajan Lyrics",
    description:
      "Sacred devotional collection from Shri Amarapur Vaani by Shri 1008 Sadguru Swami Teunram Ji Maharaj.",
    url: getCanonicalUrl("/about"),
    publisher: {
      "@type": "Organization",
      name: SITE_CONFIG.name,
      url: SITE_CONFIG.siteUrl,
    },
  };

  return (
    <div className="space-y-10 max-w-4xl mx-auto">
      <JsonLd data={jsonLd} />

      <Breadcrumbs items={[{ label: "About Shri Amarapur Vaani" }]} />

      {/* Main Title */}
      <header className="space-y-3">
        <div className="inline-flex items-center px-3 py-1 rounded-full bg-amber-100 text-amber-900 text-xs font-semibold">
          <span>श्री अमरापुर वाणी • Sacred Collection</span>
        </div>
        <h1 className="font-serif text-3xl sm:text-5xl font-bold text-stone-900 leading-tight">
          About Shri Amarapur Vaani
        </h1>
        <p className="text-stone-600 text-base sm:text-lg leading-relaxed">
          A serene devotional bhajan reader dedicated to preserving and sharing the sacred
          compositions of <strong>Shri 1008 Sadguru Swami Teunram Ji Maharaj</strong> across both the{" "}
          <strong>Hindi Edition</strong> and <strong>Sindhi (Devanagari) Edition</strong> with
          phonetic Hinglish (Roman) transliteration.
        </p>
      </header>

      {/* Authentic Book Provenance Card */}
      <section
        aria-label="Book Provenance"
        className="p-6 sm:p-8 rounded-3xl bg-[#f9d5a6]/25 border border-[#e5be8d] text-stone-800 space-y-5 shadow-xs"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#e5be8d]/50 pb-4">
          <div className="flex items-center gap-3 text-amber-950">
            <div className="relative w-14 h-14 rounded-full overflow-hidden border-2 border-[#e5be8d] bg-white shrink-0 shadow-xs">
              <Image
                src="/image.png"
                alt="Amrapur Darbar Official Logo"
                fill
                className="object-cover"
              />
            </div>
            <div>
              <h2 className="font-serif text-xl sm:text-2xl font-bold text-[#3b1e06]">
                Shri Amarapur Vaani — Sacred Granth
              </h2>
              <p className="text-xs text-[#5c3714] font-medium">
                Amarapur Sthaan, Jaipur • Prem Prakash Mandal
              </p>
            </div>
          </div>

          {/* Official Channels */}
          <div className="flex items-center gap-2">
            <a
              href={SITE_CONFIG.socialLinks.instagram}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#e5be8d] text-xs font-semibold text-stone-800 hover:text-pink-600 hover:border-pink-300 shadow-2xs transition-colors"
            >
              <span>Instagram</span>
            </a>
            <a
              href={SITE_CONFIG.socialLinks.youtube}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#e5be8d] text-xs font-semibold text-stone-800 hover:text-red-600 hover:border-red-300 shadow-2xs transition-colors"
            >
              <span>YouTube</span>
            </a>
          </div>
        </div>

        <p className="text-sm sm:text-base leading-relaxed text-stone-700">
          This collection brings together the timeless spiritual hymns, prayers, and teachings from{" "}
          <strong>Shri Amarapur Vaani</strong>, offering devotees an easy way to read, chant, and
          reflect anywhere.
        </p>

        <div className="p-4 sm:p-5 bg-white/95 rounded-2xl border border-[#e5be8d]/70 text-xs sm:text-sm text-stone-800 space-y-2">
          <p>
            <strong>Rachyitaa (Author):</strong> Shri 1008 Sadguru Swami Teunram Ji Maharaj
          </p>
          <p>
            <strong>Prakaashak (Publisher):</strong> Shriman 108 Sadguru Swami Bhagat Prakash Ji
            Maharaj &amp; Prem Prakash Mandal Trust, Amarapur Sthaan, Jaipur
          </p>
          <p>
            <strong>Collection Scope:</strong> 1,597 sacred compositions across two authentic editions —
            <strong> Hindi Edition</strong> (919 bhajans across 25 classical Raags) &amp;{" "}
            <strong>Sindhi Edition</strong> (678 compositions: 670 bhajans across 25 Sindhi Raags,
            108 Salok Mala, Shri Amarapur Dhun, Aartis &amp; Chhand-Pallav with original printed page numbers)
          </p>
        </div>

        <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
          Each bhajan preserves its traditional refrain (Tek), numbered verses (Pad), and
          Teunram poetic signature, presented in both Devanagari Hindi and Hinglish (Roman)
          pronunciation.
        </p>
      </section>

      {/* Reader Features for Devotees */}
      <section className="bg-white p-6 sm:p-8 rounded-3xl border border-stone-200/90 shadow-sm space-y-6">
        <div className="space-y-1">
          <h2 className="font-serif text-2xl font-bold text-stone-900">
            How to Read &amp; Explore Bhajans
          </h2>
          <p className="text-sm text-stone-600">
            Designed for comfortable daily satsang, simran, and group chanting.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
          <div className="p-4 rounded-2xl bg-stone-50 border border-stone-200/80 space-y-2">
            <div className="flex items-center gap-2 font-bold text-stone-900">
              <Languages className="w-4 h-4 text-amber-700" />
              <span>Hindi, Sindhi &amp; Hinglish (Roman) Reading</span>
            </div>
            <p className="text-stone-600 text-xs sm:text-sm leading-relaxed">
              Switch effortlessly between Hindi Devanagari, Sindhi Devanagari, Hinglish (Roman)
              pronunciation, or view both side-by-side on every bhajan page.
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-stone-50 border border-stone-200/80 space-y-2">
            <div className="flex items-center gap-2 font-bold text-stone-900">
              <Search className="w-4 h-4 text-amber-700" />
              <span>Instant Cross-Script Search</span>
            </div>
            <p className="text-stone-600 text-xs sm:text-sm leading-relaxed">
              Search any bhajan using words in Hindi or Hinglish — from the title, Tek (refrain),
              or any verse inside the lyrics.
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-stone-50 border border-stone-200/80 space-y-2">
            <div className="flex items-center gap-2 font-bold text-stone-900">
              <Music2 className="w-4 h-4 text-amber-700" />
              <span>52 Classical Raag &amp; Sacred Sections</span>
            </div>
            <p className="text-stone-600 text-xs sm:text-sm leading-relaxed">
              Browse both Hindi (25 Raags) and Sindhi (25 Raags, Salok Mala 108, Aartis &amp; Dhun)
              editions arranged in their traditional book sequence with real book page numbers.
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-stone-50 border border-stone-200/80 space-y-2">
            <div className="flex items-center gap-2 font-bold text-stone-900">
              <Sparkles className="w-4 h-4 text-amber-700" />
              <span>Easy Chanting &amp; Sharing</span>
            </div>
            <p className="text-stone-600 text-xs sm:text-sm leading-relaxed">
              Adjust text size for comfortable reading, copy complete lyrics with one tap, or share
              any bhajan directly with family and sangat.
            </p>
          </div>
        </div>
      </section>

      {/* Quick Navigation CTA */}
      <section className="p-6 sm:p-8 rounded-3xl bg-amber-50/70 border border-[#e5be8d]/70 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="font-serif text-xl sm:text-2xl font-bold text-[#3b1e06] flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-[#8a4b12]" />
            <span>Start Reading &amp; Chanting</span>
          </h2>
          <p className="text-xs sm:text-sm text-[#5c3714]">
            Explore all 1,597 sacred compositions across Hindi &amp; Sindhi editions or search by
            any word, Raag, or page.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Link
            href="/bhajans"
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#f9d5a6] hover:bg-[#f4be77] text-[#381c09] text-xs sm:text-sm font-bold border border-[#e5be8d] shadow-xs transition-colors"
          >
            <span>Open Bhajan Library</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white hover:bg-stone-50 text-stone-800 text-xs sm:text-sm font-semibold border border-[#e5be8d]/80 shadow-2xs transition-colors"
          >
            <span>Browse by Raag</span>
          </Link>
        </div>
      </section>
    </div>
  );
}
