// =========================================================================
// js/util.js
// Kumpulan fungsi bantuan kecil yang dipakai bersama (escape HTML, status,
// format tanggal). Dibuat agar tidak ada teks dari database yang langsung
// disuntikkan ke HTML tanpa dibersihkan (cegah XSS).
// =========================================================================

// Escape karakter khusus HTML agar teks database aman ditampilkan.
export function escapeHtml(value) {
  if (value === null || value === undefined) return "";
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Metadata tiap status pengawasan: label, warna, simbol, dan penjelasan.
// Warna tidak menjadi satu-satunya pembeda (ada simbol + teks + garis putus-putus).
export function statusMeta(status) {
  switch (status) {
    case "sudah":
      return { label: "Sudah diawasi", color: "#2e9e5b", symbol: "✓", desc: "Ada catatan pengawasan pada tahun acuan." };
    case "belum":
      return { label: "Belum diawasi", color: "#d64545", symbol: "!", desc: "Pernah diawasi tahun sebelumnya, tapi belum tahun ini." };
    case "belum_pernah":
    default:
      return { label: "Belum pernah diawasi", color: "#7b8391", symbol: "–", desc: "Tidak ada catatan pengawasan sama sekali sampai tahun acuan." };
  }
}

// Format tanggal ISO (yyyy-mm-dd) menjadi "15 Agu 2024" dalam Bahasa Indonesia.
const BULAN = ["Jan","Feb","Mar","Apr","Mei","Jun","Jul","Agu","Sep","Okt","Nov","Des"];
export function formatTanggal(iso) {
  if (!iso) return "-";
  const d = new Date(iso);
  if (isNaN(d)) return String(iso);
  return `${d.getUTCDate()} ${BULAN[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

// Format tanggal/waktu lengkap untuk teks "Data per: ...".
export function formatWaktu(iso) {
  if (!iso) return "-";
  const d = new Date(iso);
  if (isNaN(d)) return String(iso);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getUTCDate()} ${BULAN[d.getUTCMonth()]} ${d.getUTCFullYear()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

// Hitung status dari nilai boolean view v_area_status.
//   sudah_diawasi  -> "sudah"
//   belum_pernah   -> "belum_pernah"
//   selain itu     -> "belum"
export function computeStatus(sudahDiawasi, belumPernah) {
  if (sudahDiawasi) return "sudah";
  if (belumPernah) return "belum_pernah";
  return "belum";
}

// Tangani error Supabase / jaringan menjadi pesan ramah pengguna.
export function friendlyError(err) {
  if (!err) return "Terjadi kesalahan pada server.";
  if (typeof err === "string") return err;
  if (err.message) return err.message;
  return "Terjadi kesalahan. Periksa koneksi internet Anda.";
}
