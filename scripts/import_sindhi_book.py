"""
Shri Amarapur Vaani (Sindhi Edition) - Dual-Source Exact Parser, Verifier & JSON Exporter
Combines:
  1. Hinglish PDF (docs/Amrapur_Vani_Sindhi_Roman_Hinglish.pdf) as the 670-bhajan structural & Book Page blueprint
  2. 300-DPI Devanagari Sindhi OCR (from docs/Amrapur Vani Sindhi.pdf) aligned via pinned headers + monotonic phonetic DP
  3. DevanagariHinglishTransliterator ONLY when a Hinglish PDF line has OCR symbol/digit garbage (never overwriting clean Hinglish words)

Exports:
  - content/amrapur_vani_sindhi.json
  - content/sindhi_categories.json
  - content/bhajans-sindhi/*.json
"""

import glob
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
UPDATED_AT = "2026-12-22"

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

# Known OCR border/ornament artifacts that appear at bottom of scanned pages after || N ||
STRAY_BORDER_TOKENS = {
    "डक", "जन", "जननी", "डा", "लि", "डी", "लिन", "क्रम", "डर", "जद", "जिन", "ड़",
    "हनन", "करन", "मनन", "डाई", "डन", "जल", "जि", "टनीद", "लनननननीद", "जला",
    "जन मन", "जन निनिदि", "न अीद", "डी ि", "जि नदी", "रागु", "भजनु",
}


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
    if re.search(r"^(?:ॐ|ऊँ|ऊ|श्री|हीं|[।\|॥\s])*(?:सत्?‌?नाम|सतनाम|सतनास)\s*साक्षी[।\|॥\.\s]*$", s_norm) or s_norm in {
        "ॐसत्नामसाक्षी", "ऊँसत्नामसाक्षी", "श्रीसत्नामसाक्षी", "हींसतनामसाक्षी", "श्रीसतनामसाक्षी", "सतनामसाक्षी"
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
    s = re.sub(r"^[\|\'\s]+", "", s)
    s = re.sub(r"[\s\|]+$", "", s)
    s = re.sub(r"\s+[,।]?\s*(?:प|त|ट)\s*$", "", s)
    s = re.sub(r"[।\|]{2,}", "॥", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def strip_dev_markers(line: str) -> str:
    s = clean_dev_text(line)
    s = re.sub(r"[।\|॥\.\s]*(?:टेक|देक|ढेक|टेकु)\s*[।\|॥\s]*$", "", s)
    s = re.sub(r"(?:[।\|॥]+|\s)\s*\d{1,3}\s*[।\|॥\s]*$", "", s.translate(DEV_DIGITS))
    s = re.sub(r"^35\s+", "ॐ ", s)
    s = re.sub(r"[।\|॥:\s]+$", "", s).strip()
    return s


def strip_rom_markers(line: str) -> str:
    s = re.sub(r"\s+", " ", line).strip()
    s = re.sub(r"\s*\|\|?\s*Tek\s*\|\|?\s*$", "", s, flags=re.I)
    s = re.sub(r"\s*\|\|?\s*\d{1,3}\s*[\|\s]*$", "", s)
    s = re.sub(r"\s*\|\s*$", "", s).strip()
    return s


def clean_hinglish_display(t: str) -> str:
    t = re.sub(r"\s+", " ", t).strip()
    t = re.sub(r"\bTeoon\b", "Teun", t)
    t = re.sub(r"\bGyan\b", "Gyaan", t)
    t = re.sub(r"\bgyan\b", "gyaan", t)
    t = re.sub(r"\bShafilat\b", "Ghaflat", t)
    t = re.sub(r"\bshafilat\b", "ghaflat", t)
    return t


def word_skeletons(text: str):
    cleaned = re.sub(r"[^a-z\s]", " ", text.lower())
    out = []
    for w in cleaned.split():
        if len(w) < 2:
            continue
        sk = re.sub(r"[aeiouh]+", "", w)
        sk = sk.replace("v", "b").replace("w", "b").replace("ph", "f").replace("q", "k")
        out.append((w, sk or w[:2]))
    return out


def dev_rom_sim(dev_text: str, rom_text: str, trans: DevanagariHinglishTransliterator) -> float:
    dt = trans.transliterate_line(strip_dev_markers(dev_text))
    dw = word_skeletons(dt)
    rw = word_skeletons(strip_rom_markers(rom_text))
    if not dw or not rw:
        return 0.0
    hits = 0
    for w1, s1 in dw[:7]:
        for w2, s2 in rw[:7]:
            if (
                w1 == w2
                or w1[:3] == w2[:3]
                or (
                    len(s1) >= 2
                    and len(s2) >= 2
                    and (s1[:3] == s2[:3] or (len(s1) >= 3 and s1 in s2) or (len(s2) >= 3 and s2 in s1))
                )
            ):
                hits += 1
                break
    return hits / max(1, min(len(dw[:7]), len(rw[:7])))


def is_dev_hdr_line(line: str) -> bool:
    s = clean_dev_text(line).translate(DEV_DIGITS)
    if re.search(r"(?:रागु|रारु|रायु|राग|रा\S{1,4})\s+\S+\s+(?:भजनु|भजन|भज[नुा]*)", s):
        return True
    if re.search(r"भज[नुा]*\s*[।\|॥\.]*\s*\d*\s*[।\|॥\.]+\s*\d+", s):
        return True
    return False


def is_stray_border_fragment(line: str) -> bool:
    s = strip_dev_markers(line)
    words = s.split()
    if not s:
        return True
    if s in STRAY_BORDER_TOKENS:
        return True
    if len(words) <= 2 and len(s) <= 12 and not re.search(r"[।\|॥]\s*\d+", line.translate(DEV_DIGITS)):
        # Page-bottom single-word/two-word border noise (never real verse ending)
        return True
    return False


# ---------------- Step 1: Parse ALL 670 Hinglish PDF Bhajans ----------------
def extract_roman_pages():
    doc = fitz.open(ROMAN_PDF)
    by_bp = {}
    cur = None
    buf = []
    for l in "\n".join(p.get_text("text") for p in doc).splitlines():
        m = re.match(r"^---\s*Book Page\s*(\d+)\s*---\s*$", l.strip())
        if m:
            if cur is not None:
                by_bp[cur] = buf
            cur = int(m.group(1))
            buf = []
        elif cur is not None:
            buf.append(l)
    if cur is not None:
        by_bp[cur] = buf
    return by_bp


def parse_rom_hdr(s: str, exp: int):
    if "I Se aay" in s and exp == 283:
        return 283
    if "a7 Yaja" in s and exp == 387:
        return 387
    if "HSM Ay Jhaj" in s and exp == 393:
        return 393
    if "Tek" in s or len(s) > 78:
        return None
    if "|" not in s and not re.search(r"(?:Raag|Rag|Raj|Raagu)\b", s, re.I):
        return None

    m = re.search(r"\|\|?\s*([^\|]{1,14}?)\s*\|\|?\s*([^\|]{1,14})\s*[\|/>\s]*$", s)
    if not m:
        m = re.search(
            r"(?:Raag|Rag|Raj|Raagu|Bhajan|Bhaj|Bhar|Yaja|Naja|Talakh|Atte|Jhaj|Jay)\b[^\|]*\|\|?\s*([^\|]{1,8})\s*\|\|?\s*(\d{1,5})\s*$",
            s,
            re.I,
        )
    if not m:
        return None
    prefix = s[: m.start()].strip()
    if not re.search(r"(?:Raag|Rag|Raj|Raagu|Bhajan|Bhaj|Bhar|Yaja|Naja|Talakh|Atte|Jhaj|Jay|a7|HSM|HS\b)", prefix, re.I):
        return None
    if len(prefix.split()) > 6:
        return None
    raw_b = re.sub(r"[^0-9]", "", m.group(2).replace(">", "5").replace("H", "8"))
    if not raw_b:
        return None
    b = int(raw_b)
    if b == 4601:
        b = 460
    elif len(str(b)) >= 3 and str(b)[0] == str(b)[1]:
        alt = int(str(b)[1:])
        if abs(alt - exp) <= 3:
            b = alt
    if abs(b - exp) <= 4:
        return b
    if str(b).startswith(str(exp)[:2]) and len(str(exp)) == 3 and abs(b * 10 - exp) <= 9:
        return exp
    if str(exp) in raw_b and len(raw_b) >= 2:
        return exp
    return None


def split_rom_stanzas(lines):
    tek = []
    verses = []
    buf = []
    found_tek = False
    for raw in lines:
        s = raw.strip()
        if not s:
            continue
        if re.search(r"\|\|?\s*Tek\s*\|\|?\s*$", s, re.I):
            body = strip_rom_markers(s)
            if body:
                buf.append(body)
            if buf:
                tek = buf
            buf = []
            found_tek = True
            continue
        if re.search(r"\|\|?\s*\d{1,2}\s*\|\|?\s*$", s):
            body = strip_rom_markers(s)
            if body:
                buf.append(body)
            if buf:
                if not found_tek:
                    tek = buf
                    found_tek = True
                else:
                    verses.append(buf)
            buf = []
        else:
            c = strip_rom_markers(s)
            if c:
                buf.append(c)
    if buf:
        if not found_tek and not tek:
            tek = buf
        else:
            verses.append(buf)
    if not tek and verses:
        tek = verses.pop(0)
    return tek, verses


def build_golden_roman_blueprints(rom_by_bp):
    rom_stream = []
    for bp in range(1, 372):
        for raw in rom_by_bp.get(bp, []):
            s = raw.strip()
            if not s or s.startswith("|| Shri Satnam") or s == "| Shri Amrapur Vani":
                continue
            rom_stream.append((bp, s))

    rom_anchors = []
    exp = 1
    for idx, (bp, s) in enumerate(rom_stream):
        b = parse_rom_hdr(s, exp)
        if b is not None and exp <= b <= min(670, exp + 4):
            rom_anchors.append((b, bp, idx, s))
            exp = b + 1

    assert len(rom_anchors) == 670 and [x[0] for x in rom_anchors] == list(range(1, 671)), (
        f"Expected 670 Roman anchors, got {len(rom_anchors)}"
    )

    rom_bhajans = {}
    for ai, (bnum, bp, idx, hdr_line) in enumerate(rom_anchors):
        end_idx = rom_anchors[ai + 1][2] if ai + 1 < len(rom_anchors) else len(rom_stream)
        body_lines = [rom_stream[k][1] for k in range(idx + 1, end_idx)]
        r_tek, r_verses = split_rom_stanzas(body_lines)
        rom_bhajans[bnum] = {
            "page": bp,
            "end_page": rom_anchors[ai + 1][1] if ai + 1 < len(rom_anchors) else 371,
            "hdr": hdr_line,
            "tek": r_tek,
            "verses": r_verses,
            "stanzas": ([r_tek] if r_tek else []) + r_verses,
        }
    return rom_bhajans


# ---------------- Step 2 & 3: Devanagari Clean Extraction & DP Alignment ----------------
def extract_dev_pages():
    with open(OCR_CKPT, "r", encoding="utf-8") as f:
        ocr = json.load(f)
    by_bp = {}
    for item in ocr:
        if item["sheet"] >= 13:
            bp = (item["sheet"] - 13) * 2 + (1 if item["side"] == "L" else 2)
            by_bp[bp] = item["text"]
    return by_bp


def build_clean_dev_stream(ocr_by_bp):
    dev_stream = []
    for bp in range(1, 372):
        raw_lines = [l for l in ocr_by_bp.get(bp, "").splitlines() if not is_dev_noise(l)]
        cleaned_page = []
        for raw in raw_lines:
            c = clean_dev_text(raw)
            if c:
                cleaned_page.append(c)
        # Strip bottom-of-page OCR border fragment if sitting after a verse-end marker || N ||
        while len(cleaned_page) >= 2:
            last = cleaned_page[-1]
            prev = cleaned_page[-2]
            prev_is_end = bool(re.search(r"(?:[।\|॥]+|\s)\s*\d{1,2}\s*[।\|॥\s]*$", prev.translate(DEV_DIGITS)))
            if (prev_is_end or is_dev_hdr_line(prev)) and is_stray_border_fragment(last):
                cleaned_page.pop()
            elif strip_dev_markers(last) in STRAY_BORDER_TOKENS and len(strip_dev_markers(last).split()) <= 2:
                cleaned_page.pop()
            else:
                break
        for c in cleaned_page:
            dev_stream.append((bp, c))
    return dev_stream


def partition_dev_lines_to_stanzas(dev_lines, rom_stanzas, trans: DevanagariHinglishTransliterator):
    M = len(rom_stanzas)
    if M == 0:
        return []

    cleaned = []
    for l in dev_lines:
        if is_dev_hdr_line(l):
            continue
        if strip_dev_markers(l) in STRAY_BORDER_TOKENS and not re.search(r"[।\|॥]\s*\d+", l.translate(DEV_DIGITS)):
            continue
        cleaned.append(l)

    while cleaned and is_stray_border_fragment(cleaned[-1]):
        if dev_rom_sim(cleaned[-1], rom_stanzas[-1][-1], trans) >= 0.50:
            break
        cleaned.pop()
    while cleaned and is_stray_border_fragment(cleaned[0]):
        if dev_rom_sim(cleaned[0], rom_stanzas[0][0], trans) >= 0.50:
            break
        cleaned.pop(0)

    L = len(cleaned)
    if L == 0:
        return [[] for _ in range(M)]
    if L < M:
        return [[strip_dev_markers(cleaned[i])] if i < L else [] for i in range(M)]

    is_tek_end = [bool(re.search(r"(?:टेक|देक|ढेक|टेकु)\s*[।\|॥\s]*$", x)) for x in cleaned]
    is_num_end = [bool(re.search(r"(?:[।\|॥]+|\s)\s*\d{1,2}\s*[।\|॥\s]*$", x.translate(DEV_DIGITS))) for x in cleaned]

    sim_first = [[dev_rom_sim(cleaned[p], rom_stanzas[s][0], trans) for s in range(M)] for p in range(L)]
    sim_last = [[dev_rom_sim(cleaned[p], rom_stanzas[s][-1], trans) for s in range(M)] for p in range(L)]

    NEG = -1e9
    dp = [[NEG] * (L + 1) for _ in range(M)]
    back = [[-1] * (L + 1) for _ in range(M)]

    for end in range(1, L - (M - 1) + 1):
        sc = sim_first[0][0] + sim_last[end - 1][0]
        if is_tek_end[end - 1]:
            sc += 1.4
        len_pen = -0.15 * abs(end - len(rom_stanzas[0]))
        dp[0][end] = sc + len_pen
        back[0][end] = 0

    for s in range(1, M):
        min_end = s + 1
        max_end = L - (M - 1 - s)
        for end in range(min_end, max_end + 1):
            for start in range(s, end):
                if dp[s - 1][start] <= NEG / 2:
                    continue
                sc = sim_first[start][s] + sim_last[end - 1][s]
                if is_num_end[end - 1]:
                    sc += 1.2
                len_pen = -0.15 * abs((end - start) - len(rom_stanzas[s]))
                cand = dp[s - 1][start] + sc + len_pen
                if cand > dp[s][end]:
                    dp[s][end] = cand
                    back[s][end] = start

    groups = []
    cur_end = L
    for s in range(M - 1, -1, -1):
        st = back[s][cur_end]
        groups.append([strip_dev_markers(x) for x in cleaned[st:cur_end] if strip_dev_markers(x)])
        cur_end = st
    groups.reverse()
    return groups


def wrap_line_match_lines(dev_lines, rom_lines, trans):
    """If OCR wrapped 1 sentence onto 2 lines (or joined 2 lines) inside a matched stanza, keep Hinglish clean & align only clear OCR garbage."""
    out_rom = []
    alt_lines = []
    for idx, rl in enumerate(rom_lines):
        cleaned_r = clean_hinglish_display(rl)
        has_ocr_garbage = bool(re.search(r"[\[\]<>&@]|(?:^|\s)\d+(?:\s|$)|(?<![\s\|])\d(?![\s\|])", rl))
        if has_ocr_garbage and idx < len(dev_lines):
            # Repair obvious garbled Hinglish OCR line via Devanagari transliterator, preserving raw PDF string as altSpelling
            repaired = clean_hinglish_display(trans.transliterate_line(dev_lines[idx]))
            out_rom.append(repaired)
            clean_alt = strip_rom_markers(cleaned_r)
            if clean_alt and len(clean_alt) >= 4 and clean_alt.lower() != repaired.lower():
                alt_lines.append(clean_alt)
        else:
            out_rom.append(cleaned_r)
    return out_rom, alt_lines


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
    records = []

    # 1. Salok Mala 108 (pages 372..392)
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
            if not s or "Slok Mala" in s or "Satnam Sakshi" in s:
                continue
            salok_rom_stream.append((bp, s))

    dev_saloks = []
    buf = []
    s_bp = 372
    for bp, raw in salok_dev_stream:
        s = clean_dev_text(raw)
        if not s:
            continue
        if not buf:
            s_bp = bp
        m = re.search(r"[।\|॥]+\s*(\d{1,3}|\||।)\s*[।\|॥\s]*$", s.translate(DEV_DIGITS))
        if not m:
            m = re.search(r"\s+(\d{1,3})\s*[।\|॥]+\s*$", s.translate(DEV_DIGITS))
        if m and m.group(1) in ("|", "।") and "॥" not in s[m.start() :] and "||" not in s[m.start() :]:
            m = None
        if m:
            body = strip_dev_markers(s[: m.start()])
            if body:
                buf.append(body)
            if buf:
                dev_saloks.append((s_bp, buf))
            buf = []
        else:
            c = strip_dev_markers(s)
            if c:
                buf.append(c)
    if buf:
        dev_saloks.append((s_bp, buf))

    rom_saloks = []
    rbuf = []
    for bp, raw in salok_rom_stream:
        m = re.search(r"\s*\|\|?\s*(\d{1,3})\s*\|\|?\s*$", raw)
        if m:
            body = strip_rom_markers(raw[: m.start()])
            if body:
                rbuf.append(body)
            if rbuf:
                rom_saloks.append(rbuf)
            rbuf = []
        else:
            c = strip_rom_markers(raw)
            if c:
                rbuf.append(c)
    if rbuf:
        rom_saloks.append(rbuf)

    # Align Salok chunks safely to equal count
    total_saloks = min(len(dev_saloks), len(rom_saloks)) if rom_saloks else len(dev_saloks)
    chunk_size = max(1, (total_saloks + 3) // 4)
    for g_idx in range(4):
        lo_i = g_idx * chunk_size
        hi_i = total_saloks if g_idx == 3 else min(total_saloks, (g_idx + 1) * chunk_size)
        if lo_i >= total_saloks:
            continue
        chunk_dev = dev_saloks[lo_i:hi_i]
        chunk_rom = rom_saloks[lo_i:hi_i] if hi_i <= len(rom_saloks) else []
        start_bp = chunk_dev[0][0]
        dev_stanzas = [x[1] for x in chunk_dev]
        clean_rom = []
        for idx_s, d_st in enumerate(dev_stanzas):
            r_st = chunk_rom[idx_s] if idx_s < len(chunk_rom) else []
            if r_st:
                fixed_r, _ = wrap_line_match_lines(d_st, r_st, trans)
                clean_rom.append(fixed_r)
            else:
                clean_rom.append([clean_hinglish_display(trans.transliterate_line(l)) for l in d_st])
        s_from = lo_i + 1
        s_to = hi_i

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
            rom_verses=clean_rom,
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
            strip_dev_markers(l)
            for bp in range(bp_start, bp_end + 1)
            for l in ocr_by_bp.get(bp, "").splitlines()
            if not is_dev_noise(l)
            and strip_dev_markers(l)
            and strip_dev_markers(l) not in {"श्री अमरापुर धुनि", "आरती", "छ्न्द", "छन्द"}
        ]
        r_lines = [
            clean_hinglish_display(strip_rom_markers(l))
            for bp in range(bp_start, bp_end + 1)
            for l in roman_by_bp.get(bp, [])
            if l.strip()
            and not l.strip().startswith("|| Shri Satnam")
            and strip_rom_markers(l).lower() not in {"shri amrapur dhun", "aarti", "chhand"}
        ]
        # Partition cleanly into stanzas of 4 aligned to Roman count
        if r_lines:
            rom_chunks = [r_lines[i : i + 4] for i in range(0, len(r_lines), 4)]
            dev_chunks = partition_dev_lines_to_stanzas(d_lines, rom_chunks, trans)
        else:
            dev_chunks = [d_lines[i : i + 4] for i in range(0, len(d_lines), 4)] or [[d_title]]
            rom_chunks = [[clean_hinglish_display(trans.transliterate_line(l)) for l in st] for st in dev_chunks]

        fixed_rom = []
        for idx_c, d_st in enumerate(dev_chunks):
            r_st = rom_chunks[idx_c] if idx_c < len(rom_chunks) else []
            if r_st:
                fr, _ = wrap_line_match_lines(d_st, r_st, trans)
                fixed_rom.append(fr)
            else:
                fixed_rom.append([clean_hinglish_display(trans.transliterate_line(l)) for l in d_st])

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
    ocr_by_bp = extract_dev_pages()
    roman_by_bp = extract_roman_pages()
    trans = DevanagariHinglishTransliterator()

    rom_bhajans = build_golden_roman_blueprints(roman_by_bp)
    dev_stream = build_clean_dev_stream(ocr_by_bp)

    # Pre-pin unambiguous Devanagari headers matching expected page & first line
    pinned_starts = {}
    hdr_rows = []
    for k, (bp, dl) in enumerate(dev_stream):
        if not is_dev_hdr_line(dl):
            continue
        nums = [int(x) for x in re.findall(r"\d+", dl.translate(DEV_DIGITS).replace("]", "1"))]
        nxt_k = k + 1
        while nxt_k < len(dev_stream) and (
            is_dev_hdr_line(dev_stream[nxt_k][1]) or is_stray_border_fragment(dev_stream[nxt_k][1])
        ):
            nxt_k += 1
        if nxt_k < len(dev_stream):
            hdr_rows.append((k, bp, dl, nums, nxt_k))

    for bnum in range(1, 671):
        rb = rom_bhajans[bnum]
        tbp = rb["page"]
        rom_first = rb["tek"][0]
        _, _, _, disp_num = raag_for_bhajan_num(bnum)
        best_pin = None
        best_sc = 0.0
        for k, bp, dl, nums, nxt_k in hdr_rows:
            if abs(bp - tbp) > 1:
                continue
            num_match = (bnum in nums) or (
                len(nums) >= 2 and disp_num == nums[0] and str(bnum).endswith(str(nums[-1]))
            )
            sim = dev_rom_sim(dev_stream[nxt_k][1], rom_first, trans)
            if num_match and sim >= 0.25:
                sc = sim + (0.2 if bp == tbp else 0.0) + (0.5 if bnum in nums else 0.2)
                if sc > best_sc:
                    best_sc = sc
                    best_pin = nxt_k
        if best_pin is not None:
            prev_pinned = max((pinned_starts[p] for p in pinned_starts if p < bnum), default=-1)
            if best_pin > prev_pinned:
                pinned_starts[bnum] = best_pin

    # Anchor ALL 670 bhajans strictly monotonically between adjacent pinned headers
    dev_starts = {}
    for bnum in range(1, 671):
        if bnum in pinned_starts:
            dev_starts[bnum] = pinned_starts[bnum]
            continue

        rb = rom_bhajans[bnum]
        target_bp = rb["page"]
        rom_first = rb["tek"][0]
        lower_k = (dev_starts[bnum - 1] + 1) if bnum > 1 else 0
        next_pinned_b = next((p for p in range(bnum + 1, 671) if p in pinned_starts), None)
        upper_k = pinned_starts[next_pinned_b] if next_pinned_b is not None else len(dev_stream)

        best_k = None
        best_sc = -1.0
        for k in range(lower_k, upper_k):
            bp, dl = dev_stream[k]
            if bp > target_bp + 1:
                break
            if bp < target_bp - 1:
                continue
            if is_dev_hdr_line(dl) or is_stray_border_fragment(dl):
                continue
            sim = dev_rom_sim(dl, rom_first, trans)
            if bp == target_bp:
                sim += 0.12
            if k > 0 and is_dev_hdr_line(dev_stream[k - 1][1]):
                sim += 0.15
            if sim > best_sc:
                best_sc = sim
                best_k = k

        if best_k is None:
            for k in range(lower_k, upper_k):
                bp, dl = dev_stream[k]
                if is_dev_hdr_line(dl) or is_stray_border_fragment(dl):
                    continue
                sim = dev_rom_sim(dl, rom_first, trans)
                if sim > best_sc:
                    best_sc = sim
                    best_k = k
            if best_k is None:
                best_k = min(lower_k, max(0, upper_k - 1))

        dev_starts[bnum] = best_k

    # Build exact records 1..670 + Salok/Extras
    used_slugs = set()
    all_records = []
    ocr_repairs = 0

    for num in range(1, 671):
        rb = rom_bhajans[num]
        cat_id, cat_name, cat_roman, disp_order = raag_for_bhajan_num(num)
        page_num = rb["page"]

        s_idx = dev_starts[num]
        e_idx = dev_starts[num + 1] if num < 670 else len(dev_stream)
        raw_slice = [dev_stream[k][1] for k in range(s_idx, e_idx)]

        dev_stanzas = partition_dev_lines_to_stanzas(raw_slice, rb["stanzas"], trans)
        rom_stanzas = rb["stanzas"]

        out_rom_stanzas = []
        alt_spellings = []
        for idx_s, r_st in enumerate(rom_stanzas):
            d_st = dev_stanzas[idx_s] if idx_s < len(dev_stanzas) else []
            cleaned_r, alts = wrap_line_match_lines(d_st, r_st, trans)
            out_rom_stanzas.append(cleaned_r)
            if alts:
                alt_spellings.extend(alts)
                ocr_repairs += len(alts)

        dev_tek = dev_stanzas[0] if dev_stanzas else []
        dev_verses = dev_stanzas[1:] if len(dev_stanzas) > 1 else []
        out_rom_tek = out_rom_stanzas[0] if out_rom_stanzas else []
        out_rom_verses = out_rom_stanzas[1:] if len(out_rom_stanzas) > 1 else []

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

    print(
        f"Exact Sindhi edition built: {len(all_records)} (Raag Bhajans: {len(all_records) - len(extra_records)}, Salok/Aarti: {len(extra_records)})"
    )
    print(f"Pinned Dev headers: {len(pinned_starts)}/670 | Garbled Hinglish OCR lines repaired cleanly: {ocr_repairs}")

    if write_mode:
        categories_out = []
        for idx, (cid, name, rname, _, _, desc) in enumerate(SINDHI_RAAGS, start=1):
            cnt = sum(1 for r in all_records if r["categoryId"] == cid)
            categories_out.append(
                {
                    "id": cid,
                    "bookId": BOOK_ID,
                    "slug": cid,
                    "name": name,
                    "romanName": rname,
                    "description": desc,
                    "displayOrder": idx,
                    "bhajanCount": cnt,
                    "updatedAt": UPDATED_AT,
                }
            )
        for cid, name, rname, idx, desc in EXTRA_CATEGORIES:
            cnt = sum(1 for r in all_records if r["categoryId"] == cid)
            categories_out.append(
                {
                    "id": cid,
                    "bookId": BOOK_ID,
                    "slug": cid,
                    "name": name,
                    "romanName": rname,
                    "description": desc,
                    "displayOrder": idx,
                    "bhajanCount": cnt,
                    "updatedAt": UPDATED_AT,
                }
            )

        out_dir = os.path.join("content", "bhajans-sindhi")
        os.makedirs(out_dir, exist_ok=True)
        # Clean out stale files from earlier runs
        expected_files = {f"{rec['slug']}.json" for rec in all_records}
        for existing_fp in glob.glob(os.path.join(out_dir, "*.json")):
            if os.path.basename(existing_fp) not in expected_files:
                os.remove(existing_fp)

        with open("content/sindhi_categories.json", "w", encoding="utf-8") as f:
            json.dump(categories_out, f, ensure_ascii=False, indent=2)
        with open("content/amrapur_vani_sindhi.json", "w", encoding="utf-8") as f:
            json.dump(all_records, f, ensure_ascii=False, indent=2)
        for rec in all_records:
            with open(os.path.join(out_dir, f"{rec['slug']}.json"), "w", encoding="utf-8") as f:
                json.dump(rec, f, ensure_ascii=False, indent=2)
        print(f"Synced {len(all_records)} clean JSONs into content/bhajans-sindhi/ and content/amrapur_vani_sindhi.json.")


if __name__ == "__main__":
    main()
