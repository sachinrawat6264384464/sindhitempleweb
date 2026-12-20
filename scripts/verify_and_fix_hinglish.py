"""
Comprehensive Hinglish Cross-Verification & Master Rebuild Script
for Shri Amarapur Vaani (919 Bhajans across 25 Raags).

Fixes:
1. Invisible Unicode characters (ZWNJ, ZWJ, BOM, Udatta, Anudatta) & double halants/nasals.
2. Verified Hindi OCR corruptions (avagraha ऽ, Om ॐ, ङ->ड, क्त->कक््त्, डे->३, र->२, 3E->३, etc.).
3. Decorative PDF border-box OCR garbage verses & stray bracketed page numbers.
4. Tek marker vs actual word 'टेक' (e.g. 'तुम टेक टेक टेक मथा', 'नित टेक मथा', 'हूं टेक').
5. Transliterator bugs:
   - 'श्री' prefix slicing (4 chars, not 3 -> Shriraam, Shripati, Shribhagvaan, Shrimahaaraaj)
   - 'ज्ञ' -> 'gy' consistently (Gyaan, Jigyaasu, Aatmagyaan, Vigyaan, Agyaan, Aagyaa, Yagya)
   - Final conjunct schwa preservation (Satya, Punya, Mitra, Mantra, Shaastra, Tattva, Krishna, Indriya, etc.)
   - Suffix & compound internal schwa deletion (-pati, -mati, -anhaar(a/e/i/o), heavy-stem compounds)
   - TTS-friendly Hinglish spellings (Mein, Hoon, Deen, Jiya, internal ee/oo for long ी/ू while preserving terminal i/u)
"""

import json
import os
import re
import sys
import io
import unicodedata
from pathlib import Path
from typing import Dict, List, Optional

if hasattr(sys.stdout, "buffer"):
    sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8")

CANONICAL_RAAGS = [
    {"num": 1, "id": "raag-bhairav", "slug": "raag-bhairav", "name": "राग भैरव", "romanName": "Raag Bhairav", "expected": 12, "description": "Early morning devotional compositions invoking divine protection, humility, and prayer."},
    {"num": 2, "id": "raag-raamkali", "slug": "raag-raamkali", "name": "राग रामकली", "romanName": "Raag Raamkali", "expected": 20, "description": "Morning meditative compositions centered on Guru kripa, wisdom, and inner awakening."},
    {"num": 3, "id": "raag-prabhaati", "slug": "raag-prabhaati", "name": "राग प्रभाती", "romanName": "Raag Prabhaati", "expected": 30, "description": "Dawn awakening hymns encouraging spiritual seekers to rise for early morning simran."},
    {"num": 4, "id": "raag-aasaa", "slug": "raag-aasaa", "name": "राग आसा", "romanName": "Raag Aasaa", "expected": 96, "description": "Verses of spiritual hope, longing for the divine presence, and steadfast devotion."},
    {"num": 5, "id": "raag-vihaag", "slug": "raag-vihaag", "name": "राग विहाग", "romanName": "Raag Vihaag", "expected": 22, "description": "Late evening and night contemplative hymns of peace, introspection, and quiet surrender."},
    {"num": 6, "id": "raag-dhanaashri", "slug": "raag-dhanaashri", "name": "राग धनाश्री", "romanName": "Raag Dhanaashri", "expected": 12, "description": "Joyful expressions of gratitude, celebration of grace, and peaceful spiritual contentment."},
    {"num": 7, "id": "raag-tori", "slug": "raag-tori", "name": "राग तोड़ी", "romanName": "Raag Tori", "expected": 23, "description": "Earnest supplications expressing deep emotional longing and heartfelt humility."},
    {"num": 8, "id": "raag-bhairvi", "slug": "raag-bhairvi", "name": "राग भैरवी", "romanName": "Raag Bhairvi", "expected": 98, "description": "Classical devotional adoration, universal prayer, and evening congregational bhajans."},
    {"num": 9, "id": "raag-zilaa", "slug": "raag-zilaa", "name": "राग ज़िला", "romanName": "Raag Zilaa", "expected": 30, "description": "Lively folk-flavored devotional songs celebrating the divine name with rhythm and joy."},
    {"num": 10, "id": "raag-basant", "slug": "raag-basant", "name": "राग बसंत", "romanName": "Raag Basant", "expected": 20, "description": "Spring hymns celebrating spiritual blossoming, love for the True Master, and inner joy."},
    {"num": 11, "id": "raag-tilang", "slug": "raag-tilang", "name": "राग तिलंग", "romanName": "Raag Tilang", "expected": 98, "description": "Soul-stirring poetry of separation (viraha), love, and deep attachment to the Lord."},
    {"num": 12, "id": "raag-huseni", "slug": "raag-huseni", "name": "राग हुसैनी", "romanName": "Raag Huseni", "expected": 18, "description": "Sufi-influenced devotional verses on detachment (vairagya), transience of life, and truth."},
    {"num": 13, "id": "raag-kohiyaari", "slug": "raag-kohiyaari", "name": "राग कोहियारी", "romanName": "Raag Kohiyaari", "expected": 51, "description": "Traditional mountain and desert melodies of mystical surrender and spiritual searching."},
    {"num": 14, "id": "raag-sorath", "slug": "raag-sorath", "name": "राग सोरठ", "romanName": "Raag Sorath", "expected": 18, "description": "Heartfelt nighttime praise, humility, and seeking the refuge of the supreme protector."},
    {"num": 15, "id": "raag-khambhaat", "slug": "raag-khambhaat", "name": "राग खंभात", "romanName": "Raag Khambhaat", "expected": 22, "description": "Spiritual counsel urging the human soul to awaken from slumber and remember God."},
    {"num": 16, "id": "raag-maaru", "slug": "raag-maaru", "name": "राग मारू", "romanName": "Raag Maaru", "expected": 7, "description": "Heroic devotional verses inspiring courage on the spiritual path and truthful living."},
    {"num": 17, "id": "raag-saarang", "slug": "raag-saarang", "name": "राग सारंग", "romanName": "Raag Saarang", "expected": 13, "description": "Midday hymns offering cooling spiritual relief through the nectar of the holy Name."},
    {"num": 18, "id": "raag-purab", "slug": "raag-purab", "name": "राग पूरब", "romanName": "Raag Purab", "expected": 7, "description": "Classic eastern devotional hymns honoring the glory and sanctity of the holy preceptor."},
    {"num": 19, "id": "raag-kaamol", "slug": "raag-kaamol", "name": "राग कामोल", "romanName": "Raag Kaamol", "expected": 9, "description": "Intense devotion, loving surrender, and prayer for divine vision."},
    {"num": 20, "id": "raag-kalyaan", "slug": "raag-kalyaan", "name": "राग कल्याण", "romanName": "Raag Kalyaan", "expected": 23, "description": "Auspicious evening hymns invoking peace, blessings, and spiritual well-being."},
    {"num": 21, "id": "raag-kanso", "slug": "raag-kanso", "name": "राग कंसो", "romanName": "Raag Kanso", "expected": 18, "description": "Devotional adulations capturing divine sweetness, divine play (leela), and love."},
    {"num": 22, "id": "raag-pahaari", "slug": "raag-pahaari", "name": "राग पहाड़ी", "romanName": "Raag Pahaari", "expected": 74, "description": "Folk hymns inspired by natural beauty, simple devotion, and heartfelt sing-alongs."},
    {"num": 23, "id": "raag-pilaa", "slug": "raag-pilaa", "name": "राग पीला", "romanName": "Raag Pilaa", "expected": 90, "description": "Tender and poignant prayers celebrating unconditional divine mercy and sweet refuge."},
    {"num": 24, "id": "raag-maanjh", "slug": "raag-maanjh", "name": "राग मांझ", "romanName": "Raag Maanjh", "expected": 17, "description": "Authentic Sindhi Maanjh verses of profound love and yearning for the divine presence."},
    {"num": 25, "id": "raag-jog", "slug": "raag-jog", "name": "राग जोग", "romanName": "Raag Jog", "expected": 91, "description": "High yogic realization, oneness with the Supreme Soul, and liberation from illusion."},
]


def detect_raag_id(heading: str) -> str:
    h = heading.lower()
    if "भैरवी" in h or "भेरवी" in h:
        return "raag-bhairvi"
    if "भैरव" in h:
        return "raag-bhairav"
    if "रामकली" in h:
        return "raag-raamkali"
    if "प्रभाती" in h:
        return "raag-prabhaati"
    if "आसा" in h:
        return "raag-aasaa"
    if "विहाग" in h:
        return "raag-vihaag"
    if "धनाश्री" in h:
        return "raag-dhanaashri"
    if "तोड़ी" in h or "टोड़ी" in h:
        return "raag-tori"
    if "ज़िला" in h or "जिला" in h:
        return "raag-zilaa"
    if "बसंत" in h or "बसन्त" in h:
        return "raag-basant"
    if "तिलंग" in h:
        return "raag-tilang"
    if "हुसैनी" in h or "हुसेनी" in h:
        return "raag-huseni"
    if any(k in h for k in ["कोहियारी", "कोदह्यारी", "कोद्यारी", "कोह्लारी", "कोझारी", "कोह्यारी", "कोहाारी", "कोह"]):
        return "raag-kohiyaari"
    if "सोरठ" in h:
        return "raag-sorath"
    if "खंभात" in h or "खम्भाट" in h:
        return "raag-khambhaat"
    if "मारू" in h:
        return "raag-maaru"
    if "सारंग" in h:
        return "raag-saarang"
    if "पूरब" in h:
        return "raag-purab"
    if "कामोद" in h or "कामोल" in h:
        return "raag-kaamol"
    if "कल्याण" in h:
        return "raag-kalyaan"
    if "कानसो" in h or "कंसो" in h:
        return "raag-kanso"
    if "पहाड़ी" in h:
        return "raag-pahaari"
    if "पीलू" in h or "पीला" in h:
        return "raag-pilaa"
    if "मांझ" in h or "माझ" in h or "मॉझ" in h or "माँझ" in h:
        return "raag-maanjh"
    if "जोग" in h:
        return "raag-jog"
    return "raag-bhairav"


# Verified Hindi OCR word/phrase replacements (all checked in full sentence context)
HINDI_OCR_WORD_FIXES = {
    "पाख्रह्म": "पारब्रह्म",
    "पाखख्रह्म": "पारब्रह्म",
    "ब्रह्जज्ञान": "ब्रह्मज्ञान",
    "ब्रह्मजज्ञान": "ब्रह्मज्ञान",
    "ब्रह्मजज्ञानी": "ब्रह्मज्ञानी",
    "ब्रह्नज्ञान": "ब्रह्मज्ञान",
    "कुट्म्ब": "कुटुम्ब",
    "इंश्वर": "ईश्वर",
    "इईंश": "ईश",
    "इंड़ा": "इड़ा",
    "इंश": "ईश",
    "पिज्ञला": "पिंगला",
    "पिड्ला": "पिंगला",
    "पिड्रला": "पिंगला",
    "सुष्म्न": "सुषुम्न",
    "विध्न": "विघ्न",
    "सृष्ठटी": "सृष्टि",
    "श्यृंगारा": "शृंगारा",
    "वृूथा": "वृथा",
    "अदृभुत": "अद्भुत",
    "अदृूभुत": "अद्भुत",
    "नूसिंह": "नृसिंह",
    "अहड्डार": "अहंकार",
    "अहड्डारा": "अहंकारा",
    "अहड्ारा": "अहंकारा",
    "अड्लार": "अंगार",
    "सड्टूट": "सङ्कट",
    "सत्सड्": "सत्संग",
    "सत्सड्ठ": "सत्संग",
    "सत्सड्भति": "सत्संगति",
    "सड्ति": "संगति",
    "सड्गति": "संगति",
    "सड्ट": "संग",
    "सड्ड": "संग",
    "सड्": "संग",
    "सड्ी": "संगी",
    "सड्डी": "संगी",
    "रड्": "रंग",
    "रड्ड": "रंग",
    "रड्ी": "रंगी",
    "अड्ड": "अंग",
    "चड्": "चंग",
    "खड्जर": "खंजर",
    "कड्टाला": "कंगाला",
    "लिड्ड": "लिङ्ग",
    "भृूड्ड": "भृंग",
    "भूड्ड": "भृंग",
    "मृदट्ठ": "मृदंग",
    "क्षणभड्ट": "क्षणभंग",
    "किड्र": "किंकर",
    "निसड्ा": "निसंगा",
    "डड्ढा": "डण्डा",
    "मूंढमती": "मूढ़मती",
    "मूृण्डमती": "मूढ़मती",
    "मूण्ठ": "मूढ़",
    "स्वाड्": "स्वांग",
    "सिड्ह": "सिंघ",
    "तऋत्गुरु": "सद्गुरु",
    "कऋदगुरु": "सद्गुरु",
    "सदुगुरु": "सद्गुरु",
    "सद्गरु": "सद्गुरु",
    "सद्ूगुरु": "सद्गुरु",
    "कबह्दूं": "कबहूँ",
    "कबदह्दूं": "कबहूँ",
    "आअज्ञानी": "अज्ञानी",
    "आज्ञान": "अज्ञान",
    "जिह्दा": "जिह्वा",
    "मंजझारा": "मँझारा",
    "मंजझारे": "मँझारे",
    "मंजझारी": "मँझारी",
    "मंजझार": "मँझार",
    "मंजझारो": "मँझारो",
    "मंजझाई": "मँझाई",
    "मंँ7झारे": "मँझारे",
    "मँ7झारे": "मँझारे",
    "रॉझन": "राँझन",
    "द्वन्द्र": "द्वन्द्व",
    "द्न्न्द्र": "द्वन्द्व",
    "द्वन्द्ठ": "द्वन्द्व",
    "टन्द्व": "द्वन्द्व",
    "द्ेष": "द्वेष",
    "हषति": "हर्षित",
    "सइ़ना": "सैना",
    "बनाइ़": "बनाई",
    "देवकऋषी": "देवर्षि",
    "लडूपति": "लङ्कापति",
    "षटूगुणधारी": "षट्गुणधारी",
    "ब्रहालोक": "ब्रह्मालोक",
    "सत्कतरि": "सत्करतार",
    "सतूचित्": "सच्चित्",
    "पवीत्र": "पवित्र",
    "कृष्न": "कृष्ण",
    "सनतों": "सन्तों",
    "पारग्रामी": "पारगामी",
    "मानसरोबवर": "मानसरोवर",
    "सतुनाम": "सत्नाम",
    "भकक्ती": "भक्ती",
    "भकक्तन": "भक्तन",
    "शकक्ती": "शक्ती",
    "वकक्ते": "वक्ते",
    "मुक्ती": "मुक्ती",
    "वकक्कर": "चक्कर",
    "सो१हम्": "सोऽहम्",
    "सोडहम्": "सोऽहम्",
    "सोडहम्ू": "सोऽहम्",
    "सो१हं": "सोऽहं",
    "सोडहं": "सोऽहं",
    "सोडहँं": "सोऽहं",
    "शिवो१हम्": "शिवोऽहम्",
    "शिवोडहम्": "शिवोऽहम्",
    "शिवोडहम्ू": "शिवोऽहम्",
    "शिवो5हम्": "शिवोऽहम्",
    "शिवोडहं": "शिवोऽहं",
    "शिवोडहें": "शिवोऽहं",
    "जीवोडहें": "जीवोऽहं",
    "देहो5हं": "देहोऽहं",
    "दासोडहम्": "दासोऽहम्",
    "ओडम्": "ओम्",
    "ओमू्": "ओम्",
    "ओड१म्": "ओम्",
    "ओड१म्कार": "ॐकार",
    "ओडउड्डारा": "ओंकारा",
    "मूँख": "मूर्ख",
    "मूख": "मूर्ख",
    "बजावहेिं": "बजावहिं",
    "मिड्ई": "मिड़ई",
    "होवेँं": "होवें",
    "टेऊँं": "टेऊँ",
    "द्न्द्व": "द्वन्द्व",
    "द्न्द्र": "द्वन्द्व",
    "ट्न्न्द्व": "द्वन्द्व",
    "छ्न्द": "छन्द",
    "आइईये": "आइये",
    "ईइईश": "ईश",
}

HINDI_OCR_PHRASE_FIXES = [
    ("मो क्ष", "मोक्ष"),
    ("जा ओगे", "जाओगे"),
    ("प्रत्य क्ष", "प्रत्यक्ष"),
    ("आत्मकां क्षी", "आत्मकांक्षी"),
    ("दासो 5हं", "दासोऽहं"),
    ("मैंभीमैंहैतूंभी मैं है", "मैं भी मैं है तूं भी मैं है"),
    ("मुझ मिलियासो सब", "मुझ मिलिया सो सब"),
    ("साधोसुर्ति", "साधो सुरति"),
    ("पुरुष सेमिलने", "पुरुष से मिलने"),
    ("भगवानाबदला", "भगवाना बदला"),
    ("अन्त:करण", "अन्तःकरण"),
    ("।७ ।+ ।", "॥७॥"),
    ("।७ ।+", "॥७॥"),
    ("॥ क ॥", "॥ टेक ॥"),
    ("॥ र ॥२ ॥", "॥२॥"),
    ("॥र ॥२ ॥", "॥२॥"),
    ("॥ ? ॥२ ॥", "॥२॥"),
    ("॥ डे ॥", "॥३॥"),
    ("॥ । डे ॥", "॥३॥"),
    ("॥ ।डे ॥ ।", "॥३॥"),
    ("॥ ।डे ॥", "॥३॥"),
    ("॥डे ॥ ।", "॥३॥"),
    ("॥डे ॥", "॥३॥"),
    ("॥ ।३े ॥ ।", "॥३॥"),
    ("॥ ।३े ॥", "॥३॥"),
    ("॥३े ॥ ।", "॥३॥"),
    ("॥३े ॥", "॥३॥"),
    ("॥ ३े ॥", "॥३॥"),
    ("। । ३े ॥", "॥३॥"),
    ("।३े ॥", "॥३॥"),
    ("35 शांति! शांति!! शांति!!!", "ॐ शांति! शांति!! शांति!!!"),
    ("3 जय गुरु टेऊँराम", "ॐ जय गुरु टेऊँराम"),
    ("3 जय गुरु सर्वानन्द", "ॐ जय गुरु सर्वानन्द"),
    ("॥32 ॥6 ॥", "॥ ॐ ॥ ६ ॥"),
    ("।32 ॥8 ॥", "॥ ॐ ॥ ८ ॥"),
    ("॥32 ॥8 ॥", "॥ ॐ ॥ ८ ॥"),
    ("॥35 ॥9 ॥", "॥ ॐ ॥ ९ ॥"),
    ("।35 ॥5 ॥", "॥ ॐ ॥ ५ ॥"),
    ("।035 ॥9 ॥", "॥ ॐ ॥ ९ ॥"),
    ("।35 ॥8 ॥", "॥ ॐ ॥ ८ ॥"),
    ("॥35 ॥5 ॥", "॥ ॐ ॥ ५ ॥"),
]

# Known 1-line PDF border-box OCR hallucinations at the end of bhajans (verified across 919 bhajans)
GARBAGE_END_LINES = {
    "न्त्त", "द्द्य", "ग््छ", "ठ्ठो", "गठ्ह", "द्द्ठ", "द्द", "[9]", "तरह", "ग्रह", "गद्य",
    "ग््य्य", "कान", "द्गठ", "गर्ग", "गह्", "द्द्", "ठ्ह", "ग््ठढ", "गह्ठ", "द्दह", "शान",
    "श्र", "त्र्ह्य", "द्यठ", "द्घ्ह", "गाल", "द्त्ठ", "द्ठ", "त््ठ", "गगन", "ग््दठ", "ग््य्ठ",
    "ठ्ठ", "द्ठ्ह", "गदर", "ग्र्य्ठ", "द्ठ्द", "बाज", "ग््य्द्", "दत्त", "तर्ठह", "ठहर", "न्न्ट",
    "॥8 ॥", "तर्क", "द्हठ", "द््य", "ग््ठद", "द्त्ह", "ठ्य", "ग्द्द्", "त्र्य्ठ", "त्न्द",
    "्ठा", "त्र्य्", "दया", "द्नगय", "ग़्", "द््ह", "गय्", "द्त्य", "ग्द", "ग््य", "ग््ठ",
    "गठ्ठ", "गर्दन", "ग््द्ध", "्ह्ह", "द््य्दध", "त्र्यठ", "गया", "त्र्ठद्", "्त्ठ", "त्ठ",
    "तर्द्", "ग्फ्", "्ढा", "द्ठ्ठ", "च्फ", "द्य", "त्र्द्द", "द््ग", "पन्", "ग््", "गठ्द",
    "ठ्ट", "द्द्ह", "ग््द्", "गन्द्", "त्द्", "्ह्ठ", "द्य्", "तर्ठ्ह", "्ठो", "दर्द", "ठ्ह्य",
    "द्ह", "त्र्दन", "द्च्ठ", "नग्न", "द्त्द", "द्दठ", "तर्ठ", "ठ्ढ्ह", "त्रद्य", "श्ात", "ग्ठ",
    "ग््द", "उ्ठह", "॥ राग पीला भ", "ठ्हा", "। 9 ॥9 ॥", "| 9 ॥9 ॥", "प्र", "ग्र््",
}


def clean_hindi_text(line: str, is_verse: bool = False, verse_idx: int = 1) -> str:
    if not line:
        return ""
    l = unicodedata.normalize("NFC", line.strip())
    # Strip invisible joiners & Vedic accent marks that split words
    l = re.sub(r"[\u200c\u200d\ufeff\u00ad\u0951\u0952]", "", l)
    # Collapse repeated halants and repeated nasalizations
    l = re.sub(r"्{2,}", "्", l)
    l = re.sub(r"[ँं]{2,}", lambda m: "ँ" if "ँ" in m.group(0) else "ं", l)

    # Apply phrase fixes
    for old, new in HINDI_OCR_PHRASE_FIXES:
        l = l.replace(old, new)

    # Apply word-boundary OCR fixes
    tokens = re.split(r"([\s।॥,\.\?!;\-\(\)\"\']+)", l)
    fixed_tokens = []
    for tok in tokens:
        if tok in HINDI_OCR_WORD_FIXES:
            fixed_tokens.append(HINDI_OCR_WORD_FIXES[tok])
        else:
            fixed_tokens.append(tok)
    l = "".join(fixed_tokens)

    # Fix any remaining '३े' OCR for '३'
    l = re.sub(r"[।॥\|\s]*३े[\s।॥\|]*", " ॥३॥ ", l)

    # Normalize dandas and OCR verse numbers
    l = re.sub(r"\$", "१", l)
    l = re.sub(r"₹", "१", l)
    l = re.sub(r"।।+|॥+", "॥", l)
    l = re.sub(r"[।॥\|\.\s]*([०-९\d]+)\s*[।॥\|\.\s]*$", r" ॥\1॥", l)

    # Fix duplicated verse numbers like ॥१ ॥१ ॥ or ॥8 ॥१ ॥ or ॥4 ॥१ ॥ or ॥१ ॥9 ॥
    l = re.sub(r"॥\s*[१8]\s*॥\s*[१9]\s*॥\s*$", " ॥१॥", l)
    l = re.sub(r"॥\s*[४4]\s*॥\s*9\s*॥\s*$", " ॥४॥", l)
    l = re.sub(r"॥\s*७\s*॥\s*9\s*॥\s*$", " ॥७॥", l)
    l = re.sub(r"॥\s*३\s*॥\s*9\s*॥\s*$", " ॥३॥", l)
    if is_verse and verse_idx == 1:
        l = re.sub(r"॥\s*[89]\s*॥\s*$", " ॥१॥", l)

    l = re.sub(r"([^\s])॥", r"\1 ॥", l)
    l = re.sub(r"([^\s])।", r"\1 ।", l)
    l = re.sub(r"॥\s+([०-९\d]+)\s+॥", r"॥\1॥", l)
    l = re.sub(r"[ \t]+", " ", l).strip()
    return l


def clean_title_hindi(raw_line: str) -> str:
    t = clean_hindi_text(raw_line)
    t = re.sub(r"(?:॥|।।|।)\s*टेक\s*(?:॥|।।|।)?\s*$", "", t)
    t = re.sub(r"[।॥\|\.\d०-९]+$", "", t).strip()
    return t


def is_garbage_line(line: str) -> bool:
    c = re.sub(r"[\u200c\u200d\ufeff\u00ad\u0951\u0952]", "", line).strip()
    if not c:
        return True
    if c in GARBAGE_END_LINES:
        return True
    if re.match(r"^[\|\.\s०-९\d\[\]\+]+$", c):
        return True
    # Line containing ONLY Devanagari consonants + halant (no vowels/matras at all, e.g. 'ग्र्द्ट', 'त्द', '्त्त')
    if re.match(r"^[क-हड़ढ़फ़क़ख़ग़ज़्\s]+$", c) and "्" in c and len(c) <= 8:
        return True
    return False


def is_garbage_verse(lines: List[str], is_last: bool) -> bool:
    cleaned = [re.sub(r"[\u200c\u200d\ufeff\u0951\u0952]", "", x).strip() for x in lines if x.strip()]
    if not cleaned:
        return True
    if all(is_garbage_line(c) for c in cleaned):
        return True
    if is_last and len(cleaned) == 1 and len(cleaned[0]) <= 6 and "।" not in cleaned[0] and "॥" not in cleaned[0]:
        return True
    return False


class HinglishTransliterator:
    """
    TTS-Verified Devanagari -> Hinglish / Roman Transliterator.
    """

    CONSONANTS = {
        "क": "k", "ख": "kh", "ग": "g", "घ": "gh", "ङ": "ng",
        "च": "ch", "छ": "chh", "ज": "j", "झ": "jh", "ञ": "ny",
        "ट": "t", "ठ": "th", "ड": "d", "ढ": "dh", "ण": "n",
        "त": "t", "थ": "th", "द": "d", "ध": "dh", "न": "n",
        "प": "p", "फ": "ph", "ब": "b", "भ": "bh", "म": "m",
        "य": "y", "र": "r", "ल": "l", "व": "v",
        "श": "sh", "ष": "sh", "स": "s", "ह": "h",
        "क़": "q", "ख़": "kh", "ग़": "gh", "ज़": "z", "ड़": "r", "ढ़": "rh", "फ़": "f",
        "ॻ": "g", "ॼ": "j", "ॾ": "d", "ॿ": "b",
    }

    VOWELS_INDEPENDENT = {
        "अ": "a", "आ": "aa", "इ": "i", "ई": "ee", "उ": "u", "ऊ": "oo",
        "ऋ": "ri", "ॠ": "ri", "ऌ": "li",
        "ए": "e", "ऐ": "ai", "ओ": "o", "औ": "au", "ऑ": "o", "ऍ": "e",
        "अं": "an", "अँ": "an", "अः": "ah", "ॐ": "Om",
    }

    MATRAS = {
        "ा": "aa",
        "ि": "i",
        "ी": "ee",
        "ु": "u",
        "ू": "oo",
        "ृ": "ri",
        "ॄ": "ri",
        "े": "e",
        "ै": "ai",
        "ो": "o",
        "ौ": "au",
        "ॉ": "aa",
        "ॅ": "e",
    }

    DEVANAGARI_DIGITS = {
        "०": "0", "१": "1", "२": "2", "३": "3", "४": "4",
        "५": "5", "६": "6", "७": "7", "८": "8", "९": "9",
    }

    DICTIONARY = {
        "श्री": "Shri",
        "श्रीमान्": "Shriman",
        "अमरापुर": "Amarapur",
        "वाणी": "Vaani",
        "सतनाम": "Satnam",
        "सत्नाम": "Satnam",
        "साक्षी": "Saakshi",
        "साक्षिणे": "Saakshine",
        "राग": "Raag",
        "भैरव": "Bhairav",
        "भजन": "Bhajan",
        "गुरु": "Guru",
        "गुरू": "Guru",
        "दयाल": "Dayal",
        "प्रतिपाल": "Pratipal",
        "प्रभु": "Prabhu",
        "प्रभू": "Prabhu",
        "पार": "Paar",
        "तारो": "Taaro",
        "हरि": "Hari",
        "हरी": "Hari",
        "दास": "Daas",
        "मैं": "Main",
        "में": "Mein",
        "हूं": "Hoon",
        "हूँ": "Hoon",
        "तूं": "Tu",
        "तू": "Tu",
        "तुम्हारो": "Tumhaaro",
        "मंगलाचरण": "Mangalacharan",
        "दोहा": "Doha",
        "सवैया": "Savaiya",
        "टेऊँ": "Teun",
        "टेऊं": "Teun",
        "टेऊँराम": "Teunram",
        "टेऊंराम": "Teunram",
        "टेऊँरामं": "Teunraaman",
        "साधो": "Saadho",
        "अन्तर": "Antar",
        "पिण्ड": "Pind",
        "ब्रह्माण्ड": "Brahmaand",
        "अखण्ड": "Akhand",
        "अकाल": "Akaal",
        "गोपाल": "Gopal",
        "विश्वपाल": "Vishwapal",
        "निहाल": "Nihaal",
        "निवारो": "Nivaaro",
        "उबारो": "Ubaaro",
        "सुधारो": "Sudhaaro",
        "न": "Na", "क": "Ka", "म": "Ma", "र": "Ra", "द": "Da",
        "ग": "Ga", "त": "Ta", "स": "Sa", "ह": "Ha", "व": "Va", "ज": "Ja",
        "के": "Ke", "को": "Ko", "से": "Se", "का": "Kaa", "की": "Ki",
        "पर": "Par", "नाहीं": "Naahin", "नाहिं": "Naahin", "नहीं": "Nahin", "नहिं": "Nahin",
        "दीन": "Deen", "दिन": "Din",
        "दूख": "Dukh", "दुःख": "Dukh", "दुख": "Dukh", "सूख": "Sukh", "सुख": "Sukh",
        "जीअ": "Jiya",
        "ईश्वर": "Ishvar", "ईश": "Ish",
        "अन्तःकरण": "Antahkaran", "अन्तःकरन": "Antahkaran", "अन्तःकरणा": "Antahkaranaa",
        "जगतपति": "Jagatpati", "जगत्पति": "Jagatpati", "जगतपती": "Jagatpati",
        "अविनाशी": "Avinaashi", "सद्गुरु": "Sadguru", "सतगुरु": "Satguru", "सत्गुरु": "Satguru",
        "दयालु": "Dayaalu", "दयालू": "Dayaalu", "परमेश्वर": "Parmeshvar", "सर्वेश्वर": "Sarveshvar",
        "सुखदाई": "Sukhdaai", "दुखदाई": "Dukhdaai", "अमृत": "Amrit",
        "भक्ति": "Bhakti", "भक्ती": "Bhakti", "मुक्ति": "Mukti", "मुक्ती": "Mukti",
        "आनन्द": "Aanand", "आनंद": "Aanand",
        "शांति": "Shaanti", "शांती": "Shaanti", "शान्ति": "Shaanti",
        "चरणौ": "Charnau", "चरनन": "Charnan",
        "अविगत": "Avigat", "अगोचर": "Agochar", "अलख": "Alakh", "निरंजन": "Niranjan",
        "सर्व": "Sarv", "सदा": "Sadaa", "कृपा": "Kripaa", "पूजा": "Poojaa",
        "आरती": "Aarti", "आरति": "Aarti", "वंदना": "Vandanaa", "प्रार्थना": "Praarthanaa",
        "ज्ञान": "Gyaan", "वैराग्य": "Vairaagya", "सुमिरन": "Sumiran",
        "सिमरन": "Simran", "ध्यान": "Dhyaan",
        "सोऽहम्": "Soham", "सोऽहं": "Soham", "शिवोऽहम्": "Shivoham", "शिवोऽहं": "Shivoham",
        "दासोऽहम्": "Daasoham", "दासोऽहं": "Daasoham", "देहोऽहं": "Dehoham", "जीवोऽहं": "Jivoham",
        "ओम्": "Om", "ॐ": "Om", "ॐकार": "Omkaar", "ओंकारा": "Omkaaraa",
        "पारब्रह्म": "Paarbrahm", "मंगलाचार": "Mangalaachaar", "मंगलचारा": "Mangalchaaraa",
        "मंगलमय": "Mangalmay", "अगरबत्ती": "Agarbatti", "आवागमन": "Aavaagaman",
        "पलउ": "Palau", "पल्लव": "Pallav", "मिड़ई": "Mirei", "सैना": "Sainaa",
        "विपति": "Vipati", "उत्पति": "Utpati", "संपति": "Sampati", "सम्पति": "Sampati",
        "जुगति": "Jugti", "जुगती": "Jugti", "सुमति": "Sumati", "कुमति": "Kumati", "कुमती": "Kumati",
        "उम्र": "Umr", "सब्र": "Sabr", "ज़िक्र": "Zikr",
    }

    def transliterate_line(self, line: str) -> str:
        line = unicodedata.normalize("NFC", line.strip())
        if not line:
            return ""
        # Strip invisible chars
        line = re.sub(r"[\u200c\u200d\ufeff\u00ad\u0951\u0952]", "", line)

        # Detect refrain Tek ONLY when framed with dandas at end of line (e.g. '॥ टेक ॥', '।।टेक।।', '॥ टेक')
        has_tek = bool(re.search(r"(?:॥|।।|।)\s*टेक\s*(?:॥|।।|।)?\s*$", line))
        clean_line = re.sub(r"(?:॥|।।|।)\s*टेक\s*(?:॥|।।|।)?\s*$", "", line).strip()

        # Check standalone invocation
        if re.match(r"^[।॥\|\.\s]*(?:ॐ|ओ३म्)?\s*सत्?नाम\s*साक्षी[।॥\|\.\s]*$", clean_line):
            return "Om Satnam Saakshi"

        # Replace Devanagari numerals
        for d, a in self.DEVANAGARI_DIGITS.items():
            clean_line = clean_line.replace(d, a)

        # Tokenize Devanagari words (including avagraha ऽ inside words) vs punctuation
        tokens = re.findall(r"[\u0900-\u0963\u0966-\u097F]+|[^\u0900-\u0963\u0966-\u097F]+", clean_line)
        roman_tokens = []
        for tok in tokens:
            if re.match(r"^[\u0900-\u0963\u0966-\u097F]+$", tok):
                roman_tokens.append(self.transliterate_word(tok))
            else:
                # Punctuation formatting
                p = re.sub(r"॥|।।", " || ", tok)
                p = re.sub(r"।", ".", p)
                roman_tokens.append(p)

        out = "".join(roman_tokens).strip()
        out = re.sub(r"[ \t]+", " ", out)

        if has_tek:
            out = re.sub(r"[\.।\|\s]+$", "", out)
            out = f"{out} (Tek)."

        out = re.sub(r"\s+([,\.\?!])", r"\1", out)
        out = re.sub(r"\|\s*\.?\s*(\d+)\s*\.?\s*\|+", r"|| \1 ||", out)
        out = re.sub(r"\.\s*\|\|", " ||", out)
        out = re.sub(r"\|\|\s*\.+$", "||", out)
        out = re.sub(r"\s*\|\s*\|+\s*", " || ", out)
        out = re.sub(r"\s*\|\|\s*$", " ||", out)
        out = re.sub(r"[ \t]+", " ", out).strip()
        return out

    def transliterate_word(self, word: str) -> str:
        if not word:
            return ""
        if word in self.DICTIONARY:
            return self._title(self.DICTIONARY[word])

        # Handle 'ज्ञ' -> 'gy' cleanly by replacing ज्ञ with a marker or in syllable parse
        roman = self._phonetic_transliterate(word)
        return self._title(roman)

    def _phonetic_transliterate(self, word: str) -> str:
        # Fix 'श्री' prefix (4 chars: श + ् + र + ी)
        if word.startswith("श्री") and len(word) > 4:
            return "Shri" + self._phonetic_transliterate(word[4:])

        chars = list(word)
        n = len(chars)
        i = 0
        syllables = []  # (cons_sound, vowel_sound, is_halant, raw_cons, raw_matra)

        while i < n:
            ch = chars[i]
            if ch == "ऽ":
                # Avagraha elision (handled smoothly; omit extra vowel gap)
                i += 1
                continue

            if ch in self.VOWELS_INDEPENDENT:
                v_sound = self.VOWELS_INDEPENDENT[ch]
                # Independent ई/ऊ at word start or after vowel
                if ch == "ई" and i == n - 1:
                    v_sound = "i"
                elif ch == "ई" and i > 0:
                    v_sound = "i"
                elif ch == "ऊ" and i == n - 1:
                    v_sound = "u"
                elif ch == "ऊ" and i > 0 and chars[i - 1] in "ाेोीआएओअ":
                    v_sound = "u"
                elif ch == "ई" and i > 0 and chars[i - 1] in "ाेोुूआएओअ":
                    v_sound = "i"
                syllables.append(("", v_sound, False, ch, ch))
                i += 1
                continue

            # Check 'ज्ञ' (ज + ् + ञ) -> 'gy'
            if i + 2 < n and chars[i] == "ज" and chars[i + 1] == "्" and chars[i + 2] == "ञ":
                cons = "gy"
                raw_c = "ज्ञ"
                i += 3
            # Handle 'ङ्' before क/ख/ग/घ and 'ञ्' before च/छ/ज/झ as 'n' (Sankat, Gangaa, Chanchal, Niranjan)
            elif ch == "ङ" and i + 2 < n and chars[i + 1] == "्" and chars[i + 2] in ("क", "ख", "ग", "घ"):
                syllables.append(("n", "", True, ch, "्"))
                i += 2
                continue
            elif ch == "ञ" and i + 2 < n and chars[i + 1] == "्" and chars[i + 2] in ("च", "छ", "ज", "झ"):
                syllables.append(("n", "", True, ch, "्"))
                i += 2
                continue
            elif i + 1 < n and chars[i + 1] == "़":
                nukta_char = ch + "़"
                cons = self.CONSONANTS.get(nukta_char, self.CONSONANTS.get(ch, ""))
                raw_c = nukta_char
                i += 2
            elif ch in self.CONSONANTS:
                cons = self.CONSONANTS[ch]
                raw_c = ch
                i += 1
            else:
                if ch in self.MATRAS:
                    syllables.append(("", self.MATRAS[ch], False, "", ch))
                elif ch in ("ं", "ँ"):
                    syllables.append(("", "n", False, "", ch))
                elif ch == "ः":
                    syllables.append(("", "h", False, "", ch))
                i += 1
                continue

            vowel = "a"
            is_halant = False
            raw_m = ""

            if i < n:
                nxt = chars[i]
                if nxt == "्":
                    vowel = ""
                    is_halant = True
                    raw_m = "्"
                    i += 1
                elif nxt in self.MATRAS:
                    raw_m = nxt
                    vowel = self.MATRAS[nxt]
                    i += 1
                    if i < n and chars[i] in ("ं", "ँ"):
                        # Terminal nasalization after matra
                        vowel += "n"
                        i += 1
                elif nxt in ("ं", "ँ"):
                    nxt_c = chars[i + 1] if i + 1 < n else ""
                    vowel = "am" if nxt_c in ("प", "फ", "ब", "भ", "म") else "an"
                    raw_m = nxt
                    i += 1
                elif nxt == "ः":
                    vowel = "ah"
                    raw_m = nxt
                    i += 1

            syllables.append((cons, vowel, is_halant, raw_c, raw_m))

        # Refine 'ी' (ee) and 'ू' (oo) positions for TTS naturalness:
        # - Terminal 'ी' or 'ीं'/'ीँ' at end -> 'i' / 'in' (Vaani, Saakshi, Nahin, Maahin)
        # - 'ी' before 'य' -> 'i' (Kiyaa, Diyaa, Liyaa, Siyaa, Jiyaa)
        # - Terminal 'ू' -> 'u' (Guru, Prabhu, Jigyaasu, Tu)
        # - 'ू' after another vowel -> 'u' (Jaaun, Gaaun, Paaun, Teun)
        for idx, (c_s, v_s, h_f, rc, rm) in enumerate(syllables):
            if rm == "ी":
                is_last = idx == len(syllables) - 1
                next_rc = syllables[idx + 1][3] if idx + 1 < len(syllables) else ""
                if is_last or next_rc == "य":
                    v_s = v_s.replace("ee", "i")
                syllables[idx] = (c_s, v_s, h_f, rc, rm)
            elif rm == "ू":
                is_last = idx == len(syllables) - 1
                prev_c = syllables[idx - 1][0] if idx > 0 else ""
                next_rc = syllables[idx + 1][3] if idx + 1 < len(syllables) else ""
                if is_last and v_s == "oo":
                    v_s = "u"
                elif next_rc in ("आ", "अ", "ए", "ओ"):
                    v_s = v_s.replace("oo", "u")
                elif idx > 0 and prev_c == "" and syllables[idx - 1][1] in ("aa", "e", "o"):
                    v_s = v_s.replace("oo", "u")
                syllables[idx] = (c_s, v_s, h_f, rc, rm)

        # Schwa deletion rules
        num_syl = len(syllables)
        if num_syl > 1:
            last_c, last_v, last_h, last_rc, last_rm = syllables[-1]
            prev_c, prev_v, prev_h, prev_rc, prev_rm = syllables[-2]

            # Rule 1: Final inherent 'a' deletion
            if last_v == "a" and not last_h:
                # Keep final 'a' when:
                # a) last syllable is independent vowel 'अ' after a vowel (e.g. जीअ -> Jiya)
                # b) word ends in consonant cluster C1 + ् + C2 (prev_h == True) for Sanskrit/Hindi clusters
                keep_final_a = False
                if last_rc == "अ":
                    keep_final_a = True
                elif prev_h:
                    if last_rc == "य":
                        keep_final_a = True  # Satya, Punya, Surya, Kaarya, Divya, Indriya
                    elif last_rc == "र" and prev_rc != "म":
                        keep_final_a = True  # Mitra, Mantra, Shaastra, Chandra, Pavitra
                    elif last_rc == "व" and prev_rc != "र":
                        keep_final_a = True  # Tattva, Vishva, Sarvasva, Dvandva, Sva
                    elif last_rc == "ज्ञ":
                        keep_final_a = True  # Yagya, Sarvagya, Pragya
                    elif last_rc == "न" and prev_rc in ("घ", "ग", "प", "त", "श", "ष"):
                        keep_final_a = True  # Vighna, Svapna, Ratna, Prashna, Yatna
                    elif last_rc == "ण" and prev_rc in ("ष"):
                        keep_final_a = True  # Krishna

                if not keep_final_a:
                    syllables[-1] = (last_c, "", last_h, last_rc, last_rm)
        elif num_syl == 1:
            # Single-syllable consonant without halant keeps 'a' (already 'a')
            pass

        # Rule 2: Internal schwa deletion
        # Handle special suffix patterns first so -नहार / -पति / -करण / heavy compounds delete accurately
        # Protect final 2-syllable -CVCi/-CVCu suffixes like -पति (Raghupati, Shripati, Bhupati)
        protected_indices = set()
        if num_syl >= 3:
            if syllables[-2][3] in ("प", "म", "ग") and syllables[-1][3] in ("त",) and syllables[-1][4] in ("ि", "ी"):
                if syllables[-3][1] != "":
                    protected_indices.add(num_syl - 2)
            # Protect -करण / -करणा ('क-र-ण' -> karan, not kran)
            if num_syl >= 4 and syllables[-3][3] == "क" and syllables[-2][3] == "र" and syllables[-1][3] in ("ण", "न"):
                protected_indices.add(num_syl - 3)
                protected_indices.add(num_syl - 2)

        # Special rule for -नहार / -नहारा / -नहारी / -नहारे / -नहारो (e.g., छेदनहारा -> Chhedanhaaraa)
        if (
            num_syl >= 5
            and syllables[-3][3] in ("न", "ण")
            and syllables[-2][3] == "ह"
            and syllables[-2][4] == "ा"
            and syllables[-1][3] == "र"
        ):
            # Delete 'a' on 'न'/'ण' (-3), and protect syllable before it (-4)
            syllables[-3] = (syllables[-3][0], "", syllables[-3][2], syllables[-3][3], syllables[-3][4])
            protected_indices.add(num_syl - 4)

        if num_syl >= 3:
            idx = 1
            while idx < num_syl - 1:
                if idx in protected_indices:
                    idx += 1
                    continue
                c_curr, v_curr, h_curr, rc_curr, rm_curr = syllables[idx]
                if v_curr == "a" and not h_curr:
                    prev_v = syllables[idx - 1][1]
                    next_v = syllables[idx + 1][1]
                    if prev_v and next_v:
                        # Lookahead: if BOTH idx and idx+1 are open 'a' syllables, and idx is preceded
                        # by a heavy/long syllable while idx+1 is followed by a non-'a' long vowel,
                        # delete idx+1 instead of idx (e.g., धी-र-ज-धा-री -> Dhiraj-dhaari, आ-त-म-रा-म -> Aatam-raam)
                        if (
                            idx + 2 < num_syl
                            and (idx + 1) not in protected_indices
                            and syllables[idx + 1][1] == "a"
                            and not syllables[idx + 1][2]
                            and prev_v not in ("", "a")
                            and syllables[idx + 2][1] not in ("", "a")
                        ):
                            syllables[idx + 1] = (
                                syllables[idx + 1][0],
                                "",
                                syllables[idx + 1][2],
                                syllables[idx + 1][3],
                                syllables[idx + 1][4],
                            )
                            idx += 2
                            continue
                        syllables[idx] = (c_curr, "", h_curr, rc_curr, rm_curr)
                idx += 1

        word_roman = "".join(c + v for c, v, _, _, _ in syllables)
        # Fix जीअ -> Jiya when independent अ follows इ/ई
        word_roman = re.sub(r"([jklmnprstvy])ia$", r"\1iya", word_roman)
        word_roman = re.sub(r"a{3,}", "aa", word_roman)
        return word_roman

    def _title(self, word: str) -> str:
        if not word:
            return ""
        if word.isupper() and len(word) > 1:
            return word
        return word[0].upper() + word[1:].lower() if len(word) > 1 else word.upper()


def slugify(text: str) -> str:
    t = text.lower().strip()
    t = re.sub(r"[^a-z0-9\s-]", "", t)
    t = re.sub(r"[\s-]+", "-", t).strip("-")
    return t[:75]


def rebuild_verified_corpus():
    print("=== CROSS-VERIFYING & REBUILDING ALL 919 BHAJANS ===")
    transliterator = HinglishTransliterator()

    with open("amrapur_vani_hindi.json", "r", encoding="utf-8") as f:
        raw_hindi_data = json.load(f)
    print(f"Loaded {len(raw_hindi_data)} bhajans from amrapur_vani_hindi.json")

    category_buckets = {r["id"]: [] for r in CANONICAL_RAAGS}
    for b in raw_hindi_data:
        cat_id = detect_raag_id(b.get("heading", ""))
        category_buckets[cat_id].append(b)

    for r in CANONICAL_RAAGS:
        cid = r["id"]
        if len(category_buckets[cid]) != r["expected"]:
            raise ValueError(f"Raag count mismatch for {cid}: {len(category_buckets[cid])} != {r['expected']}")

    ordered_bhajans = []
    overall_order = 1
    for r in CANONICAL_RAAGS:
        for order_in_cat, b in enumerate(category_buckets[r["id"]], start=1):
            b_copy = dict(b)
            b_copy["cat_meta"] = r
            b_copy["orderInCategory"] = order_in_cat
            b_copy["overallOrder"] = overall_order
            ordered_bhajans.append(b_copy)
            overall_order += 1

    hindi_final_list = []
    hinglish_final_list = []
    website_bhajans_list = []
    used_slugs = set()
    removed_garbage_verses = 0

    for b in ordered_bhajans:
        overall_num = b["overallOrder"]
        order_in_cat = b["orderInCategory"]
        cat = b["cat_meta"]
        cat_id = cat["id"]
        heading = b.get("heading", f"।। {cat['name']} भजन ।। {order_in_cat} ।।")
        page = b.get("pageInBook", 0)

        # Clean Tek lines
        raw_tek = b.get("tek", [])
        clean_tek_hindi = [clean_hindi_text(line) for line in raw_tek if line.strip()]

        # Clean Verses lines & move misplaced tek line if verse 1 begins with '॥ टेक ॥' refrain
        raw_verses = b.get("verses", [])
        if raw_verses and len(raw_verses[0].get("lines", [])) > 1:
            first_v_line = raw_verses[0]["lines"][0]
            if re.search(r"(?:॥|।।|।)\s*टेक\s*(?:॥|।।|।)?\s*$", first_v_line):
                cleaned_first = clean_hindi_text(first_v_line)
                if cleaned_first not in clean_tek_hindi:
                    clean_tek_hindi.append(cleaned_first)
                raw_verses[0] = dict(raw_verses[0], lines=raw_verses[0]["lines"][1:])

        clean_verses_hindi = []
        verses_lines_only_hindi = []
        total_raw_v = len(raw_verses)
        for v_idx, v in enumerate(raw_verses, start=1):
            v_lines = v.get("lines", [])
            is_last = v_idx == total_raw_v
            if is_garbage_verse(v_lines, is_last):
                removed_garbage_verses += 1
                continue
            cleaned_lines = []
            for l in v_lines:
                if is_garbage_line(l):
                    continue
                cl = clean_hindi_text(l, is_verse=True, verse_idx=v_idx)
                if cl and not is_garbage_line(cl):
                    cleaned_lines.append(cl)
            if cleaned_lines:
                v_num_actual = len(clean_verses_hindi) + 1
                clean_verses_hindi.append({"verseNumber": v_num_actual, "lines": cleaned_lines})
                verses_lines_only_hindi.append(cleaned_lines)

        first_line_candidate = clean_tek_hindi[0] if clean_tek_hindi else (
            verses_lines_only_hindi[0][0] if verses_lines_only_hindi else heading
        )
        hindi_title = clean_title_hindi(first_line_candidate)
        if not hindi_title:
            hindi_title = f"{cat['name']} भजन {order_in_cat}"

        roman_title = transliterator.transliterate_line(hindi_title)
        roman_title = re.sub(r"[\.।\|\(\)]+$", "", roman_title).strip()
        if not roman_title:
            roman_title = f"{cat['romanName']} Bhajan {order_in_cat}"

        base_slug = slugify(roman_title)
        if not base_slug or len(base_slug) < 3:
            base_slug = f"{cat['slug']}-bhajan-{order_in_cat}"
        slug = base_slug
        slug_counter = 1
        while slug in used_slugs:
            slug = f"{base_slug}-{slug_counter}"
            slug_counter += 1
        used_slugs.add(slug)

        clean_tek_roman = [transliterator.transliterate_line(l) for l in clean_tek_hindi]
        clean_verses_hinglish = []
        verses_lines_only_roman = []
        combined_verses = []

        for v_hi in clean_verses_hindi:
            hi_lines = v_hi["lines"]
            ro_lines = [transliterator.transliterate_line(l) for l in hi_lines]
            clean_verses_hinglish.append({"verseNumber": v_hi["verseNumber"], "lines": ro_lines})
            verses_lines_only_roman.append(ro_lines)
            combined_verses.append({"verseNumber": v_hi["verseNumber"], "lines": hi_lines, "romanLines": ro_lines})

        bhajan_id = f"bhajan-{overall_num:04d}"

        hindi_entry = {
            "id": bhajan_id,
            "order": overall_num,
            "orderInCategory": order_in_cat,
            "slug": slug,
            "categoryId": cat_id,
            "categoryName": cat["name"],
            "title": hindi_title,
            "firstLine": clean_tek_hindi[0] if clean_tek_hindi else (verses_lines_only_hindi[0][0] if verses_lines_only_hindi else hindi_title),
            "heading": heading,
            "pageInBook": page,
            "tek": clean_tek_hindi,
            "verses": clean_verses_hindi,
            "lyrics": verses_lines_only_hindi,
        }

        hinglish_entry = {
            "id": bhajan_id,
            "order": overall_num,
            "orderInCategory": order_in_cat,
            "slug": slug,
            "categoryId": cat_id,
            "romanCategoryName": cat["romanName"],
            "romanTitle": roman_title,
            "firstLine": clean_tek_roman[0] if clean_tek_roman else (verses_lines_only_roman[0][0] if verses_lines_only_roman else roman_title),
            "heading": transliterator.transliterate_line(heading),
            "pageInBook": page,
            "romanTek": clean_tek_roman,
            "verses": clean_verses_hinglish,
            "romanLyrics": verses_lines_only_roman,
        }

        website_entry = {
            "id": bhajan_id,
            "slug": slug,
            "categoryId": cat_id,
            "categoryName": cat["name"],
            "romanCategoryName": cat["romanName"],
            "title": hindi_title,
            "romanTitle": roman_title,
            "firstLine": clean_tek_roman[0] if clean_tek_roman else (verses_lines_only_roman[0][0] if verses_lines_only_roman else roman_title),
            "heading": heading,
            "tek": clean_tek_hindi,
            "romanTek": clean_tek_roman,
            "verses": combined_verses,
            "lyrics": verses_lines_only_hindi,
            "romanLyrics": verses_lines_only_roman,
            "alternateSpellings": [
                hindi_title,
                roman_title,
                f"{cat['name']} भजन {order_in_cat}",
                f"{cat['romanName']} Bhajan {order_in_cat}",
            ],
            "tags": [
                "shri-amarapur-vaani",
                "sadguru-swami-teunram",
                cat["slug"],
                "bhajan",
            ],
            "displayOrder": order_in_cat,
            "overallOrder": overall_num,
            "isDemo": False,
            "source": f"Shri Amarapur Vaani (Hindi Edition), Page {page}" if page else "Shri Amarapur Vaani",
            "updatedAt": "2026-12-20",
        }

        hindi_final_list.append(hindi_entry)
        hinglish_final_list.append(hinglish_entry)
        website_bhajans_list.append(website_entry)

    print(f"Removed {removed_garbage_verses} trailing OCR border/noise verses.")

    for path_str, data in [
        ("amrapur_vani_hindi.json", hindi_final_list),
        ("amrapur_vani_hinglish.json", hinglish_final_list),
        (os.path.join("content", "amrapur_vani_hindi.json"), hindi_final_list),
        (os.path.join("content", "amrapur_vani_hinglish.json"), hinglish_final_list),
    ]:
        with open(path_str, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
        print(f"Saved: {path_str}")

    categories_export = [
        {
            "id": r["id"],
            "slug": r["slug"],
            "name": r["name"],
            "romanName": r["romanName"],
            "description": r["description"],
            "displayOrder": r["num"],
            "bhajanCount": r["expected"],
            "updatedAt": "2026-12-20",
        }
        for r in CANONICAL_RAAGS
    ]
    with open(os.path.join("content", "categories.json"), "w", encoding="utf-8") as f:
        json.dump(categories_export, f, ensure_ascii=False, indent=2)

    bhajans_dir = Path("content/bhajans")
    bhajans_dir.mkdir(parents=True, exist_ok=True)
    for old_file in bhajans_dir.glob("*.json"):
        old_file.unlink()
    for wb in website_bhajans_list:
        with open(bhajans_dir / f"{wb['slug']}.json", "w", encoding="utf-8") as f:
            json.dump(wb, f, ensure_ascii=False, indent=2)
    print(f"Exported {len(website_bhajans_list)} bhajan files to content/bhajans/")

    search_index = []
    for wb in website_bhajans_list:
        l_parts = wb["tek"] + [line for stanza in wb["lyrics"] for line in stanza]
        r_parts = wb["romanTek"] + [line for stanza in wb["romanLyrics"] for line in stanza]
        search_index.append({
            "id": wb["id"],
            "slug": wb["slug"],
            "categoryId": wb["categoryId"],
            "categoryName": wb["categoryName"],
            "title": wb["title"],
            "romanTitle": wb["romanTitle"],
            "firstLine": wb["firstLine"],
            "lyrics": " ".join(l_parts),
            "romanLyrics": " ".join(r_parts),
            "tags": wb["tags"],
            "displayOrder": wb["displayOrder"],
        })
    with open(os.path.join("public", "search-index.json"), "w", encoding="utf-8") as f:
        json.dump(search_index, f, ensure_ascii=False, indent=2)
    print(f"Saved: public/search-index.json ({len(search_index)} items)")


if __name__ == "__main__":
    rebuild_verified_corpus()
