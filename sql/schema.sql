-- =========================================================================
-- Peta Pengawasan — Skema database Supabase (PostgreSQL)
-- Cara pakai: buka SQL Editor di dashboard Supabase, lalu jalankan SELURUH
-- isi file ini sekaligus (Ctrl/Cmd + Enter).
-- =========================================================================

-- -------------------------------------------------------------------------
-- Tabel: area  (area pemanfaatan ruang laut / KKPRL)
-- geom disimpan sebagai GeoJSON geometry (Polygon, LineString, atau Point).
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.area (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nama          text NOT NULL,
  pelaku_usaha  text,
  bidang        text NOT NULL CHECK (bidang IN ('SDK','SDP')),
  jenis         text,
  kategori      text,
  provinsi      text,
  wilayah       text,
  status_pm     text,            -- status penanaman modal (mis. PMA / PMDN)
  geom          jsonb NOT NULL,  -- GeoJSON geometry
  updated_at    timestamptz DEFAULT now()
);

-- Fungsi trigger untuk memperbarui updated_at secara otomatis
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_area_updated_at ON public.area;
CREATE TRIGGER trg_area_updated_at
  BEFORE UPDATE ON public.area
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -------------------------------------------------------------------------
-- Tabel: pengawasan  (satu catatan pengawasan per area per tahun)
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pengawasan (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  area_id    bigint NOT NULL REFERENCES public.area(id) ON DELETE CASCADE,
  tahun      int NOT NULL,
  tanggal    date,
  petugas    text,
  catatan    text,
  UNIQUE (area_id, tahun)        -- satu area hanya boleh satu catatan per tahun
);

CREATE INDEX IF NOT EXISTS idx_pengawasan_area  ON public.pengawasan(area_id);
CREATE INDEX IF NOT EXISTS idx_pengawasan_tahun ON public.pengawasan(tahun);

-- -------------------------------------------------------------------------
-- View: v_area_status
-- Satu baris per area per tahun (tahun acuan 2024 s.d. tahun berjalan,
-- ditambah tahun yang memang ada di tabel pengawasan).
--   sudah_diawasi : ada baris pengawasan PADA tahun itu
--   belum_pernah  : TIDAK ada baris pengawasan pada tahun itu
--                   maupun pada tahun-tahun SEBELUMnya
-- Status dihitung dari KEHADIRAN baris pengawasan, BUKAN dari kolom kosong.
-- -------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_area_status AS
WITH ref_years AS (
  -- tahun acuan 2024 s.d. tahun berjalan
  SELECT generate_series(2024, extract(year FROM now())::int) AS tahun
  UNION
  -- sertakan juga tahun yang ada di tabel pengawasan (jika di luar rentang)
  SELECT DISTINCT tahun FROM public.pengawasan
),
years AS (
  SELECT DISTINCT tahun FROM ref_years
)
SELECT
  a.id          AS area_id,
  a.nama        AS nama,
  y.tahun       AS tahun,
  EXISTS (
    SELECT 1 FROM public.pengawasan p
    WHERE p.area_id = a.id AND p.tahun = y.tahun
  ) AS sudah_diawasi,
  NOT EXISTS (
    SELECT 1 FROM public.pengawasan p
    WHERE p.area_id = a.id AND p.tahun <= y.tahun
  ) AS belum_pernah
FROM public.area a
CROSS JOIN years y;

-- -------------------------------------------------------------------------
-- Row Level Security (RLS)
--   SELECT            : semua orang (anon & authenticated)
--   INSERT/UPDATE/DELETE : hanya role authenticated (admin yang login)
-- Status "anon tidak bisa menulis" dijamin oleh kebijakan di bawah.
-- -------------------------------------------------------------------------
ALTER TABLE public.area       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pengawasan ENABLE ROW LEVEL SECURITY;

-- area: baca untuk siapa saja (idempotent — drop dulu agar bisa dijalankan ulang)
DROP POLICY IF EXISTS area_select ON public.area;
CREATE POLICY area_select ON public.area
  AS PERMISSIVE FOR SELECT USING ( true );
DROP POLICY IF EXISTS area_insert ON public.area;
CREATE POLICY area_insert ON public.area
  AS PERMISSIVE FOR INSERT WITH CHECK ( auth.role() = 'authenticated' );
DROP POLICY IF EXISTS area_update ON public.area;
CREATE POLICY area_update ON public.area
  AS PERMISSIVE FOR UPDATE USING ( auth.role() = 'authenticated' )
  WITH CHECK ( auth.role() = 'authenticated' );
DROP POLICY IF EXISTS area_delete ON public.area;
CREATE POLICY area_delete ON public.area
  AS PERMISSIVE FOR DELETE USING ( auth.role() = 'authenticated' );

-- pengawasan: baca untuk siapa saja (idempotent)
DROP POLICY IF EXISTS pengawasan_select ON public.pengawasan;
CREATE POLICY pengawasan_select ON public.pengawasan
  AS PERMISSIVE FOR SELECT USING ( true );
DROP POLICY IF EXISTS pengawasan_insert ON public.pengawasan;
CREATE POLICY pengawasan_insert ON public.pengawasan
  AS PERMISSIVE FOR INSERT WITH CHECK ( auth.role() = 'authenticated' );
DROP POLICY IF EXISTS pengawasan_update ON public.pengawasan;
CREATE POLICY pengawasan_update ON public.pengawasan
  AS PERMISSIVE FOR UPDATE USING ( auth.role() = 'authenticated' )
  WITH CHECK ( auth.role() = 'authenticated' );
DROP POLICY IF EXISTS pengawasan_delete ON public.pengawasan;
CREATE POLICY pengawasan_delete ON public.pengawasan
  AS PERMISSIVE FOR DELETE USING ( auth.role() = 'authenticated' );

-- -------------------------------------------------------------------------
-- Hak akses peran Supabase (api roles)
-- -------------------------------------------------------------------------
GRANT SELECT                       ON public.area        TO anon, authenticated;
GRANT SELECT                       ON public.pengawasan  TO anon, authenticated;
GRANT SELECT                       ON public.v_area_status TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE       ON public.area        TO authenticated;
GRANT INSERT, UPDATE, DELETE       ON public.pengawasan  TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public     TO authenticated;

-- =========================================================================
-- DATA CONTOH (fiktif, berlabel "[contoh]")
-- Koordinat mengelilingi pesisir Lamongan, Surabaya, Madura, Probolinggo,
-- dan Situbondo. Campuran status: sudah, belum, dan belum pernah.
-- Asumsi tahun berjalan = 2026.
-- =========================================================================

INSERT INTO public.area
  (nama, pelaku_usaha, bidang, jenis, kategori, provinsi, wilayah, status_pm, geom)
VALUES
  -- 1) Lamongan — Polygon — sudah (ada pengawasan 2024, 2025, 2026)
  ('[contoh] KKPRL Tambak Lorok (Lamongan)', 'PT Contoh Bahari', 'SDK',
   'Kawasan Budidaya Laut', 'Kawasan', 'Jawa Timur', 'Lamongan', 'PMDN',
   '{"type":"Polygon","coordinates":[[[112.40,-6.92],[112.45,-6.92],[112.45,-6.96],[112.40,-6.96],[112.40,-6.92]]]}'),
  -- 2) Surabaya — Polygon — belum (hanya ada pengawasan 2024)
  ('[contoh] KKPRL Pantai Kenjeran (Surabaya)', 'PT Kenjeran Sejahtera', 'SDK',
   'Kawasan Wisata Bahari', 'Kawasan', 'Jawa Timur', 'Surabaya', 'PMA',
   '{"type":"Polygon","coordinates":[[[112.80,-7.20],[112.86,-7.20],[112.86,-7.25],[112.80,-7.25],[112.80,-7.20]]]}'),
  -- 3) Madura (Bangkalan) — LineString — belum pernah (tanpa pengawasan)
  ('[contoh] Alur Pelayaran Bangkalan (Madura)', 'UPT Pelabuhan', 'SDP',
   'Alur Pelayaran', 'Trase', 'Jawa Timur', 'Bangkalan', 'PMDN',
   '{"type":"LineString","coordinates":[[112.72,-7.02],[112.76,-7.06],[112.80,-7.10],[112.84,-7.14]]}'),
  -- 4) Probolinggo — Point — sudah (ada pengawasan 2026)
  ('[contoh] Titik Labuh Probolinggo', 'Koperasi Nelayan', 'SDK',
   'Titik Labuh', 'Titik', 'Jawa Timur', 'Probolinggo', 'PMDN',
   '{"type":"Point","coordinates":[113.22,-7.75]}'),
  -- 5) Situbondo — Polygon — belum pernah (tanpa pengawasan)
  ('[contoh] KKPRL Situbondo', 'PT Situbondo Mandiri', 'SDP',
   'Kawasan Konservasi', 'Kawasan', 'Jawa Timur', 'Situbondo', 'PMDN',
   '{"type":"Polygon","coordinates":[[[114.00,-7.68],[114.06,-7.68],[114.06,-7.74],[114.00,-7.74],[114.00,-7.68]]]}'),
  -- 6) Sumenep (Madura) — Polygon — belum (hanya ada pengawasan 2025)
  ('[contoh] KKPRL Sumenep (Madura)', 'PT Sumenep Bahari', 'SDK',
   'Kawasan Budidaya Laut', 'Kawasan', 'Jawa Timur', 'Sumenep', 'PMA',
   '{"type":"Polygon","coordinates":[[[113.82,-6.98],[113.88,-6.98],[113.88,-7.04],[113.82,-7.04],[113.82,-6.98]]]}');

-- Catatan pengawasan (STATUS dihitung otomatis oleh view)
INSERT INTO public.pengawasan (area_id, tahun, tanggal, petugas, catatan)
VALUES
  ((SELECT id FROM public.area WHERE nama = '[contoh] KKPRL Tambak Lorok (Lamongan)'), 2024, '2024-06-12', 'Petugas A', 'Pemantauan rutin: luas sesuai izin.'),
  ((SELECT id FROM public.area WHERE nama = '[contoh] KKPRL Tambak Lorok (Lamongan)'), 2025, '2025-07-03', 'Petugas A', 'Tidak ditemukan pelanggaran.'),
  ((SELECT id FROM public.area WHERE nama = '[contoh] KKPRL Tambak Lorok (Lamongan)'), 2026, '2026-05-20', 'Petugas B', 'Monitoring kualitas air normal.'),
  ((SELECT id FROM public.area WHERE nama = '[contoh] KKPRL Pantai Kenjeran (Surabaya)'), 2024, '2024-08-15', 'Petugas C', 'Keramba masih dalam batas.'),
  ((SELECT id FROM public.area WHERE nama = '[contoh] Titik Labuh Probolinggo'), 2026, '2026-03-10', 'Petugas D', 'Titik labuh aktif, aman.'),
  ((SELECT id FROM public.area WHERE nama = '[contoh] KKPRL Sumenep (Madura)'), 2025, '2025-09-01', 'Petugas E', 'Evaluasi tahunan selesai.');
