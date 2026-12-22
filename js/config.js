// =========================================================================
// js/config.js
// Konfigurasi aplikasi Peta Pengawasan.
// ISI bagian SUPABASE_URL dan SUPABASE_ANON_KEY dengan data project Anda.
// JANGAN pernah memasukkan service_role key ke sini (berbahaya!).
// =========================================================================

// URL project Supabase, contoh: "https://xxxxxxxxx.supabase.co"
export const SUPABASE_URL = "https://cyrigtuwchwgniizuxdd.supabase.co";

// Anon/public key (aman untuk frontend). Ambil dari:
// Dashboard Supabase → Project Settings → API → "anon public".
export const SUPABASE_ANON_KEY = "sb_publishable_EmxxJIXNbzRtv2-rbGeDpg_MijXhSTr";

// Nama instansi untuk subjudul header (bebas diubah).
export const INSTANSI = "Kementerian Kelautan dan Perikanan";

// Versi cache service worker. Naikkan (mis. "v2") bila Anda mengubah aset
// agar pengguna mendapatkan berkas terbaru.
export const CACHE_VERSION = "v2";
