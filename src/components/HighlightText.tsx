"use client";

import React from "react";

interface HighlightTextProps {
  text: string;
  terms?: string[];
  className?: string;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Safely highlights matched search tokens without dangerouslySetInnerHTML.
 */
export function HighlightText({ text, terms = [], className }: HighlightTextProps) {
  if (!text || !terms || terms.length === 0) {
    return <span className={className}>{text}</span>;
  }

  const validTerms = Array.from(
    new Set(
      terms
        .map((t) => t.trim())
        .filter((t) => Array.from(t).length >= 2)
    )
  ).slice(0, 8);

  if (validTerms.length === 0) {
    return <span className={className}>{text}</span>;
  }

  const pattern = new RegExp(`(${validTerms.map(escapeRegExp).join("|")})`, "gi");
  const parts = text.split(pattern);

  return (
    <span className={className}>
      {parts.map((part, idx) => {
        const isMatch = validTerms.some(
          (t) => t.toLowerCase() === part.toLowerCase()
        );
        return isMatch ? (
          <mark
            key={idx}
            className="bg-amber-100/95 text-amber-950 font-semibold rounded px-0.5"
          >
            {part}
          </mark>
        ) : (
          <React.Fragment key={idx}>{part}</React.Fragment>
        );
      })}
    </span>
  );
}
