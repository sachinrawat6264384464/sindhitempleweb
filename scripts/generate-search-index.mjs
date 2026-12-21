import fs from "fs";
import path from "path";

const contentDir = path.join(process.cwd(), "content");
const publicDir = path.join(process.cwd(), "public");
const outputFile = path.join(publicDir, "search-index.json");

console.log("Generating client search index for all books & bhajans...");

const books = [
  {
    bookId: "shri-amarapur-vaani",
    categoriesFile: path.join(contentDir, "categories.json"),
    bhajansDir: path.join(contentDir, "bhajans"),
  },
  {
    bookId: "shri-amarapur-vaani-sindhi",
    categoriesFile: path.join(contentDir, "sindhi_categories.json"),
    bhajansDir: path.join(contentDir, "bhajans-sindhi"),
  },
];

const categoryMap = new Map();
const index = [];

for (const b of books) {
  if (!fs.existsSync(b.categoriesFile) || !fs.existsSync(b.bhajansDir)) continue;
  const categories = JSON.parse(fs.readFileSync(b.categoriesFile, "utf-8"));
  for (const c of categories) {
    categoryMap.set(c.id, c.name);
  }

  const files = fs.readdirSync(b.bhajansDir).filter((f) => f.endsWith(".json"));
  for (const file of files) {
    const data = JSON.parse(fs.readFileSync(path.join(b.bhajansDir, file), "utf-8"));
    const tekText = Array.isArray(data.tek) ? data.tek.join("\n") : "";
    const rTekText = Array.isArray(data.romanTek) ? data.romanTek.join("\n") : "";
    const lText = [
      tekText,
      Array.isArray(data.lyrics) ? data.lyrics.map((st) => st.join("\n")).join("\n") : "",
    ]
      .filter(Boolean)
      .join("\n");
    const rText = [
      rTekText,
      Array.isArray(data.romanLyrics) ? data.romanLyrics.map((st) => st.join("\n")).join("\n") : "",
    ]
      .filter(Boolean)
      .join("\n");

    index.push({
      id: data.id,
      bookId: data.bookId || b.bookId,
      slug: data.slug,
      categoryId: data.categoryId,
      categoryName: categoryMap.get(data.categoryId) || data.categoryId,
      title: data.title,
      romanTitle: data.romanTitle,
      firstLine: data.firstLine || "",
      alternateSpellings: Array.isArray(data.alternateSpellings) ? data.alternateSpellings : [],
      lyrics: lText,
      romanLyrics: rText,
      tags: data.tags || [],
      displayOrder: data.displayOrder || 0,
      overallOrder: data.overallOrder || 0,
      pageNumber: data.pageNumber ?? null,
      pageLabel: data.pageLabel || "",
      bhajanNumber: data.bhajanNumber ?? null,
    });
  }
}

index.sort((a, b) => {
  if (a.bookId !== b.bookId) return a.bookId.localeCompare(b.bookId);
  return (a.overallOrder || a.displayOrder) - (b.overallOrder || b.displayOrder);
});

fs.writeFileSync(outputFile, JSON.stringify(index), "utf-8");
console.log(`Generated ${outputFile} with ${index.length} bhajans across all books for instant search.`);
