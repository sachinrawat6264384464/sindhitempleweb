import fs from "fs";
import path from "path";
import { pathToFileURL } from "url";
import pg from "pg";

const { Client } = pg;

function loadEnvLocal() {
  const envPath = path.join(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return {};
  const map = {};
  const raw = fs.readFileSync(envPath, "utf-8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const idx = trimmed.indexOf("=");
    if (idx === -1) continue;
    const k = trimmed.slice(0, idx).trim();
    let v = trimmed.slice(idx + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    map[k] = v;
  }
  return map;
}

const localEnv = loadEnvLocal();
const directUrl =
  process.env.NEON_DATABASE_URL_UNPOOLED ||
  (process.env.DATABASE_URL_UNPOOLED?.includes("neon.tech") ? process.env.DATABASE_URL_UNPOOLED : undefined) ||
  localEnv.NEON_DATABASE_URL_UNPOOLED ||
  localEnv.DATABASE_URL_UNPOOLED ||
  localEnv.NEON_DATABASE_URL?.replace("-pooler.", ".") ||
  localEnv.DATABASE_URL?.replace("-pooler.", ".");

if (!directUrl) {
  console.error("Missing direct Neon connection string (DATABASE_URL_UNPOOLED) in .env.local");
  process.exit(1);
}

const searchMod = await import(pathToFileURL(path.resolve("src/lib/search.ts")).href);
const { devanagariToPhonetic, normalizePhonetic } = searchMod;

async function migrateSindhiBook() {
  const client = new Client({ connectionString: directUrl, ssl: { rejectUnauthorized: true } });
  await client.connect();
  console.log("Connected directly to Neon PostgreSQL (unpooled).");

  try {
    // 1. Apply 002 migration (page_number, page_label, bhajan_number)
    const migSql = fs.readFileSync(
      path.join(process.cwd(), "db", "migrations", "002_multi_book_page_numbers.sql"),
      "utf-8"
    );
    await client.query(migSql);
    console.log("Applied db/migrations/002_multi_book_page_numbers.sql cleanly.");

    // 2. Load Sindhi categories + Sindhi bhajans
    const categories = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), "content", "sindhi_categories.json"), "utf-8")
    );
    const bhajans = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), "content", "amrapur_vani_sindhi.json"), "utf-8")
    );

    const bookId = "shri-amarapur-vaani-sindhi";

    await client.query("BEGIN");

    // 3. Upsert Book 2 (non-destructive; Book 1 'shri-amarapur-vaani' remains intact)
    await client.query(
      `INSERT INTO books (id, slug, title, roman_title, author, publisher, description, display_order, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
       ON CONFLICT (id) DO UPDATE SET
         slug = EXCLUDED.slug,
         title = EXCLUDED.title,
         roman_title = EXCLUDED.roman_title,
         author = EXCLUDED.author,
         publisher = EXCLUDED.publisher,
         description = EXCLUDED.description,
         display_order = EXCLUDED.display_order,
         updated_at = NOW()`,
      [
        bookId,
        bookId,
        "श्री अमरापुर वाणी (सिन्धी)",
        "Shri Amarapur Vaani (Sindhi Edition)",
        "Shri 1008 Sadguru Swami Teunram Ji Maharaj",
        "Prem Prakash Mandal (Trust), Amarapur Sthaan, Jaipur",
        "Authentic Sindhi Devanagari sacred collection with paired Hinglish transliteration and printed book page numbers (25 Raags, 670 Bhajans, Salok Mala 108, Dhun & Aarti).",
        2,
      ]
    );

    // 4. Batched Upsert of all 27 Sindhi Categories
    await client.query(
      `INSERT INTO categories (id, book_id, slug, name, roman_name, description, display_order, bhajan_count, updated_at)
       SELECT * FROM UNNEST(
         $1::text[], $2::text[], $3::text[], $4::text[], $5::text[],
         $6::text[], $7::int[], $8::int[], $9::text[]
       )
       ON CONFLICT (id) DO UPDATE SET
         book_id = EXCLUDED.book_id,
         slug = EXCLUDED.slug,
         name = EXCLUDED.name,
         roman_name = EXCLUDED.roman_name,
         description = EXCLUDED.description,
         display_order = EXCLUDED.display_order,
         bhajan_count = EXCLUDED.bhajan_count,
         updated_at = EXCLUDED.updated_at`,
      [
        categories.map((c) => c.id),
        categories.map(() => bookId),
        categories.map((c) => c.slug),
        categories.map((c) => c.name),
        categories.map((c) => c.romanName),
        categories.map((c) => c.description),
        categories.map((c) => c.displayOrder),
        categories.map((c) => c.bhajanCount),
        categories.map((c) => c.updatedAt),
      ]
    );

    // 5. Batched Upsert of all 678 Sindhi compositions in chunks of 100
    const CHUNK = 100;
    for (let i = 0; i < bhajans.length; i += CHUNK) {
      const slice = bhajans.slice(i, i + CHUNK);

      const fullLyricsArr = slice.map((b) =>
        [...(b.tek?.length ? [b.tek] : []), ...(b.lyrics || [])]
          .map((st) => st.join("\n"))
          .join("\n\n")
      );
      const fullRomanArr = slice.map((b) =>
        [...(b.romanTek?.length ? [b.romanTek] : []), ...(b.romanLyrics || [])]
          .map((st) => st.join("\n"))
          .join("\n\n")
      );
      const phoneticArr = slice.map((b, idx) => {
        const rawCombined = `${b.title} ${b.romanTitle} ${fullRomanArr[idx]} ${devanagariToPhonetic(fullLyricsArr[idx])}`;
        return normalizePhonetic(rawCombined);
      });

      await client.query(
        `INSERT INTO bhajans (
           id, book_id, category_id, slug, title, roman_title, first_line, heading,
           tek, roman_tek, verses, lyrics, roman_lyrics,
           alternate_spellings, tags, display_order, overall_order, is_demo, source, updated_at,
           full_lyrics_text, full_roman_lyrics_text, phonetic_text,
           page_number, page_label, bhajan_number
         )
         SELECT
           u.id, u.book_id, u.category_id, u.slug, u.title, u.roman_title, u.first_line, u.heading,
           u.tek_j::jsonb, u.rtek_j::jsonb, u.verses_j::jsonb, u.lyrics_j::jsonb, u.rlyrics_j::jsonb,
           ARRAY(SELECT jsonb_array_elements_text(u.alt_j::jsonb)),
           ARRAY(SELECT jsonb_array_elements_text(u.tags_j::jsonb)),
           u.display_order, u.overall_order, u.is_demo, u.source, u.updated_at,
           u.full_lyrics_text, u.full_roman_lyrics_text, u.phonetic_text,
           u.page_number, u.page_label, u.bhajan_number
         FROM UNNEST(
           $1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[],
           $9::text[], $10::text[], $11::text[], $12::text[], $13::text[],
           $14::text[], $15::text[],
           $16::int[], $17::int[], $18::boolean[], $19::text[], $20::text[],
           $21::text[], $22::text[], $23::text[],
           $24::int[], $25::text[], $26::int[]
         ) AS u(
           id, book_id, category_id, slug, title, roman_title, first_line, heading,
           tek_j, rtek_j, verses_j, lyrics_j, rlyrics_j,
           alt_j, tags_j,
           display_order, overall_order, is_demo, source, updated_at,
           full_lyrics_text, full_roman_lyrics_text, phonetic_text,
           page_number, page_label, bhajan_number
         )
         ON CONFLICT (id) DO UPDATE SET
           book_id = EXCLUDED.book_id,
           category_id = EXCLUDED.category_id,
           slug = EXCLUDED.slug,
           title = EXCLUDED.title,
           roman_title = EXCLUDED.roman_title,
           first_line = EXCLUDED.first_line,
           heading = EXCLUDED.heading,
           tek = EXCLUDED.tek,
           roman_tek = EXCLUDED.roman_tek,
           verses = EXCLUDED.verses,
           lyrics = EXCLUDED.lyrics,
           roman_lyrics = EXCLUDED.roman_lyrics,
           alternate_spellings = EXCLUDED.alternate_spellings,
           tags = EXCLUDED.tags,
           display_order = EXCLUDED.display_order,
           overall_order = EXCLUDED.overall_order,
           is_demo = EXCLUDED.is_demo,
           source = EXCLUDED.source,
           updated_at = EXCLUDED.updated_at,
           full_lyrics_text = EXCLUDED.full_lyrics_text,
           full_roman_lyrics_text = EXCLUDED.full_roman_lyrics_text,
           phonetic_text = EXCLUDED.phonetic_text,
           page_number = EXCLUDED.page_number,
           page_label = EXCLUDED.page_label,
           bhajan_number = EXCLUDED.bhajan_number`,
        [
          slice.map((b) => b.id),
          slice.map(() => bookId),
          slice.map((b) => b.categoryId),
          slice.map((b) => b.slug),
          slice.map((b) => b.title),
          slice.map((b) => b.romanTitle),
          slice.map((b) => b.firstLine),
          slice.map((b) => b.heading || ""),
          slice.map((b) => JSON.stringify(b.tek || [])),
          slice.map((b) => JSON.stringify(b.romanTek || [])),
          slice.map((b) => JSON.stringify(b.verses || [])),
          slice.map((b) => JSON.stringify(b.lyrics || [])),
          slice.map((b) => JSON.stringify(b.romanLyrics || [])),
          slice.map((b) => JSON.stringify(b.alternateSpellings || [])),
          slice.map((b) => JSON.stringify(b.tags || [])),
          slice.map((b) => b.displayOrder),
          slice.map((b) => b.overallOrder),
          slice.map((b) => Boolean(b.isDemo)),
          slice.map((b) => b.source),
          slice.map((b) => b.updatedAt),
          fullLyricsArr,
          fullRomanArr,
          phoneticArr,
          slice.map((b) => b.pageNumber ?? null),
          slice.map((b) => b.pageLabel ?? ""),
          slice.map((b) => b.bhajanNumber ?? null),
        ]
      );
    }

    // Clean any obsolete Sindhi slugs from earlier imports (Book 1 Hindi stays 100% untouched)
    const validSindhiIds = bhajans.map((b) => b.id);
    const delRes = await client.query(
      `DELETE FROM bhajans WHERE book_id = $1 AND NOT (id = ANY($2::text[]))`,
      [bookId, validSindhiIds]
    );
    if (delRes.rowCount > 0) {
      console.log(`Removed ${delRes.rowCount} obsolete/shifted Sindhi bhajan rows before clean sync.`);
    }

    await client.query("COMMIT");

    const counts = await client.query(
      `SELECT
         (SELECT COUNT(*)::int FROM books) AS books,
         (SELECT COUNT(*)::int FROM categories) AS categories,
         (SELECT COUNT(*)::int FROM bhajans) AS total_bhajans,
         (SELECT COUNT(*)::int FROM bhajans WHERE book_id = 'shri-amarapur-vaani') AS hindi_bhajans,
         (SELECT COUNT(*)::int FROM bhajans WHERE book_id = 'shri-amarapur-vaani-sindhi') AS sindhi_bhajans`
    );
    console.log("Migration complete! Neon live counts:", JSON.stringify(counts.rows[0]));
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    await client.end();
  }
}

migrateSindhiBook().catch((err) => {
  console.error("Sindhi migration failed:", err);
  process.exit(1);
});
