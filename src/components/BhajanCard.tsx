"use client";

import Link from "next/link";
import { ArrowRight, BookOpen, Tag } from "lucide-react";
import { SearchRecord, Bhajan } from "@/lib/types";
import { formatBookPageMeta, getBookShortBadge, isSindhiEdition } from "@/lib/books";
import { HighlightText } from "./HighlightText";

interface BhajanCardProps {
  bhajan: SearchRecord | Bhajan;
  categorySlug?: string;
  categoryName?: string;
  snippet?: string;
  matchedTerms?: string[];
  onCardClick?: (bhajanId: string) => void;
}

export default function BhajanCard({
  bhajan,
  categoryName,
  snippet,
  matchedTerms = [],
  onCardClick,
}: BhajanCardProps) {
  const displayCategory =
    categoryName || ("categoryName" in bhajan ? bhajan.categoryName : bhajan.categoryId);
  const previewText = snippet || bhajan.firstLine;
  const sindhi = isSindhiEdition(bhajan.bookId);
  const primaryScriptBadge = getBookShortBadge(bhajan.bookId);
  const footerMeta = formatBookPageMeta(bhajan);

  return (
    <article className="group bg-white rounded-2xl p-6 border border-[#e5be8d]/50 shadow-xs hover:shadow-md hover:border-[#f9d5a6] transition-all flex flex-col justify-between">
      <div>
        {/* Header badges */}
        <div className="flex items-center justify-between gap-2 mb-3">
          <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full bg-[#f9d5a6]/35 text-[#3b1e06] border border-[#e5be8d] max-w-[68%] truncate">
            <BookOpen className="w-3 h-3 text-[#8a4b12] shrink-0" aria-hidden="true" />
            <span className="truncate">{displayCategory}</span>
          </span>
          <div className="flex items-center gap-1 text-[11px] font-medium text-stone-500 shrink-0">
            <span
              className={`px-1.5 py-0.5 rounded border ${
                sindhi
                  ? "bg-amber-100/80 border-amber-300 text-amber-950 font-semibold"
                  : "bg-[#f9d5a6]/20 border-[#e5be8d]/50 text-stone-700"
              }`}
            >
              {primaryScriptBadge}
            </span>
            <span className="px-1.5 py-0.5 rounded bg-[#f9d5a6]/20 border border-[#e5be8d]/50 text-stone-700">
              Roman
            </span>
          </div>
        </div>

        {/* Title */}
        <h3 className="font-serif text-xl sm:text-2xl font-bold text-stone-900 group-hover:text-amber-900 transition-colors mb-1 leading-snug">
          <Link
            href={`/bhajans/${bhajan.slug}`}
            onClick={() => onCardClick?.(bhajan.id)}
            className="focus:outline-none focus:underline"
          >
            <HighlightText text={bhajan.title} terms={matchedTerms} />
          </Link>
        </h3>

        {/* Roman Title */}
        <p className="text-sm font-medium text-stone-600 mb-3 italic">
          <HighlightText text={bhajan.romanTitle} terms={matchedTerms} />
        </p>

        {/* First Line or Matched Lyrics Snippet Quote Preview */}
        <blockquote className="text-sm text-stone-700 bg-[#f9d5a6]/10 p-3 rounded-lg border-l-3 border-[#e5be8d] mb-4 font-serif leading-relaxed line-clamp-3">
          &ldquo;
          <HighlightText text={previewText} terms={matchedTerms} />
          &rdquo;
        </blockquote>

        {/* Tags */}
        {bhajan.tags && bhajan.tags.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mb-4" aria-label="Tags">
            {bhajan.tags.slice(0, 3).map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded bg-[#f9d5a6]/15 text-stone-700 border border-[#e5be8d]/40"
              >
                <Tag className="w-2.5 h-2.5 text-[#8a4b12]" aria-hidden="true" />
                {tag}
              </span>
            ))}
            {bhajan.tags.length > 3 && (
              <span className="text-[11px] text-stone-400 self-center">
                +{bhajan.tags.length - 3}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Footer link */}
      <div className="pt-3 border-t border-stone-100 flex items-center justify-between gap-2 text-xs font-semibold text-amber-900 group-hover:text-amber-950">
        <span className="text-[11px] text-[#8a4b12] font-medium truncate">{footerMeta}</span>
        <Link
          href={`/bhajans/${bhajan.slug}`}
          onClick={() => onCardClick?.(bhajan.id)}
          className="inline-flex items-center gap-1 group-hover:translate-x-0.5 transition-transform"
        >
          <span>Read lyrics</span>
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </Link>
      </div>
    </article>
  );
}
