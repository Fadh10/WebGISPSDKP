# Peta Pengawasan — WebGIS KKPRL Pesisir Utara Jawa Timur & Madura

Aplikasi WebGIS progresif (PWA) untuk memantau status pengawasan area pemanfaatan
ruang laut (KKPRL) di pesisir utara Jawa Timur dan Madura. Dibangun dengan HTML,
CSS, dan JavaScript murni (vanilla, ES modules — **tanpa framework, tanpa build
step**), peta Leaflet, dan backend Supabase (Postgres + REST + Auth).

---

## 1. Ringkasan Arsitektur

- **Frontend**: HTML + CSS + JS vanilla (ES modules), tanpa build step, langsung di-unggah ke GitHub Pages (sub-path relatif).
- **Peta**: Leaflet 1.9 (CDN) + tile OpenStreetMap; warna status bukan satu-satunya pembeda (ada garis putus-putus + teks + legenda).
- **Backend**: Supabase Postgres dengan tabel `area` & `pengawasan`, view `v_area_status`, dan RLS (anon hanya baca; auth hanya tulis).
- **Auth**: Supabase Auth (email/password) untuk admin; session disimpan di perangkat.
- **PWA**: `manifest.json` + `sw.js` (cache-first app shell, network-only untuk supabase.co, stale-while-revalidate untuk tile OSM, toast "versi baru").
- **Offline**: data terakhir disimpan di `localStorage`; jika gagal memuat, tampil strip kuning "Offline · menampilkan data tersimpan terakhir".
- **Keamanan**: hanya `SUPABASE_ANON_KEY` di frontend; semua teks dari DB di-escape (cegah XSS); input admin divalidasi.

---

## 2. Struktur File

```
index.html            Halaman publik (peta, filter, ringkasan, daftar, detail)
admin.html            Halaman admin (login, form area, form pengawasan)
manifest.json         Manifest PWA
sw.js                 Service worker
css/style.css         Gaya (responsive, aksesibel, prefers-reduced-motion)
js/config.js          SUPABASE_URL & SUPABASE_ANON_KEY (DIISI ANDA)
js/util.js            escapeHtml, statusMeta, format tanggal, computeStatus
js/db.js              Semua query Supabase (select/insert/update/delete/auth)
js/map.js             Inisialisasi Leaflet, layer, popup, legenda, geolokasi, pratinjau
js/app.js             State, filter, ringkasan, daftar, render, offline, PWA (publik)
js/export.js          Ekspor CSV (hanya hasil filter)
js/admin.js           Login, kelola area, catat pengawasan (admin)
icons/icon.svg        Sumber ikon (SVG)
icons/icon-maskable.svg  Sumber ikon maskable (SVG)
icons/icon-192.png    Ikon 192 px (sudah digenerate)
icons/icon-512.png    Ikon 512 px (sudah digenerate)
icons/icon-maskable.png Ikon maskable 512 px (sudah digenerate)
sql/schema.sql        Skema, view, RLS, dan 6 baris data contoh
```

---

## 3. Panduan Setup & Deploy

### A. Buat project Supabase
1. Buka https://supabase.com → **New project**.
2. Catat **Project URL** dan **anon public key** (Project Settings → API).

### B. Jalankan SQL
1. Di dashboard Supabase buka **SQL Editor → New query**.
2. Salin seluruh isi `sql/schema.sql`, lalu **Run**.
   - Membuat tabel `area` & `pengawasan`, view `v_area_status`, trigger `updated_at`,
     kebijakan RLS, dan 6 baris data contoh (berlabel `[contoh]`).

### C. Buat user admin
1. Di dashboard Supabase buka **Authentication → Users → Add user**.
2. Isi email & kata sandi, centang **"Auto Confirm User"** (atau konfirmasi lewat email).
3. User ini yang dipakai login di `admin.html`.

### D. Isi konfigurasi
Buka `js/config.js` dan ubah:
```js
export const SUPABASE_URL = "https://XXXXXXX.supabase.co";
export const SUPABASE_ANON_KEY = "PUBLIC-ANON-KEY";
export const INSTANSI = "Nama Instansi Anda";
```
> Jangan sekali-kali memasukkan **service_role key** ke file ini.

### E. Push ke GitHub
```bash
git add .
git commit -m "Peta Pengawasan: aplikasi WebGIS KKPRL"
git push origin main
```

### F. Aktifkan GitHub Pages
1. Repository → **Settings → Pages**.
2. Source: **Deploy from a branch** → pilih `main` (atau branch tempat Anda push) dan folder `/ (root)`.
3. Setelah beberapa menit, aplikasi tersedia di  
   `https://<USERNAME>.github.io/<NAMA-REPO>/`.

### G. Uji instalasi PWA di HP (Chrome/Edge Android)
1. Buka URL GitHub Pages di HP.
2. Menu browser → **"Install app" / "Pasang aplikasi"** (atau tekan tombol **Pasang aplikasi** di header).
3. Aplikasi muncul di layar utama dan bisa dibuka layar penuh (standalone).

### H. Cara menambah data lewat halaman admin
1. Buka `https://<USERNAME>.github.io/<NAMA-REPO>/admin.html`.
2. Login dengan user admin.
3. **Tambah area**: isi **Bujur (X)** & **Lintang (Y)** (format titik koordinat,
   mis. `112.7500` / `-7.2000`) → pratinjau muncul di peta kecil → **Simpan area**.
   *GeoJSON (Polygon/LineString) tetap tersedia di bagian "GeoJSON lanjutan".*
4. **Import Excel**: klik **Unduh template** → isi kolom `bujur` & `lintang` di Excel
   → unggah kembali → tinjau pratinjau (hijau/merah) → **Simpan baris terpilih**.
5. **Catat pengawasan**: pilih area, tahun, tanggal, petugas, catatan → **Simpan pengawasan**
   (atau **Import Excel pengawasan** di kartu yang sama: `nama_area`, `tahun`,
   `tanggal`, `petugas`, `catatan` — area harus sudah terdaftar).
   (satu area hanya boleh satu catatan per tahun; duplikat akan diberi peringatan).
6. **Edit/Hapus**: lewat daftar area (hapus meminta konfirmasi).

---

## 4. Konversi Ikon SVG → PNG

Ikon PNG sudah disertakan, tetapi bila Anda mengubah `icons/icon.svg`, hasilkan ulang PNG:

```bash
# ImageMagick
convert -background none icons/icon.svg -resize 192x192 icons/icon-192.png
convert -background none icons/icon.svg -resize 512x512 icons/icon-512.png
convert -background "#102b46" icons/icon-maskable.svg -resize 512x512 icons/icon-maskable.png
```
Atau gunakan Inkscape / CloudConvert / Figma export. Pastikan `icon-192.png`,
`icon-512.png`, dan `icon-maskable.png` ada (manifest mereferensikannya).

---

## 5. Catatan Penting

- **Path relatif**: semua aset memakai `./...` agar cocok dengan sub-path GitHub Pages.
- **Tanpa routing path**: navigasi memakai tab/hash, bukan `/route`.
- **RLS**: pengguna anon **tidak bisa** menambah/mengubah/menghapus data (dijamin
  kebijakan `auth.role() = 'authenticated'`).
- **Offline**: buka sekali saat online agar library & data sempat di-cache, lalu
  aplikasi tetap bisa dibuka dalam mode pesawat.

---

## 6. Daftar Periksa Pengujian Manual

Lihat file ini di bagian bawah repositori / pesan asisten untuk 12+ butir uji,
termasuk mode offline dan uji RLS (anon tidak bisa menulis).
