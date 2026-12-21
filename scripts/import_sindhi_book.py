"""
Shri Amarapur Vaani (Sindhi Edition) - Dual-Source Parser, Cross-Verifier & JSON Exporter
Combines:
  1. Fresh 300-DPI inside-border Devanagari Sindhi OCR (from docs/Amrapur Vani Sindhi.pdf)
  2. Hinglish PDF text + Book Page markers (docs/Amrapur_Vani_Sindhi_Roman_Hinglish.pdf)
  3. DevanagariHinglishTransliterator for repairing edge-OCR words and generating missing lines

Exports:
  - content/amrapur_vani_sindhi.json
  - content/sindhi_categories.json
  - content/bhajans-sindhi/*.json
"""

import json
import os
import re
import sys
import unicodedata
import fitz

sys.path.append(r"d:\sindhi to hinenglish")
from pipeline.transliterator import DevanagariHinglishTransliterator

OCR_CKPT = r"C:\Users\Dell 5490T\.gemini\antigravity\brain\4f0e548d-44a8-4e8f-9ed3-356dcc58e0e3\scratch\sindhi_ocr_checkpoint.json"
ROMAN_PDF = r"docs\Amrapur_Vani_Sindhi_Roman_Hinglish.pdf"

BOOK_ID = "shri-amarapur-vaani-sindhi"
UPDATED_AT = "2026-12-21"

# Canonical 25 Sindhi Raags (Bhajans #1..#670)
SINDHI_RAAGS = [
    ("sindhi-raag-bhairav", "रागु भैरवु", "Raag Bhairav", 1, 4, "Early morning devotional compositions invoking divine protection and grace."),
    ("sindhi-raag-raamkali", "रागु रामकली", "Raag Raamkali", 5, 16, "Morning meditative Sindhi verses centered on Guru bhakti and awakening."),
    ("sindhi-raag-prabhaati", "रागु प्रभाती", "Raag Prabhaati", 17, 32, "Dawn awakening hymns calling devotees to early-morning simran."),
    ("sindhi-raag-aasaa", "रागु आसा", "Raag Aasaa", 33, 106, "Devotional longing, spiritual hope, and steadfast remembrance of the Lord."),
    ("sindhi-raag-vihaag", "रागु विहाग", "Raag Vihaag", 107, 126, "Evening contemplative compositions of peace and quiet surrender."),
    ("sindhi-raag-dhanaashri", "रागु धनाश्री", "Raag Dhanaashri", 127, 136, "Expressions of gratitude, divine grace, and spiritual contentment."),
    ("sindhi-raag-tori", "रागु तोड़ी", "Raag Tori", 137, 145, "Earnest prayers of humility and yearning for the True Master."),
    ("sindhi-raag-bhairvi", "रागु भैरवी", "Raag Bhairvi", 146, 264, "Classical devotional adoration, universal prayer, and satsang bhajans."),
    ("sindhi-raag-zilo", "रागु ज़िलो", "Raag Zilo", 265, 277, "Melodious folk-flavored devotional songs praising the holy Name."),
    ("sindhi-raag-basant", "रागु बसन्तु", "Raag Basant", 278, 281, "Spring hymns celebrating inner joy and love for the Satguru."),
    ("sindhi-raag-tilang", "रागु तिलंगु", "Raag Tilang", 282, 349, "Soulful poetry of devotion, detachment, and divine attachment."),
    ("sindhi-raag-huseni", "रागु हुसेनी", "Raag Huseni", 350, 353, "Sufi-inspired devotional verses on truth and vairagya."),
    ("sindhi-raag-kohiyaari", "रागु कोह्यारी", "Raag Kohiyaari", 354, 371, "Traditional Sindhi melodies of mystical surrender and seeking."),
    ("sindhi-raag-sorath", "रागु सोरठि", "Raag Sorath", 372, 381, "Nighttime praise, humility, and seeking refuge in the Supreme."),
    ("sindhi-raag-khambhaat", "रागु खंभातु", "Raag Khambhaat", 382, 396, "Spiritual counsel urging awakening from illusion and worldliness."),
    ("sindhi-raag-maalkanso", "रागु मालकंसो", "Raag Maalkanso", 397, 401, "Deep meditative compositions in the solemn midnight Raag Maalkanso."),
    ("sindhi-raag-saarang", "रागु सारंगु", "Raag Saarang", 402, 413, "Midday hymns bringing cooling peace through the nectar of Hari Naam."),
    ("sindhi-raag-kaamol", "रागु कामोल", "Raag Kaamol", 414, 418, "Intense devotion, loving surrender, and prayer for divine vision."),
    ("sindhi-raag-kalyaan", "रागु कल्याणु", "Raag Kalyaan", 419, 427, "Auspicious evening hymns invoking peace and spiritual well-being."),
    ("sindhi-raag-kanso", "रागु कंसो", "Raag Kanso", 428, 445, "Devotional praises celebrating divine play and inner realization."),
    ("sindhi-raag-pahaari", "रागु पहाड़ी", "Raag Pahaari", 446, 532, "Melodic folk-inspired Sindhi hymns for congregation singing."),
    ("sindhi-raag-loraau", "रागु लोड़ाऊ", "Raag Loraau", 533, 560, "Traditional Sindhi Raag Loraau verses of longing and devotion."),
    ("sindhi-raag-pilo", "रागु पीलो", "Raag Pilo", 561, 598, "Tender prayers celebrating divine mercy and Satguru's refuge."),
    ("sindhi-raag-maanjh", "रागु मांझु", "Raag Maanjh", 599, 605, "Authentic Sindhi Maanjh compositions of profound love."),
    ("sindhi-raag-jog", "रागु जोगु", "Raag Jog", 606, 670, "High yogic wisdom, self-realization, and liberation in Supreme Truth."),
]

EXTRA_CATEGORIES = [
    ("sindhi-salok-mala", "सलोक माला १०८", "Salok Mala 108", 26, "108 sacred contemplative Sindhi Saloks by Swami Teunram Ji Maharaj."),
    ("sindhi-dhun-aarti", "श्री अमरापुर धुनि, आरती व पल्लव", "Dhun, Aarti & Pallav", 27, "Shri Amarapur Dhun, traditional Aartis, Chhand, and closing Pallav."),
]

DEV_DIGITS = str.maketrans("०१२३४५६७८९", "0123456789")


def raag_for_bhajan_num(num: int):
    for cid, name, rname, lo, hi, _ in SINDHI_RAAGS:
        if lo <= num <= hi:
            return cid, name, rname, num - lo + 1
    return "sindhi-raag-bhairav", "रागु भैरवु", "Raag Bhairav", num


def slugify(text: str) -> str:
    s = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode("ascii").lower()
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    return re.sub(r"-{2,}", "-", s)[:68]


def is_dev_noise(line: str) -> bool:
    s = line.strip()
    if not s:
        return True
    s_norm = re.sub(r"[\s।\|॥\.!]+", "", s)
    if re.search(r"(?:सत्?‌?नाम|सतनाम|सतनास)\s*साक्षी?", s_norm) or s_norm in {
        "ॐसत्नामसाक्षी", "ऊँसत्नामसाक्षी", "श्रीसत्नामसाक्षी", "हींसतनामसाक्षी"
    }:
        return True
    if "अमरापुर" in s and "वाणी" in s and len(s) < 35 and "टेक" not in s and "धुनि" not in s:
        return True
    if re.match(r"^[।\|\s]*श्री\s+अमरापुर\s+वाणी", s):
        return True
    if re.match(r"^(?:ही|हैं|त|प|कि|क्|\|)$", s):
        return True
    if re.match(r"^[\d०-९\s\|।॥\.]+$", s):
        return True
    return False


def clean_dev_text(line: str) -> str:
    s = unicodedata.normalize("NFC", line).strip()
    s = s.replace("\u200c", "").replace("\u200d", "").replace("\u0951", "").replace("\u0952", "")
    s = re.sub(r"^[\|\s]+", "", s)
    s = re.sub(r"[\s\|]+$", "", s)
    s = re.sub(r"^35\s+", "ॐ ", s)
    s = re.sub(r"[।\|]{2,}", "॥", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def match_dev_bhajan_header(line: str):
    s = (
        line.replace("\u0952", "")
        .replace("\u0951", "")
        .replace("\u200c", "")
        .replace("\u200d", "")
        .translate(DEV_DIGITS)
        .replace("]", "1")
        .strip()
    )
    is_hdr_words = bool(re.search(r"(?:रा\S{1,4})\s+\S+\s+(?:भजन|भज[नुा]*)", s))
    if not is_hdr_words:
        if re.search(r"भज[नुा]*\s*[।\|॥\.]*\s*[\d।\|]*\s*[।\|॥\.]+\s*\d+", s):
            is_hdr_words = True
    if not is_hdr_words:
        return None
    nums = [int(x) for x in re.findall(r"\d+", s)]
    return nums


def extract_ocr_lines_by_bp():
    with open(OCR_CKPT, "r", encoding="utf-8") as f:
        ocr = json.load(f)
    by_bp = {}
    for item in ocr:
        if item["sheet"] >= 13:
            bp = (item["sheet"] - 13) * 2 + (1 if item["side"] == "L" else 2)
            by_bp[bp] = item["text"]
    return by_bp


def extract_roman_lines_by_bp():
    doc = fitz.open(ROMAN_PDF)
    full = "\n".join(p.get_text("text") for p in doc)
    by_bp = {}
    cur = None
    buf = []
    for line in full.splitlines():
        m = re.match(r"^---\s*Book Page\s*(\d+)\s*---\s*$", line.strip())
        if m:
            if cur is not None:
                by_bp[cur] = buf
            cur = int(m.group(1))
            buf = []
        elif cur is not None:
            buf.append(line)
    if cur is not None:
        by_bp[cur] = buf
    return by_bp


def match_roman_bhajan_header(line: str, expected_hint: int | None = None):
    s = line.strip()
    if not s or "Tek" in s:
        return None

    m = re.search(r"(?:Raag|Rag|Raj|Raagu)\s+[^\d\|]+\|\|?\s*([^\|]*)\|\|?\s*([^\|]+)", s, re.I)
    if not m and len(s) < 42 and ("||" in s or " | " in s):
        # Garbled header patterns like 'HSM nA Naja || 10 || 43/ ||', 'HS Atte AT || 15 | 54> ||', '1 < a7 Yaja | 1 0 11 5H6/ ||'
        m = re.search(r"^[A-Za-z0-9\[\|\<\>\s]{2,26}\|\|?\s*([^\|]{1,6})\s*\|\|?\s*([^\|]{1,8})\s*[\|/]*$", s)

    if m:
        raw_b = re.sub(r"[^0-9]", "", m.group(2).replace("/", "").replace(">", "5").replace("H", "8"))
        if raw_b:
            bnum = int(raw_b)
            # Fix doubled digit typos e.g. 336 -> 36, 3302 -> 302, 3346 -> 346, 4601 -> 460
            if bnum == 4601:
                bnum = 460
            elif len(str(bnum)) in (3, 4) and str(bnum)[0] == str(bnum)[1]:
                alt = int(str(bnum)[1:])
                if expected_hint is None or abs(alt - expected_hint) <= 4:
                    bnum = alt
            if expected_hint is not None and abs(bnum - expected_hint) <= 6:
                return bnum
            if expected_hint is not None and str(expected_hint).startswith(raw_b) and len(raw_b) >= 2:
                return expected_hint
            if expected_hint is not None and bnum > expected_hint + 100 and str(bnum).endswith(str(expected_hint)):
                return expected_hint
            if 1 <= bnum <= 670 and expected_hint is None:
                return bnum

    if (
        len(s) < 42
        and expected_hint is not None
        and ("||" in s or " | " in s)
        and re.search(r"(?:Jhaj|Yaja|Najan|Jay|Naja|Talakh|Bhar|Bhaj|Atte)", s, re.I)
    ):
        return expected_hint
    return None


def split_dev_bhajan_stanzas(lines):
    tek = []
    verses = []
    cur_buf = []
    found_tek = False

    for raw in lines:
        s = clean_dev_text(raw)
        if not s:
            continue
        if re.search(r"(?:टेक|देक|ढेक|टेकु)\s*[।\|॥\s]*$", s):
            body = re.sub(r"[।\|॥\.\s]*(?:टेक|देक|ढेक|टेकु)\s*[।\|॥\s]*$", "", s).strip()
            if body:
                cur_buf.append(body)
            if cur_buf:
                tek = cur_buf
            cur_buf = []
            found_tek = True
            continue

        m_v = re.search(r"[।\|॥]+\s*(\d{1,2}|\||।)\s*[।\|॥\s]*$", s)
        if not m_v:
            m_v = re.search(r"\s+(\d{1,2})\s*[।\|॥]+\s*$", s)
        if m_v:
            delim_token = m_v.group(1)
            full_tail = s[m_v.start():]
            if delim_token in ("|", "।") and "॥" not in full_tail and "||" not in full_tail:
                m_v = None

        if m_v:
            body = s[:m_v.start()].strip()
            if body:
                cur_buf.append(body)
            if cur_buf:
                if not found_tek:
                    tek = cur_buf
                    found_tek = True
                else:
                    verses.append(cur_buf)
            cur_buf = []
        else:
            cur_buf.append(s)

    if cur_buf:
        if not found_tek and not tek:
            tek = cur_buf
        else:
            verses.append(cur_buf)

    if not tek and verses:
        tek = verses.pop(0)
    return tek, verses


def split_roman_bhajan_stanzas(lines):
    tek = []
    verses = []
    cur_buf = []
    found_tek = False

    for raw in lines:
        s = raw.strip()
        if not s:
            continue
        if re.search(r"\|\|?\s*Tek\s*\|\|?\s*$", s, re.I):
            body = re.sub(r"\s*\|\|?\s*Tek\s*\|\|?\s*$", "", s, flags=re.I).strip()
            if body:
                cur_buf.append(body)
            if cur_buf:
                tek = cur_buf
            cur_buf = []
            found_tek = True
            continue

        m_v = re.search(r"\s*\|\|?\s*(\d{1,2})\s*\|\|?\s*$", s)
        if m_v:
            body = s[:m_v.start()].strip()
            if body:
                cur_buf.append(body)
            if cur_buf:
                if not found_tek:
                    tek = cur_buf
                    found_tek = True
                else:
                    verses.append(cur_buf)
            cur_buf = []
        else:
            s_clean = re.sub(r"\s*\|\s*$", "", s).strip()
            if s_clean:
                cur_buf.append(s_clean)

    if cur_buf:
        if not found_tek and not tek:
            tek = cur_buf
        else:
            verses.append(cur_buf)

    if not tek and verses:
        tek = verses.pop(0)
    return tek, verses


def clean_hinglish_token_text(t: str) -> str:
    t = re.sub(r"\s+", " ", t).strip()
    t = re.sub(r"\bTeoon\b", "Teun", t)
    t = re.sub(r"\bGyan\b", "Gyaan", t)
    t = re.sub(r"\bgyan\b", "gyaan", t)
    t = re.sub(r"\bShafilat\b", "Ghaflat", t)
    t = re.sub(r"\bshafilat\b", "ghaflat", t)
    return t


def first_consonant_key(word: str) -> str:
    w = re.sub(r"[^a-z]", "", word.lower())
    return w[0] if w else ""


def align_and_repair_hinglish(dev_stanzas, rom_stanzas, transliterator):
    if not rom_stanzas:
        out = [[clean_hinglish_token_text(transliterator.transliterate_line(l)) for l in st] for st in dev_stanzas]
        return out, len(dev_stanzas)

    repaired = []
    repair_count = 0
    for idx, dev_st in enumerate(dev_stanzas):
        dev_trans_lines = [clean_hinglish_token_text(transliterator.transliterate_line(l)) for l in dev_st]
        if idx < len(rom_stanzas):
            rom_st = rom_stanzas[idx]
            rom_joined = clean_hinglish_token_text(" ".join(rom_st))
            has_ocr_garbage = bool(re.search(r"[\[\]<>&@]|(?<![\s\|])\d(?![\s\|])", rom_joined))
            dev_trans_first = dev_trans_lines[0].split()[0] if dev_trans_lines and dev_trans_lines[0].split() else ""
            rom_words = rom_joined.split()
            rom_first = rom_words[0] if rom_words else ""
            c_dev = first_consonant_key(dev_trans_first)
            c_rom = first_consonant_key(rom_first)
            equiv_first = (
                c_dev == c_rom
                or {c_dev, c_rom} <= {"b", "v"}
                or {c_dev, c_rom} <= {"s", "c"}
                or {c_dev, c_rom} <= {"k", "c", "q"}
                or {c_dev, c_rom} <= {"i", "e", "y"}
                or {c_dev, c_rom} <= {"u", "o"}
            )
            if has_ocr_garbage:
                repaired.append(dev_trans_lines)
                repair_count += 1
            elif not equiv_first and dev_trans_first and len(rom_words) >= 2:
                fixed_st = [clean_hinglish_token_text(x) for x in rom_st]
                l0_words = fixed_st[0].split()
                if l0_words:
                    l0_words[0] = dev_trans_first
                    fixed_st[0] = clean_hinglish_token_text(" ".join(l0_words))
                repaired.append(fixed_st)
                repair_count += 1
            else:
                repaired.append([clean_hinglish_token_text(x) for x in rom_st])
        else:
            repaired.append(dev_trans_lines)
            repair_count += 1
    return repaired, repair_count


def split_merged_entries(bhajan_map, missing_nums, peer_map, is_dev: bool):
    """If bhajan N was merged inside N-1 due to a corrupted/missing header line, split using N's known Book Page & Tek/Verse markers."""
    for miss in sorted(missing_nums):
        prev_key = miss - 1
        if prev_key not in bhajan_map:
            continue
        items = bhajan_map[prev_key]["items"]  # list of (bp, line)
        target_bp = peer_map[miss]["page"] if miss in peer_map else bhajan_map[prev_key]["page"]

        # Find first line on/after target_bp where a NEW Tek begins or right after a final verse (3/4/5) at target_bp
        split_idx = None
        last_verse_before_bp = None
        for idx, (bp, line) in enumerate(items):
            if idx == 0:
                continue
            if bp >= target_bp:
                if is_dev:
                    if re.search(r"(?:टेक|देक|ढेक|टेकु)\s*[।\|॥\s]*$", clean_dev_text(line)):
                        # Walk back to previous verse marker (max 4 lines back)
                        back = idx - 1
                        while back > 0 and idx - back <= 4:
                            prev_l = clean_dev_text(items[back][1])
                            if re.search(r"[।\|॥]\s*\d{1,2}\s*[।\|॥\s]*$", prev_l):
                                split_idx = back + 1
                                break
                            back -= 1
                        if split_idx is not None:
                            break
                else:
                    if re.search(r"\|\|?\s*Tek\s*\|\|?\s*$", line, re.I):
                        back = idx - 1
                        while back > 0 and idx - back <= 4:
                            if re.search(r"\|\|?\s*\d{1,2}\s*\|\|?\s*$", items[back][1]):
                                split_idx = back + 1
                                break
                            back -= 1
                        if split_idx is not None:
                            break

        # Fallback: split right after the last verse marker >= 3 if bp matched
        if split_idx is None:
            for idx, (bp, line) in enumerate(items):
                if bp >= target_bp and idx >= 4:
                    if re.search(r"(?:\|\|?\s*[3-6]\s*\|\|?|[।\|॥]\s*[3-6]\s*[।\|॥])\s*$", line.translate(DEV_DIGITS)):
                        split_idx = idx + 1
                        break

        if split_idx is not None and 1 <= split_idx < len(items):
            bhajan_map[miss] = {"page": items[split_idx][0], "items": items[split_idx:]}
            bhajan_map[prev_key]["items"] = items[:split_idx]


def make_bhajan_record(
    overall_num: int,
    cat_id: str,
    cat_name: str,
    cat_roman: str,
    disp_order: int,
    page_num: int,
    dev_tek: list,
    dev_verses: list,
    rom_tek: list,
    rom_verses: list,
    used_slugs: set,
    custom_heading: str | None = None,
    custom_tags: list | None = None,
    bhajan_num_override: int | None = None,
    alternate_spellings: list | None = None,
):
    title_raw = dev_tek[0] if dev_tek else (dev_verses[0][0] if dev_verses else f"भजन {overall_num}")
    title = re.sub(r"[।॥\|,\s]+$", "", title_raw).strip()
    rom_title_raw = rom_tek[0] if rom_tek else (rom_verses[0][0] if rom_verses else f"Bhajan {overall_num}")
    roman_title = re.sub(r"[,\|\.\s]+$", "", rom_title_raw).strip()
    if not roman_title:
        roman_title = f"Bhajan {overall_num}"

    base_slug = f"sindhi-{slugify(roman_title) or f'bhajan-{overall_num}'}"
    slug = base_slug
    if slug in used_slugs:
        slug = f"{base_slug}-{overall_num}"
    used_slugs.add(slug)

    dev_lyrics = ([dev_tek] if dev_tek else []) + dev_verses
    rom_lyrics = ([rom_tek] if rom_tek else []) + rom_verses

    verses_objs = []
    for i, v_lines in enumerate(dev_verses, start=1):
        r_lines = rom_verses[i - 1] if i - 1 < len(rom_verses) else []
        verses_objs.append({"verseNumber": i, "lines": v_lines, "romanLines": r_lines})

    heading = custom_heading or f"।। {cat_name} भजनु ।। {disp_order} ।। {overall_num} ।।"
    tags = custom_tags or [cat_roman.lower().replace(" ", "-"), "sindhi-edition", "amarapur-vaani-sindhi"]

    return {
        "id": slug,
        "bookId": BOOK_ID,
        "slug": slug,
        "categoryId": cat_id,
        "categoryName": cat_name,
        "romanCategoryName": cat_roman,
        "title": title,
        "romanTitle": roman_title,
        "firstLine": title,
        "heading": heading,
        "tek": dev_tek,
        "romanTek": rom_tek,
        "verses": verses_objs,
        "lyrics": dev_lyrics,
        "romanLyrics": rom_lyrics,
        "alternateSpellings": alternate_spellings or [],
        "tags": tags,
        "displayOrder": disp_order,
        "overallOrder": overall_num,
        "bhajanNumber": bhajan_num_override if bhajan_num_override is not None else overall_num,
        "pageNumber": page_num,
        "pageLabel": str(page_num),
        "isDemo": False,
        "source": f"Shri Amarapur Vaani (Sindhi) — Page {page_num}",
        "updatedAt": UPDATED_AT,
    }


def parse_salok_mala_and_extras(ocr_by_bp, roman_by_bp, trans, used_slugs):
    """Parse Salok Mala 108 (pages 372-392) grouped into 4 readable chapters + Dhun/Aarti/Pallav (pages 393-396)."""
    records = []

    # 1. Salok Mala 108 (pages 372..392) -> group into 4 balanced chapters (Saloks 1-27, 28-54, 55-81, 82-108)
    salok_dev_stream = []
    for bp in range(372, 393):
        for raw in ocr_by_bp.get(bp, "").splitlines():
            if is_dev_noise(raw) or "सलोक माला" in raw:
                continue
            salok_dev_stream.append((bp, raw.strip()))

    salok_rom_stream = []
    for bp in range(372, 393):
        for raw in roman_by_bp.get(bp, []):
            s = raw.strip()
            if not s or "Shri Satnam" in s or "Slok Mala" in s or "Shlok Mala" in s:
                continue
            salok_rom_stream.append((bp, s))

    # Split individual Saloks by trailing ।। N ।। / || N ||
    dev_saloks = []
    buf = []
    s_bp = 372
    for bp, raw in salok_dev_stream:
        s = clean_dev_text(raw)
        if not s:
            continue
        if not buf:
            s_bp = bp
        m = re.search(r"[।\|॥]+\s*(\d{1,3}|\||।)\s*[।\|॥\s]*$", s)
        if not m:
            m = re.search(r"\s+(\d{1,3})\s*[।\|॥]+\s*$", s)
        if m and m.group(1) in ("|", "।") and "॥" not in s[m.start():] and "||" not in s[m.start():]:
            m = None
        if m:
            body = s[:m.start()].strip()
            if body:
                buf.append(body)
            if buf:
                dev_saloks.append((s_bp, buf))
            buf = []
        else:
            buf.append(s)
    if buf:
        dev_saloks.append((s_bp, buf))

    rom_saloks = []
    rbuf = []
    for bp, raw in salok_rom_stream:
        m = re.search(r"\s*\|\|?\s*(\d{1,3})\s*\|\|?\s*$", raw)
        if m:
            body = raw[:m.start()].strip()
            if body:
                rbuf.append(body)
            if rbuf:
                rom_saloks.append(rbuf)
            rbuf = []
        else:
            rbuf.append(re.sub(r"\s*\|\s*$", "", raw).strip())
    if rbuf:
        rom_saloks.append(rbuf)

    # Group into 4 clean chapters of ~27 Saloks so each is easy to read
    chunk_size = max(1, (len(dev_saloks) + 3) // 4)
    for g_idx in range(4):
        chunk_dev = dev_saloks[g_idx * chunk_size : (g_idx + 1) * chunk_size]
        if not chunk_dev:
            continue
        chunk_rom = rom_saloks[g_idx * chunk_size : (g_idx + 1) * chunk_size] if g_idx * chunk_size < len(rom_saloks) else []
        start_bp = chunk_dev[0][0]
        dev_stanzas = [x[1] for x in chunk_dev]
        fixed_rom, _ = align_and_repair_hinglish(dev_stanzas, chunk_rom, trans)
        s_from = g_idx * chunk_size + 1
        s_to = g_idx * chunk_size + len(chunk_dev)

        rec = make_bhajan_record(
            overall_num=671 + g_idx,
            cat_id="sindhi-salok-mala",
            cat_name="सलोक माला १०८",
            cat_roman="Salok Mala 108",
            disp_order=g_idx + 1,
            page_num=start_bp,
            dev_tek=[],
            dev_verses=dev_stanzas,
            rom_tek=[],
            rom_verses=fixed_rom,
            used_slugs=used_slugs,
            custom_heading=f"।। सलोक माला (सलोक {s_from}–{s_to}) ।।",
            custom_tags=["salok-mala", "sindhi-edition", "amarapur-vaani-sindhi"],
            bhajan_num_override=s_from,
        )
        rec["title"] = f"सलोक माला (सलोक {s_from}–{s_to})"
        rec["romanTitle"] = f"Salok Mala (Salok {s_from}–{s_to})"
        rec["firstLine"] = dev_stanzas[0][0] if dev_stanzas else rec["title"]
        records.append(rec)

    # 2. Pages 393..396: Shri Amrapur Dhun, Aartis & Chhand/Pallav
    sections_393 = [
        ("Shri Amarapur Dhun", "श्री अमरापुर धुनि", 393, 393, 1, 675),
        ("Aarti — Sadguru Swami Teunram Ji Maharaj", "आरती — श्री स्वामी टेऊँराम जी महाराज", 394, 394, 2, 676),
        ("Aarti — Sadguru Swami Sarvanand Ji Maharaj", "आरती — श्री स्वामी सर्वानन्द जी महाराज", 395, 395, 3, 677),
        ("Chhand & Pallav", "छन्द व पल्लव", 396, 396, 4, 678),
    ]
    for r_title, d_title, bp_start, bp_end, d_ord, o_num in sections_393:
        d_lines = [
            clean_dev_text(l)
            for bp in range(bp_start, bp_end + 1)
            for l in ocr_by_bp.get(bp, "").splitlines()
            if not is_dev_noise(l) and clean_dev_text(l)
        ]
        r_lines = [
            clean_hinglish_token_text(l)
            for bp in range(bp_start, bp_end + 1)
            for l in roman_by_bp.get(bp, [])
            if l.strip() and not l.strip().startswith("|| Shri Satnam")
        ]
        dev_chunks = [d_lines[i : i + 4] for i in range(0, len(d_lines), 4)] or [[d_title]]
        rom_chunks = [r_lines[i : i + 4] for i in range(0, len(r_lines), 4)]
        fixed_rom, _ = align_and_repair_hinglish(dev_chunks, rom_chunks, trans)

        rec = make_bhajan_record(
            overall_num=o_num,
            cat_id="sindhi-dhun-aarti",
            cat_name="श्री अमरापुर धुनि, आरती व पल्लव",
            cat_roman="Dhun, Aarti & Pallav",
            disp_order=d_ord,
            page_num=bp_start,
            dev_tek=[],
            dev_verses=dev_chunks,
            rom_tek=[],
            rom_verses=fixed_rom,
            used_slugs=used_slugs,
            custom_heading=f"।। {d_title} ।।",
            custom_tags=["aarti", "dhun", "sindhi-edition", "amarapur-vaani-sindhi"],
            bhajan_num_override=d_ord,
        )
        rec["title"] = d_title
        rec["romanTitle"] = r_title
        rec["firstLine"] = d_lines[0] if d_lines else d_title
        records.append(rec)

    return records


def main():
    write_mode = "--write" in sys.argv
    ocr_by_bp = extract_ocr_lines_by_bp()
    roman_by_bp = extract_roman_lines_by_bp()
    trans = DevanagariHinglishTransliterator()

    # Collect sequential Devanagari stream (bp 1..371)
    dev_stream = []
    for bp in range(1, 372):
        for raw in ocr_by_bp.get(bp, "").splitlines():
            if not is_dev_noise(raw):
                dev_stream.append((bp, raw.strip()))

    rom_stream = []
    for bp in range(1, 372):
        for raw in roman_by_bp.get(bp, []):
            s = raw.strip()
            if not s or s.startswith("|| Shri Satnam") or s == "| Shri Amrapur Vani":
                continue
            rom_stream.append((bp, s))

    # Pass 2 (first!): Extract monotonic Hinglish Bhajans -> 670/670
    rom_bhajans = {}
    cur_rnum = None
    cur_rbp = 1
    cur_ritems = []
    exp_r = 1
    for bp, raw in rom_stream:
        bnum = match_roman_bhajan_header(raw, exp_r)
        if bnum is not None and exp_r <= bnum <= min(670, exp_r + 6) and bnum not in rom_bhajans:
            if cur_rnum is not None:
                rom_bhajans[cur_rnum] = {"page": cur_rbp, "items": cur_ritems}
            cur_rnum = bnum
            cur_rbp = bp
            cur_ritems = []
            exp_r = bnum + 1
            continue
        if cur_rnum is not None:
            cur_ritems.append((bp, raw))
    if cur_rnum is not None and cur_rnum not in rom_bhajans:
        rom_bhajans[cur_rnum] = {"page": cur_rbp, "items": cur_ritems}

    # Stage 1: Exact page-anchored Devanagari headers (eliminates off-by-1 drift completely)
    header_hits = []  # list of (stream_idx, bp, raw, hdr_nums)
    for idx, (bp, raw) in enumerate(dev_stream):
        hdr_nums = match_dev_bhajan_header(raw)
        if hdr_nums is not None:
            header_hits.append((idx, bp, raw, hdr_nums))

    anchored = {}  # stream_idx -> bnum
    used_bnums = set()

    def rom_page_for(cand: int) -> int | None:
        if cand in rom_bhajans:
            return rom_bhajans[cand]["page"]
        if cand - 1 in rom_bhajans:
            return rom_bhajans[cand - 1]["page"]
        return None

    # First pass: exact bnum match on exact/adjacent Book Page
    prev_bnum = 0
    for idx, bp, raw, hdr_nums in header_hits:
        matched = None
        for cand in reversed(hdr_nums):
            if cand > prev_bnum and cand <= 670 and cand not in used_bnums:
                rp = rom_page_for(cand)
                if rp is not None and abs(bp - rp) <= 1:
                    # Also verify local raag number matches if available and cand >= 10
                    _, _, _, lx = raag_for_bhajan_num(cand)
                    if len(hdr_nums) >= 2 and hdr_nums[0] > 0 and abs(hdr_nums[0] - lx) > 3 and cand != prev_bnum + 1:
                        # Check if another candidate matches both
                        continue
                    matched = cand
                    break
        if matched is not None:
            anchored[idx] = matched
            used_bnums.add(matched)
            prev_bnum = matched

    # Second pass: assign remaining header_hits strictly inside the valid (prev_bnum .. next_bnum) gap!
    hit_indices = [h[0] for h in header_hits]
    for pos, (idx, bp, raw, hdr_nums) in enumerate(header_hits):
        if idx in anchored:
            continue
        left_b = 0
        for j in range(pos - 1, -1, -1):
            if hit_indices[j] in anchored:
                left_b = anchored[hit_indices[j]]
                break
        right_b = 671
        for j in range(pos + 1, len(header_hits)):
            if hit_indices[j] in anchored:
                right_b = anchored[hit_indices[j]]
                break

        best_cand = None
        best_sc = -1
        for cand in range(left_b + 1, right_b):
            if cand in used_bnums:
                continue
            rp = rom_page_for(cand)
            if rp is not None and abs(bp - rp) > 1:
                continue
            _, _, _, lx = raag_for_bhajan_num(cand)
            sc = 0
            if any(
                str(cand).startswith(str(x))
                or str(cand).endswith(str(x))
                or (len(str(cand)) == 3 and len(str(x)) == 2 and str(cand)[1] == "1" and str(cand)[0] + str(cand)[2] == str(x))
                for x in hdr_nums
                if x >= 1
            ):
                sc += 6
            if len(hdr_nums) >= 1 and (
                abs(hdr_nums[0] - lx) <= 1
                or (len(str(lx)) == 2 and str(lx)[1] == "1" and hdr_nums[0] == int(str(lx)[0]))
            ):
                sc += 5
            if rp is not None and bp == rp:
                sc += 2
            if cand == left_b + 1:
                sc += 1
            if sc > best_sc:
                best_sc = sc
                best_cand = cand
        if best_cand is not None:
            anchored[idx] = best_cand
            used_bnums.add(best_cand)

    # Slice dev_stream using anchored header positions
    dev_bhajans = {}
    sorted_anchors = sorted(anchored.items(), key=lambda kv: kv[0])
    for a_i, (s_idx, bnum) in enumerate(sorted_anchors):
        end_idx = sorted_anchors[a_i + 1][0] if a_i + 1 < len(sorted_anchors) else len(dev_stream)
        items = dev_stream[s_idx + 1 : end_idx]
        if items:
            dev_bhajans[bnum] = {"page": dev_stream[s_idx][0], "items": items}
        else:
            dev_bhajans[bnum] = {"page": dev_stream[s_idx][0], "items": []}

    # Pass 3: Cross-split any missed Roman headers using dev_bhajans
    rom_missing_1 = [i for i in range(1, 671) if i not in rom_bhajans]
    split_merged_entries(rom_bhajans, rom_missing_1, dev_bhajans, is_dev=False)

    # Pass 4: Split any remaining missing Devanagari headers anchored by rom_bhajans[miss]["page"] + tek/verse endings
    # Handle consecutive misses in order
    for miss in range(1, 671):
        if miss in dev_bhajans:
            continue
        prev_key = miss - 1
        if prev_key not in dev_bhajans:
            continue
        items = dev_bhajans[prev_key]["items"]
        target_bp = rom_bhajans[miss]["page"] if miss in rom_bhajans else dev_bhajans[prev_key]["page"]

        split_idx = None
        for idx, (bp, line) in enumerate(items):
            if idx < 2:
                continue
            if bp >= target_bp and re.search(r"(?:टेक|देक|ढेक|टेकु)\s*[।\|॥\s]*$", clean_dev_text(line)):
                back = idx - 1
                while back > 0 and idx - back <= 4:
                    prev_l = clean_dev_text(items[back][1]).translate(DEV_DIGITS)
                    if re.search(r"[।\|॥]\s*(\d{1,2}|\||।)\s*[।\|॥\s]*$", prev_l):
                        split_idx = back + 1
                        break
                    back -= 1
                if split_idx is not None:
                    break

        if split_idx is None:
            # Fallback: look for first end-of-verse >= 3 on/around target_bp
            for idx, (bp, line) in enumerate(items):
                if idx >= 4 and bp >= target_bp:
                    prev_l = clean_dev_text(line).translate(DEV_DIGITS)
                    if re.search(r"[।\|॥]\s*[3-6]\s*[।\|॥\s]*$", prev_l):
                        split_idx = idx + 1
                        break

        if split_idx is not None and 1 <= split_idx < len(items):
            dev_bhajans[miss] = {"page": items[split_idx][0], "items": items[split_idx:]}
            dev_bhajans[prev_key]["items"] = items[:split_idx]

    dev_missing_final = [i for i in range(1, 671) if i not in dev_bhajans]
    rom_missing_final = [i for i in range(1, 671) if i not in rom_bhajans]
    print(f"After cross-split -> Devanagari: {len(dev_bhajans)}/670 (missing {dev_missing_final})")
    print(f"After cross-split -> Hinglish:   {len(rom_bhajans)}/670 (missing {rom_missing_final})")

    # Build final paired records for all present bhajans 1..670 + Salok Mala + Dhun/Aarti
    used_slugs = set()
    all_records = []
    total_repairs = 0

    for num in range(1, 671):
        d_entry = dev_bhajans.get(num)
        r_entry = rom_bhajans.get(num)
        if not d_entry and not r_entry:
            continue

        cat_id, cat_name, cat_roman, disp_order = raag_for_bhajan_num(num)
        page_num = (r_entry["page"] if r_entry else None) or (d_entry["page"] if d_entry else 1)

        if d_entry:
            dev_tek, dev_verses = split_dev_bhajan_stanzas([x[1] for x in d_entry["items"]])
        else:
            dev_tek, dev_verses = [], []

        if r_entry:
            rom_tek, rom_verses = split_roman_bhajan_stanzas([x[1] for x in r_entry["items"]])
        else:
            rom_tek, rom_verses = [], []

        if d_entry:
            dev_stanzas = ([dev_tek] if dev_tek else []) + dev_verses
            rom_stanzas = ([rom_tek] if rom_tek else []) + rom_verses
            fixed_rom_stanzas, rep = align_and_repair_hinglish(dev_stanzas, rom_stanzas, trans)
            total_repairs += rep
            if dev_tek and fixed_rom_stanzas:
                out_rom_tek = fixed_rom_stanzas[0]
                out_rom_verses = fixed_rom_stanzas[1:]
            else:
                out_rom_tek = []
                out_rom_verses = fixed_rom_stanzas
        else:
            out_rom_tek, out_rom_verses = rom_tek, rom_verses

        # Preserve differing raw lines from Amrapur_Vani_Sindhi_Roman_Hinglish.pdf as searchable alternateSpellings
        repaired_flat_set = {
            re.sub(r"[\s\|\.\,]+", " ", l).strip().lower()
            for st in (([out_rom_tek] if out_rom_tek else []) + out_rom_verses)
            for l in st
        }
        alt_spellings = []
        seen_alt = set()
        for raw_st in ([rom_tek] if rom_tek else []) + rom_verses:
            for raw_l in raw_st:
                cand = clean_hinglish_token_text(raw_l)
                norm_cand = re.sub(r"[\s\|\.\,]+", " ", cand).strip().lower()
                if len(norm_cand) >= 4 and norm_cand not in repaired_flat_set and norm_cand not in seen_alt:
                    seen_alt.add(norm_cand)
                    alt_spellings.append(cand)

        rec = make_bhajan_record(
            overall_num=num,
            cat_id=cat_id,
            cat_name=cat_name,
            cat_roman=cat_roman,
            disp_order=disp_order,
            page_num=page_num,
            dev_tek=dev_tek,
            dev_verses=dev_verses,
            rom_tek=out_rom_tek,
            rom_verses=out_rom_verses,
            used_slugs=used_slugs,
            alternate_spellings=alt_spellings,
        )
        all_records.append(rec)

    extra_records = parse_salok_mala_and_extras(ocr_by_bp, roman_by_bp, trans, used_slugs)
    all_records.extend(extra_records)

    print(f"Total Sindhi edition compositions built: {len(all_records)} (Raag Bhajans: {len(all_records) - len(extra_records)}, Salok/Aarti: {len(extra_records)})")
    print(f"Total Hinglish edge/OCR stanza repairs applied: {total_repairs}")

    if write_mode:
        categories_out = []
        for idx, (cid, name, rname, _, _, desc) in enumerate(SINDHI_RAAGS, start=1):
            cnt = sum(1 for r in all_records if r["categoryId"] == cid)
            categories_out.append({
                "id": cid,
                "bookId": BOOK_ID,
                "slug": cid,
                "name": name,
                "romanName": rname,
                "description": desc,
                "displayOrder": idx,
                "bhajanCount": cnt,
                "updatedAt": UPDATED_AT,
            })
        for cid, name, rname, idx, desc in EXTRA_CATEGORIES:
            cnt = sum(1 for r in all_records if r["categoryId"] == cid)
            categories_out.append({
                "id": cid,
                "bookId": BOOK_ID,
                "slug": cid,
                "name": name,
                "romanName": rname,
                "description": desc,
                "displayOrder": idx,
                "bhajanCount": cnt,
                "updatedAt": UPDATED_AT,
            })

        os.makedirs("content/bhajans-sindhi", exist_ok=True)
        with open("content/sindhi_categories.json", "w", encoding="utf-8") as f:
            json.dump(categories_out, f, ensure_ascii=False, indent=2)
        with open("content/amrapur_vani_sindhi.json", "w", encoding="utf-8") as f:
            json.dump(all_records, f, ensure_ascii=False, indent=2)
        for rec in all_records:
            with open(os.path.join("content/bhajans-sindhi", f"{rec['slug']}.json"), "w", encoding="utf-8") as f:
                json.dump(rec, f, ensure_ascii=False, indent=2)
        print("Wrote content/sindhi_categories.json, content/amrapur_vani_sindhi.json, and individual JSON files.")


if __name__ == "__main__":
    main()
