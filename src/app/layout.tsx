import type { Metadata } from "next";
import "./globals.css";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { SITE_CONFIG, getCanonicalUrl } from "@/lib/config";
import { getNavCategories } from "@/lib/content";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_CONFIG.siteUrl),
  title: {
    default: `${SITE_CONFIG.name} — Devotional Lyrics & Roman Transliteration`,
    template: `%s | ${SITE_CONFIG.name}`,
  },
  description: SITE_CONFIG.description,
  alternates: {
    canonical: getCanonicalUrl("/"),
  },
  openGraph: {
    title: SITE_CONFIG.name,
    description: SITE_CONFIG.description,
    url: SITE_CONFIG.siteUrl,
    siteName: SITE_CONFIG.name,
    locale: "en_IN",
    type: "website",
  },
  icons: {
    icon: "/favicon.svg",
  },
  robots: SITE_CONFIG.enableIndexing
    ? {
        index: true,
        follow: true,
        googleBot: {
          index: true,
          follow: true,
        },
      }
    : {
        index: false,
        follow: true,
        noarchive: true,
        nosnippet: true,
      },
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { categories, totalBhajans } = await getNavCategories().catch(() => ({
    categories: [],
    totalBhajans: 919,
  }));

  return (
    <html lang="en" className="scroll-smooth">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Noto+Serif+Devanagari:wght@400;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="flex flex-col min-h-screen bg-[#FBF9F5] text-stone-900 antialiased selection:bg-amber-200 selection:text-amber-950 overflow-x-hidden">
        <Navbar categories={categories} totalBhajans={totalBhajans} />
        <main className="flex-1 max-w-7xl w-full min-w-0 mx-auto px-3 sm:px-6 lg:px-8 pt-3 pb-8 sm:pt-4 sm:pb-10">
          {children}
        </main>
        <Footer />
      </body>
    </html>
  );
}
