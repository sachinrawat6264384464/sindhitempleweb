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
  console.error("❌ Missing direct Neon connection string (DATABASE_URL_UNPOOLED) in .env.local");
  process.exit(1);
}

const searchMod = await import(pathToFileURL(path.resolve("src/lib/search.ts")).href);
const { normalizePhonetic } = searchMod;

async function migrate() {
  const client = new Client({ connectionString: directUrl });
  await client.connect();
  console.log("✅ Connected directly to Neon PostgreSQL (unpooled migration connection).");

  try {
    // 1. Apply schema
    const schemaSql = fs.readFileSync(path.join(process.cwd(), "db", "schema.sql"), "utf-8");
    await client.query(schemaSql);
    console.log("✅ Schema and pg_trgm indexes applied.");

    // 2. Load categories & bhajans from content/
    const categories = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), "content", "categories.json"), "utf-8")
    );
    const bhajansDir = path.join(process.cwd(), "content", "bhajans");
    const files = fs.readdirSync(bhajansDir).filter((f) => f.endsWith(".json"));
    const bhajans = files.map((f) => JSON.parse(fs.readFileSync(path.join(bhajansDir, f), "utf-8")));

    await client.query("BEGIN");

    // 3. Upsert Book
    const bookId = "shri-amarapur-vaani";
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
        "श्री अमरापुर वाणी",
        "Shri Amarapur Vaani",
        "Shri 1008 Sadguru Swami Teunram Ji Maharaj",
        "Shriman 108 Sadguru Swami Bhagat Prakash Ji Maharaj & Prem Prakash Mandal Trust, Amarapur Sthaan, Jaipur",
        "Complete sacred devotional collection of 919 bhajans arranged across 25 classical Raags with Devanagari Hindi and Hinglish transliteration.",
        1,
      ]
    );

    // 4. Upsert 25 Categories
    for (const c of categories) {
      const countInCat = bhajans.filter((b) => b.categoryId === c.id).length;
      await client.query(
        `INSERT INTO categories (id, book_id, slug, name, roman_name, description, display_order, bhajan_count, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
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
          c.id,
          bookId,
          c.slug,
          c.name,
          c.romanName,
          c.description || "",
          c.displayOrder,
          countInCat,
          c.updatedAt || "2026-12-20",
        ]
      );
    }
    console.log(`✅ Upserted ${categories.length} categories.`);

    // 5. Upsert all 919 Bhajans
    let count = 0;
    for (const b of bhajans) {
      const tek = Array.isArray(b.tek) ? b.tek : [];
      const romanTek = Array.isArray(b.romanTek) ? b.romanTek : [];
      const verses = Array.isArray(b.verses) ? b.verses : [];
      const lyrics = Array.isArray(b.lyrics) ? b.lyrics : [];
      const romanLyrics = Array.isArray(b.romanLyrics) ? b.romanLyrics : [];

      const fullLyricsText = [tek.join("\n"), lyrics.map((st) => st.join("\n")).join("\n")]
        .filter(Boolean)
        .join("\n");
      const fullRomanLyricsText = [
        romanTek.join("\n"),
        romanLyrics.map((st) => st.join("\n")).join("\n"),
      ]
        .filter(Boolean)
        .join("\n");

      const phoneticText = Array.from(
        new Set(
          normalizePhonetic(
            `${b.title} ${b.romanTitle} ${b.firstLine || ""} ${fullLyricsText} ${fullRomanLyricsText}`
          )
            .split(" ")
            .filter(Boolean)
        )
      ).join(" ");

      await client.query(
        `INSERT INTO bhajans (
           id, book_id, category_id, slug, title, roman_title, first_line, heading,
           tek, roman_tek, verses, lyrics, roman_lyrics,
           alternate_spellings, tags, display_order, overall_order,
           is_demo, source, updated_at,
           full_lyrics_text, full_roman_lyrics_text, phonetic_text
         ) VALUES (
           $1, $2, $3, $4, $5, $6, $7, $8,
           $9::jsonb, $10::jsonb, $11::jsonb, $12::jsonb, $13::jsonb,
           $14, $15, $16, $17,
           $18, $19, $20,
           $21, $22, $23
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
           phonetic_text = EXCLUDED.phonetic_text`,
        [
          b.id,
          bookId,
          b.categoryId,
          b.slug,
          b.title,
          b.romanTitle,
          b.firstLine || "",
          b.heading || "",
          JSON.stringify(tek),
          JSON.stringify(romanTek),
          JSON.stringify(verses),
          JSON.stringify(lyrics),
          JSON.stringify(romanLyrics),
          b.alternateSpellings || [],
          b.tags || [],
          b.displayOrder || 0,
          b.overallOrder || null,
          Boolean(b.isDemo),
          b.source || "Shri Amarapur Vaani",
          b.updatedAt || "2026-12-20",
          fullLyricsText,
          fullRomanLyricsText,
          phoneticText,
        ]
      );
      count++;
      if (count % 200 === 0) {
        console.log(`  ...migrated ${count}/${bhajans.length} bhajans`);
      }
    }

    await client.query("COMMIT");

    // 6. Verify counts directly from Neon
    const bookRes = await client.query("SELECT COUNT(*)::int AS cnt FROM books");
    const catRes = await client.query("SELECT COUNT(*)::int AS cnt FROM categories");
    const bhajanRes = await client.query("SELECT COUNT(*)::int AS cnt FROM bhajans");
    console.log(
      `🎉 Migration verified in Neon Postgres: ${bookRes.rows[0].cnt} book(s), ${catRes.rows[0].cnt} categories, ${bhajanRes.rows[0].cnt} bhajans.`
    );
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    console.error("❌ Migration failed:", err);
    process.exit(1);
  } finally {
    await client.end();
  }
}

migrate();
