-- Phase 2 Book Expansion: Add printed book page numbers & bhajan numbers without modifying existing rows.
-- Preserves all existing books, categories, bhajans, and search_* tables.

ALTER TABLE bhajans ADD COLUMN IF NOT EXISTS page_number integer;
ALTER TABLE bhajans ADD COLUMN IF NOT EXISTS page_label text NOT NULL DEFAULT '';
ALTER TABLE bhajans ADD COLUMN IF NOT EXISTS bhajan_number integer;

CREATE INDEX IF NOT EXISTS idx_bhajans_book_page
  ON bhajans (book_id, page_number, overall_order);

