// =========================================================================
// js/export.js
// Ekspor hasil filter saat ini ke berkas CSV (dengan BOM agar Excel
// menampilkan karakter Indonesia dengan benar).
// =========================================================================

// Ubah satu nilai sel menjadi teks CSV yang aman (mengutip bila perlu).
function csvCell(value) {
  const s = (value === null || value === undefined) ? "" : String(value);
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

// Ekspor array area (sudah difilter) ke CSV.
//   areas       : array objek area
//   statusById  : Map id -> status
//   fileName    : nama berkas unduhan
export function exportCSV(areas, statusById, fileName = "peta-pengawasan.csv") {
  const headers = [
    "id", "nama", "pelaku_usaha", "bidang", "jenis", "kategori",
    "provinsi", "wilayah", "status_penanaman_modal", "status_pengawasan",
    "tipe_geom"
  ];

  const rows = areas.map((a) => [
    a.id,
    a.nama,
    a.pelaku_usaha,
    a.bidang,
    a.jenis,
    a.kategori,
    a.provinsi,
    a.wilayah,
    a.status_pm,
    statusById.get(a.id) || "belum_pernah",
    a.geom && a.geom.type ? a.geom.type : ""
  ]);

  const lines = [headers, ...rows].map((r) => r.map(csvCell).join(","));
  const csv = "﻿" + lines.join("\r\n"); // BOM + CRLF

  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
