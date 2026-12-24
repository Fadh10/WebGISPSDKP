// =========================================================================
// js/admin.js
// Pengontrol halaman admin (admin.html): login, kelola area (tambah/edit/
// hapus + unggah GeoJSON), catat pengawasan, dan daftar area.
// Semua tulisan hanya boleh dilakukan oleh pengguna terautentikasi
// (dijamin RLS di database).
// =========================================================================

import * as db from "./db.js?v=8";
import * as map from "./map.js?v=8";
import { escapeHtml, friendlyError } from "./util.js?v=8";

const $ = (id) => document.getElementById(id);
let areas = [];          // daftar area (cache lokal admin)
let editingId = null;    // id area yang sedang diedit (null = tambah baru)
let miniMapInited = false;

document.addEventListener("DOMContentLoaded", init);

function init() {
  wireLogin();
  wireAreaForm();
  wireImport();
  wirePengawasanForm();
  wirePengImport();

  // Cek sesi yang sudah ada ( mis. setelah refresh )
  db.getSession().then((session) => {
    if (session) enterAdmin();
    else showLogin();
  });

  // Reaksi terhadap perubahan auth (login/logout di tab lain, dll.)
  db.onAuthChange((event, session) => {
    if (event === "SIGNED_IN" && session) enterAdmin();
    if (event === "SIGNED_OUT") showLogin();
  });
}

// -------------------------------------------------------------------------
// LOGIN / LOGOUT
// -------------------------------------------------------------------------
function wireLogin() {
  $("login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = $("login-email").value.trim();
    const password = $("login-password").value;
    setMsg("login-error", "");
    try {
      await db.signIn(email, password);   // berhasil -> onAuthChange memanggil enterAdmin
    } catch (err) {
      setMsg("login-error", "Login gagal: " + friendlyError(err));
    }
  });
  $("btn-logout").addEventListener("click", async () => {
    try { await db.signOut(); } catch (err) { alert(friendlyError(err)); }
  });
}

function showLogin() {
  $("login-view").hidden = false;
  $("admin-view").hidden = true;
}
function enterAdmin() {
  $("login-view").hidden = true;
  $("admin-view").hidden = false;
  if (!miniMapInited) {
    map.initMiniMap("map-preview");
    miniMapInited = true;
  }
  fillYearOptions();
  loadAreas();
  resetAreaForm();
}

// -------------------------------------------------------------------------
// KELOLA AREA
// -------------------------------------------------------------------------
function wireAreaForm() {
  // Unggah file GeoJSON -> parse -> pratinjau
  $("a-file").addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const geom = parseGeoJSON(reader.result);
        const v = validateGeometry(geom);
        if (!v.ok) { setMsg("area-msg", "GeoJSON tidak valid: " + v.error, true); return; }
        $("a-geo").value = JSON.stringify(geom, null, 2);
        map.showPreview(geom);
        setMsg("area-msg", "Geometri valid (" + geom.type + "). Pratinjau ditampilkan di peta.", false);
      } catch (err) {
        setMsg("area-msg", "Gagal membaca file: " + friendlyError(err), true);
      }
    };
    reader.readAsText(file);
  });

  // Jika mengetik manual di textarea, perbarui pratinjau
  $("a-geo").addEventListener("input", () => {
    try {
      const geom = JSON.parse($("a-geo").value);
      const v = validateGeometry(geom);
      if (v.ok) { map.showPreview(geom); setMsg("area-msg", "", false); }
    } catch (e) { /* belum JSON valid */ }
  });

  // Bujur (X) & Lintang (Y) -> pratinjau titik secara langsung
  const updatePointPreview = () => {
    const lon = parseCoord($("a-bujur").value);
    const lat = parseCoord($("a-lintang").value);
    if (lon !== null && lat !== null &&
        lon >= -180 && lon <= 180 && lat >= -90 && lat <= 90) {
      map.showPreview({ type: "Point", coordinates: [lon, lat] });
      setMsg("area-msg", "", false);
    }
  };
  $("a-bujur").addEventListener("input", updatePointPreview);
  $("a-lintang").addEventListener("input", updatePointPreview);

  $("area-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    setMsg("area-msg", "");
    // Validasi input
    const nama = $("a-nama").value.trim();
    const bidang = $("a-bidang").value;
    if (!nama) { setMsg("area-msg", "Nama area wajib diisi.", true); return; }
    if (!["SDK", "SDP"].includes(bidang)) { setMsg("area-msg", "Pilih bidang SDK atau SDP.", true); return; }
    // Geometri: utamakan Bujur (X) & Lintang (Y) -> Point;
    // GeoJSON pada bagian lanjutan tetap didukung (Polygon/LineString).
    const bujurRaw = $("a-bujur").value.trim();
    const lintangRaw = $("a-lintang").value.trim();
    let geom = null;
    if (bujurRaw || lintangRaw) {
      if (!bujurRaw || !lintangRaw) {
        setMsg("area-msg", "Bujur (X) dan Lintang (Y) harus diisi bersamaan.", true); return;
      }
      let lon = parseCoord(bujurRaw);
      let lat = parseCoord(lintangRaw);
      if (lon !== null && lat !== null &&
          Math.abs(lat) > 90 && Math.abs(lat) <= 180 && Math.abs(lon) <= 90) {
        const tmp = lon; lon = lat; lat = tmp;   // kolom tertukar -> tukar otomatis
      }
      if (lon === null || lon < -180 || lon > 180) {
        setMsg("area-msg", 'Bujur (X) "' + bujurRaw + '" tidak valid — harus angka antara -180 dan 180 (pakai titik, mis. 112.75).', true); return;
      }
      if (lat === null || lat < -90 || lat > 90) {
        setMsg("area-msg", 'Lintang (Y) "' + lintangRaw + '" tidak valid — harus angka antara -90 dan 90. Periksa: kolom tertukar? pemisah desimal salah (titik, mis. -7.20)? sel jadi tanggal?', true); return;
      }
      geom = { type: "Point", coordinates: [lon, lat] };
    } else {
      const geoText = $("a-geo").value.trim();
      if (!geoText) {
        setMsg("area-msg", "Isi Bujur (X) & Lintang (Y), atau GeoJSON pada bagian lanjutan.", true); return;
      }
      try { geom = parseGeoJSON(geoText); }
      catch (e) { setMsg("area-msg", "GeoJSON tidak valid.", true); return; }
      const v = validateGeometry(geom);
      if (!v.ok) { setMsg("area-msg", "Geometri tidak valid: " + v.error, true); return; }
    }

    const payload = {
      nama,
      pelaku_usaha: $("a-pelaku").value.trim() || null,
      bidang,
      jenis: $("a-jenis").value.trim() || null,
      kategori: $("a-kategori").value.trim() || null,
      provinsi: $("a-provinsi").value.trim() || null,
      wilayah: $("a-wilayah").value.trim() || null,
      status_pm: $("a-statuspm").value.trim() || null,
      geom
    };
    if (editingId !== null) payload.id = editingId;

    try {
      await db.upsertArea(payload);
      setMsg("area-msg", editingId !== null ? "Area diperbarui." : "Area ditambahkan.", false);
      resetAreaForm();
      await loadAreas();
    } catch (err) {
      setMsg("area-msg", "Gagal menyimpan: " + friendlyError(err), true);
    }
  });

  $("btn-cancel-area").addEventListener("click", resetAreaForm);
}

// Ambil & tampilkan daftar area
async function loadAreas() {
  try {
    areas = await db.getAreas();
    renderAreaList();
    fillAreaSelect();
  } catch (err) {
    alert("Gagal memuat area: " + friendlyError(err));
  }
}

function renderAreaList() {
  const ul = $("area-list");
  ul.innerHTML = "";
  if (!areas.length) {
    ul.innerHTML = '<li class="empty">Belum ada area. Tambahkan lewat form di atas.</li>';
    return;
  }
  for (const a of areas) {
    const li = document.createElement("li");
    li.className = "admin-row";
    li.innerHTML =
      '<span class="admin-row-name">' + escapeHtml(a.nama) + "</span>" +
      '<span class="admin-row-sub">' + escapeHtml(a.bidang) + " · " + escapeHtml(a.wilayah || "-") + "</span>";
    const edit = document.createElement("button");
    edit.className = "btn btn-sm";
    edit.textContent = "Edit";
    edit.addEventListener("click", () => editArea(a));
    const del = document.createElement("button");
    del.className = "btn btn-sm btn-danger";
    del.textContent = "Hapus";
    del.addEventListener("click", () => removeArea(a));
    const actions = document.createElement("span");
    actions.className = "admin-row-actions";
    actions.append(edit, del);
    li.append(actions);
    ul.appendChild(li);
  }
}

function fillAreaSelect() {
  const sel = $("p-area");
  const current = sel.value;
  sel.innerHTML = areas.map((a) =>
    '<option value="' + a.id + '">' + escapeHtml(a.nama) + "</option>").join("");
  if ([...sel.options].some((o) => o.value === current)) sel.value = current;
}

function editArea(a) {
  editingId = a.id;
  $("a-id").value = a.id;
  $("a-nama").value = a.nama || "";
  $("a-pelaku").value = a.pelaku_usaha || "";
  $("a-bidang").value = a.bidang || "SDK";
  $("a-jenis").value = a.jenis || "";
  $("a-kategori").value = a.kategori || "";
  $("a-provinsi").value = a.provinsi || "";
  $("a-wilayah").value = a.wilayah || "";
  $("a-statuspm").value = a.status_pm || "";
  // Isi Bujur/Lintang untuk Point; untuk Polygon/LineString isi GeoJSON
  if (a.geom && a.geom.type === "Point") {
    $("a-bujur").value = a.geom.coordinates[0];
    $("a-lintang").value = a.geom.coordinates[1];
    $("a-geo").value = "";
  } else {
    $("a-bujur").value = "";
    $("a-lintang").value = "";
    $("a-geo").value = JSON.stringify(a.geom, null, 2);
  }
  map.showPreview(a.geom);
  setMsg("area-msg", "Mode edit: " + a.nama, false);
  $("area-form").scrollIntoView({ behavior: "smooth", block: "start" });
}

function removeArea(a) {
  if (!confirm('Hapus area "' + a.nama + '" beserta catatan pengawasannya?')) return;
  (async () => {
    try {
      await db.deleteArea(a.id);
      if (editingId === a.id) resetAreaForm();
      await loadAreas();
    } catch (err) {
      alert("Gagal menghapus: " + friendlyError(err));
    }
  })();
}

function resetAreaForm() {
  editingId = null;
  $("a-id").value = "";
  $("area-form").reset();
  $("a-bujur").value = "";
  $("a-lintang").value = "";
  $("a-geo").value = "";
  const adv = document.querySelector("details.advanced");
  if (adv) adv.open = false;
  map.showPreview(null);
  setMsg("area-msg", "");
}

// -------------------------------------------------------------------------
// IMPORT EXCEL (.xlsx)
// -------------------------------------------------------------------------
let importRows = [];   // hasil parse & validasi: {no, data, geom, errors, warnings, ok}

function wireImport() {
  $("btn-template").addEventListener("click", downloadTemplate);
  $("x-file").addEventListener("change", handleXlsxFile);
  $("btn-x-save").addEventListener("click", saveImportRows);
  $("btn-x-cancel").addEventListener("click", resetImport);
  $("x-all").addEventListener("change", (e) => {
    document.querySelectorAll("#x-tbody input[type=checkbox]").forEach((cb) => {
      if (!cb.disabled) cb.checked = e.target.checked;
    });
  });
}

// Unduh template .xlsx berisi header kolom + satu baris contoh.
function downloadTemplate() {
  if (typeof XLSX === "undefined") {
    setMsg("x-msg", "Library Excel (XLSX) belum termuat — periksa koneksi internet.", true);
    return;
  }
  const header = ["nama", "pelaku_usaha", "bidang", "jenis", "kategori",
                  "provinsi", "wilayah", "status_pm", "bujur", "lintang"];
  const sample = [
    "[contoh] KKPRL Contoh (Lamongan)", "PT Contoh Bahari", "SDK",
    "Kawasan Budidaya Laut", "Kawasan", "Jawa Timur", "Lamongan", "PMDN",
    "112.4000", "-6.9200"
  ];
  const ws = XLSX.utils.aoa_to_sheet([header, sample]);
  ws["!cols"] = [
    { wch: 42 }, { wch: 22 }, { wch: 8 }, { wch: 26 }, { wch: 14 },
    { wch: 14 }, { wch: 16 }, { wch: 14 }, { wch: 14 }, { wch: 14 }
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Area");
  XLSX.writeFile(wb, "template-import-area.xlsx");
  setMsg("x-msg", "Template diunduh. Isi datanya (geom = GeoJSON sebagai teks), lalu unggah kembali.", false);
}

// Baca file Excel -> parse sheet pertama -> validasi -> pratinjau.
function handleXlsxFile(e) {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  if (typeof XLSX === "undefined") {
    setMsg("x-msg", "Library Excel (XLSX) belum termuat — periksa koneksi internet.", true);
    return;
  }
  setMsg("x-msg", "Membaca " + file.name + "…", false);
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const wb = XLSX.read(reader.result, { type: "array" });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const raw = XLSX.utils.sheet_to_json(ws, { defval: "", raw: false });
      if (!raw.length) { setMsg("x-msg", "File tidak berisi baris data.", true); return; }
      buildImportRows(raw);
    } catch (err) {
      setMsg("x-msg", "Gagal membaca file Excel: " + friendlyError(err), true);
    }
  };
  reader.readAsArrayBuffer(file);
}

// Pemetaan header (tanpa spasi/huruf besar) ke kolom database.
const IMPORT_FIELD_BY_KEY = {
  nama: "nama", namaarea: "nama", namawilayah: "nama",
  pelakuusaha: "pelaku_usaha", pelakubisnis: "pelaku_usaha",
  bidang: "bidang", jenis: "jenis", kategori: "kategori",
  provinsi: "provinsi", wilayah: "wilayah",
  statuspm: "status_pm", statuspenanamanmodal: "status_pm",
  // Bujur (X) = longitude, Lintang (Y) = latitude — format utama
  bujur: "bujur", bujurx: "bujur", x: "bujur", longitude: "bujur", lon: "bujur",
  lintang: "lintang", lintangy: "lintang", y: "lintang", latitude: "lintang", lat: "lintang",
  // Kompatibilitas: kolom GeoJSON lama (opsional)
  geom: "geom", geojson: "geom", geometri: "geom", geometry: "geom"
};

function normImportKey(k) {
  return String(k).toLowerCase().replace(/[^a-z0-9]/g, "");
}

function mapImportRow(raw) {
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    const f = IMPORT_FIELD_BY_KEY[normImportKey(k)];
    if (f) out[f] = v;
  }
  return out;
}

function buildImportRows(raw) {
  const existingNames = new Set(areas.map((a) => String(a.nama).toLowerCase()));
  const seen = new Set();
  importRows = raw.map((r, i) => validateImportRow(mapImportRow(r), i, seen, existingNames));
  renderImportPreview();
}

function validateImportRow(m, index, seenNames, existingNames) {
  const errors = [];
  const warnings = [];

  const nama = String(m.nama || "").trim();
  if (!nama) errors.push("nama wajib diisi");
  else {
    const key = nama.toLowerCase();
    if (seenNames.has(key)) errors.push("nama duplikat di dalam file");
    else seenNames.add(key);
    if (existingNames.has(key)) warnings.push("nama sudah ada di database");
  }

  const bidang = String(m.bidang || "").trim().toUpperCase();
  if (bidang !== "SDK" && bidang !== "SDP") errors.push("bidang harus SDK/SDP");

  let geom = null;
  const bujurRaw = m.bujur != null ? String(m.bujur).trim() : "";
  const lintangRaw = m.lintang != null ? String(m.lintang).trim() : "";
  const geomText = String(m.geom || "").trim();
  if (bujurRaw || lintangRaw) {
    // Format utama: Bujur (X) & Lintang (Y) -> Point
    if (!bujurRaw || !lintangRaw) {
      errors.push("bujur (X) & lintang (Y) harus diisi bersamaan");
    } else {
      let lon = parseCoord(bujurRaw);
      let lat = parseCoord(lintangRaw);
      // Deteksi kolom tertukar: lintang mustahil >90 tapi masih rentang bujur
      let swapped = false;
      if (lon !== null && lat !== null &&
          Math.abs(lat) > 90 && Math.abs(lat) <= 180 && Math.abs(lon) <= 90) {
        const tmp = lon; lon = lat; lat = tmp; swapped = true;
      }
      if (lon === null || lon < -180 || lon > 180) {
        errors.push('bujur (X) "' + bujurRaw + '" tidak valid — harus angka -180 s.d. 180 (pakai titik, mis. 112.75)');
      } else if (lat === null || lat < -90 || lat > 90) {
        let hint = "harus angka -90 s.d. 90";
        if (lat !== null && Math.abs(lat) > 90) {
          hint += (Math.abs(lat) <= 180 && Math.abs(lon) <= 90)
            ? " — kemungkinan kolom bujur & lintang tertukar"
            : " — periksa pemisah desimal (titik, mis. -7.20) & pastikan sel berisi angka, bukan tanggal/teks";
        } else {
          hint += " — periksa isi sel: harus angka (bukan teks atau tanggal)";
        }
        errors.push('lintang (Y) "' + lintangRaw + '" ' + hint);
      } else {
        if (swapped) warnings.push("kolom bujur & lintang tertukar — sudah ditukar otomatis");
        geom = { type: "Point", coordinates: [lon, lat] };
      }
    }
  } else if (geomText) {
    // Kompatibilitas: kolom geom GeoJSON lama (opsional)
    try {
      const parsed = parseGeoJSON(geomText);
      const v = validateGeometry(parsed);
      if (!v.ok) errors.push("geom: " + v.error);
      else geom = parsed;
    } catch (err) {
      errors.push("geom bukan JSON valid");
    }
  } else {
    errors.push("bujur (X) & lintang (Y) wajib diisi");
  }

  return {
    no: index + 1,
    data: {
      nama,
      pelaku_usaha: String(m.pelaku_usaha || "").trim() || null,
      bidang,
      jenis: String(m.jenis || "").trim() || null,
      kategori: String(m.kategori || "").trim() || null,
      provinsi: String(m.provinsi || "").trim() || null,
      wilayah: String(m.wilayah || "").trim() || null,
      status_pm: String(m.status_pm || "").trim() || null
    },
    geom,
    errors,
    warnings,
    ok: errors.length === 0
  };
}

function renderImportPreview() {
  const tbody = $("x-tbody");
  tbody.innerHTML = importRows.map((r) => {
    const status = r.ok
      ? '<span class="ok-text">✔ Valid</span>' +
        (r.warnings.length ? ' <span class="warn-text">⚠ ' + escapeHtml(r.warnings.join("; ")) + "</span>" : "")
      : '<span class="error-text">✘ ' + escapeHtml(r.errors.join("; ")) + "</span>";
    return '<tr class="' + (r.ok ? "row-ok" : "row-error") + '">' +
      '<td><input type="checkbox" data-no="' + r.no + '"' + (r.ok ? " checked" : " disabled") +
        ' aria-label="Pilih baris ' + r.no + '"></td>' +
      "<td>" + r.no + "</td>" +
      "<td>" + escapeHtml(r.data.nama || "(kosong)") + "</td>" +
      "<td>" + escapeHtml(r.data.bidang || "-") + "</td>" +
      "<td>" + escapeHtml(r.data.wilayah || "-") + "</td>" +
      "<td>" + escapeHtml(r.geom
        ? (r.geom.type === "Point"
            ? "Point (" + r.geom.coordinates.join(", ") + ")"
            : r.geom.type)
        : "-") + "</td>" +
      "<td>" + status + "</td></tr>";
  }).join("");

  const okCount = importRows.filter((r) => r.ok).length;
  $("x-count").textContent = okCount + " baris valid · " + (importRows.length - okCount) + " baris gagal";
  $("x-preview-wrap").hidden = false;
  setMsg("x-msg", "Terbaca " + importRows.length + " baris. Tinjau pratinjau, lalu tekan Simpan baris terpilih.", false);
}

// Simpan baris terpilih (valid) satu per satu ke tabel area.
async function saveImportRows() {
  const checked = [...document.querySelectorAll("#x-tbody input[type=checkbox]:checked")]
    .map((cb) => parseInt(cb.dataset.no, 10));
  if (!checked.length) { setMsg("x-msg", "Tidak ada baris yang dipilih.", true); return; }

  const btn = $("btn-x-save");
  btn.disabled = true;
  let saved = 0;
  const fails = [];
  try {
    for (let i = 0; i < checked.length; i++) {
      const row = importRows.find((r) => r.no === checked[i]);
      if (!row || !row.ok) continue;
      setMsg("x-msg", "Menyimpan baris " + row.no + "… (" + (i + 1) + "/" + checked.length + ")", false);
      try {
        await db.upsertArea({ ...row.data, geom: row.geom });
        saved++;
      } catch (err) {
        fails.push("baris " + row.no + ": " + friendlyError(err));
      }
    }
    const summary = "Selesai. Berhasil menyimpan " + saved + " baris." +
      (fails.length ? " Gagal " + fails.length + " — " + fails.join(" | ") : "");
    const hasError = fails.length > 0 && saved === 0;
    resetImport();
    setMsg("x-msg", summary, hasError);
    if (saved > 0) await loadAreas();
  } finally {
    btn.disabled = false;
  }
}

function resetImport() {
  importRows = [];
  $("x-file").value = "";
  $("x-all").checked = true;
  $("x-tbody").innerHTML = "";
  $("x-preview-wrap").hidden = true;
  setMsg("x-msg", "");
}

// -------------------------------------------------------------------------
// CATAT PENGAWASAN
// -------------------------------------------------------------------------
function wirePengawasanForm() {
  $("pengawasan-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    setMsg("pengawasan-msg", "");
    const areaId = parseInt($("p-area").value, 10);
    const tahun = parseInt($("p-tahun").value, 10);
    if (!areaId) { setMsg("pengawasan-msg", "Pilih area terlebih dahulu.", true); return; }

    // Cegah duplikat (satu catatan per area per tahun)
    const existing = areas.find((a) => a.id === areaId);
    try {
      const recs = await db.getPengawasanByArea(areaId);
      if (recs.some((r) => r.tahun === tahun)) {
        setMsg("pengawasan-msg",
          "Area ini sudah punya catatan untuk tahun " + tahun + ". Hapus catatan lama di tabel pengawasan bila ingin mengganti.",
          true);
        return;
      }
    } catch (err) { /* lanjut saja */ }

    const payload = {
      area_id: areaId,
      tahun,
      tanggal: $("p-tanggal").value || null,
      petugas: $("p-petugas").value.trim() || null,
      catatan: $("p-catatan").value.trim() || null
    };
    try {
      await db.upsertPengawasan(payload);
      setMsg("pengawasan-msg", "Catatan pengawasan " + tahun + " disimpan.", false);
      $("pengawasan-form").reset();
      fillYearOptions();
    } catch (err) {
      setMsg("pengawasan-msg", "Gagal menyimpan: " + friendlyError(err), true);
    }
  });
}

function fillYearOptions() {
  const sel = $("p-tahun");
  const y = new Date().getFullYear();
  sel.innerHTML = [y, y - 1, y - 2].map((yy) => '<option value="' + yy + '">' + yy + "</option>").join("");
}

// -------------------------------------------------------------------------
// IMPORT EXCEL PENGAWASAN (.xlsx)
// -------------------------------------------------------------------------
let pengImportRows = [];   // {no, areaId, areaNama, tahun, tanggal, petugas, catatan, errors, ok}

function wirePengImport() {
  $("px-template").addEventListener("click", downloadPengTemplate);
  $("px-file").addEventListener("change", handlePengXlsxFile);
  $("px-save").addEventListener("click", savePengImportRows);
  $("px-cancel").addEventListener("click", resetPengImport);
  $("px-all").addEventListener("change", (e) => {
    document.querySelectorAll("#px-tbody input[type=checkbox]").forEach((cb) => {
      if (!cb.disabled) cb.checked = e.target.checked;
    });
  });
}

// Template .xlsx: nama_area, tahun, tanggal, petugas, catatan.
function downloadPengTemplate() {
  if (typeof XLSX === "undefined") {
    setMsg("px-msg", "Library Excel (XLSX) belum termuat — periksa koneksi internet.", true);
    return;
  }
  const header = ["nama_area", "tahun", "tanggal", "petugas", "catatan"];
  const sample = [
    "[contoh] KKPRL Tambak Lorok (Lamongan)", 2026, "2026-05-20",
    "Petugas A", "Pemantauan rutin: luas sesuai izin."
  ];
  const ws = XLSX.utils.aoa_to_sheet([header, sample]);
  ws["!cols"] = [{ wch: 44 }, { wch: 8 }, { wch: 14 }, { wch: 16 }, { wch: 50 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Pengawasan");
  XLSX.writeFile(wb, "template-import-pengawasan.xlsx");
  setMsg("px-msg", "Template pengawasan diunduh. Isi lalu unggah kembali.", false);
}

const PENG_FIELD_BY_KEY = {
  namaarea: "nama_area", nama: "nama_area", area: "nama_area", lokasi: "nama_area",
  tahun: "tahun", year: "tahun",
  tanggal: "tanggal", tgl: "tanggal", date: "tanggal",
  petugas: "petugas", officer: "petugas",
  catatan: "catatan", keterangan: "catatan", note: "catatan", notes: "catatan"
};

function handlePengXlsxFile(e) {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  if (typeof XLSX === "undefined") {
    setMsg("px-msg", "Library Excel (XLSX) belum termuat — periksa koneksi internet.", true);
    return;
  }
  setMsg("px-msg", "Membaca " + file.name + "…", false);
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const wb = XLSX.read(reader.result, { type: "array" });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const raw = XLSX.utils.sheet_to_json(ws, { defval: "", raw: false });
      if (!raw.length) { setMsg("px-msg", "File tidak berisi baris data.", true); return; }
      await buildPengImportRows(raw);
    } catch (err) {
      setMsg("px-msg", "Gagal membaca file Excel: " + friendlyError(err), true);
    }
  };
  reader.readAsArrayBuffer(file);
}

// Parse tanggal fleksibel -> ISO (YYYY-MM-DD), "" bila kosong, false bila invalid.
function parseTanggalExcel(v) {
  const s = String(v == null ? "" : v).trim();
  if (!s) return "";
  const pad = (n) => String(n).padStart(2, "0");
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);            // YYYY-MM-DD
  if (m) return m[1] + "-" + pad(m[2]) + "-" + pad(m[3]);
  m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);    // DD/MM/YYYY (atau DD-MM-YYYY)
  if (m) return m[3] + "-" + pad(m[2]) + "-" + pad(m[1]);
  if (/^\d{5}$/.test(s)) {                                     // nomor seri Excel
    const d = new Date(Date.UTC(1899, 11, 30) + parseInt(s, 10) * 86400000);
    return isNaN(d.getTime()) ? false : d.toISOString().slice(0, 10);
  }
  return false;
}

async function buildPengImportRows(raw) {
  if (!areas.length) {
    setMsg("px-msg", "Belum ada area — tambah area dulu sebelum import pengawasan.", true);
    return;
  }
  let existingKeys;
  try {
    const peng = await db.getPengawasan();
    existingKeys = new Set(peng.map((r) => r.area_id + "|" + r.tahun));
  } catch (err) {
    setMsg("px-msg", "Gagal memeriksa data pengawasan: " + friendlyError(err), true);
    return;
  }
  const areaByName = new Map(areas.map((a) => [String(a.nama).toLowerCase(), a]));
  const seenKeys = new Set();
  pengImportRows = raw.map((r, i) => validatePengImportRow(mapPengRow(r), i, seenKeys, existingKeys, areaByName));
  renderPengImportPreview();
}

function mapPengRow(raw) {
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    const f = PENG_FIELD_BY_KEY[normImportKey(k)];
    if (f) out[f] = v;
  }
  return out;
}

function validatePengImportRow(m, index, seenKeys, existingKeys, areaByName) {
  const errors = [];

  const areaNama = String(m.nama_area || "").trim();
  let areaId = null;
  if (!areaNama) {
    errors.push("nama_area wajib diisi");
  } else {
    const hit = areaByName.get(areaNama.toLowerCase());
    if (!hit) errors.push("area \"" + areaNama + "\" tidak ditemukan di daftar area");
    else areaId = hit.id;
  }

  const tahunText = String(m.tahun == null ? "" : m.tahun).trim();
  let tahun = null;
  if (!tahunText) {
    errors.push("tahun wajib diisi");
  } else {
    const y = Number(tahunText);
    if (!Number.isInteger(y) || y < 1900 || y > 2100) errors.push("tahun harus angka bulat 1900–2100");
    else tahun = y;
  }

  const tanggal = parseTanggalExcel(m.tanggal);
  if (tanggal === false) errors.push("tanggal tidak valid (pakai YYYY-MM-DD atau DD/MM/YYYY)");

  if (areaId !== null && tahun !== null) {
    const key = areaId + "|" + tahun;
    if (seenKeys.has(key)) errors.push("duplikat di dalam file (area + tahun sama)");
    else seenKeys.add(key);
    if (existingKeys.has(key)) errors.push("sudah ada catatan pengawasan tahun " + tahun + " untuk area ini");
  }

  return {
    no: index + 1,
    areaId,
    areaNama: areaNama || "(kosong)",
    tahun,
    tanggal,
    petugas: String(m.petugas || "").trim() || null,
    catatan: String(m.catatan || "").trim() || null,
    errors,
    ok: errors.length === 0
  };
}

function renderPengImportPreview() {
  const tbody = $("px-tbody");
  tbody.innerHTML = pengImportRows.map((r) => {
    const status = r.ok
      ? '<span class="ok-text">✔ Valid</span>'
      : '<span class="error-text">✘ ' + escapeHtml(r.errors.join("; ")) + "</span>";
    return '<tr class="' + (r.ok ? "row-ok" : "row-error") + '">' +
      '<td><input type="checkbox" data-no="' + r.no + '"' + (r.ok ? " checked" : " disabled") +
        ' aria-label="Pilih baris ' + r.no + '"></td>' +
      "<td>" + r.no + "</td>" +
      "<td>" + escapeHtml(r.areaNama) + "</td>" +
      "<td>" + escapeHtml(r.tahun != null ? String(r.tahun) : "-") + "</td>" +
      "<td>" + escapeHtml(r.tanggal || "-") + "</td>" +
      "<td>" + escapeHtml(r.petugas || "-") + "</td>" +
      "<td>" + status + "</td></tr>";
  }).join("");

  const okCount = pengImportRows.filter((r) => r.ok).length;
  $("px-count").textContent = okCount + " baris valid · " + (pengImportRows.length - okCount) + " baris gagal";
  $("px-preview-wrap").hidden = false;
  setMsg("px-msg", "Terbaca " + pengImportRows.length + " baris. Tinjau pratinjau, lalu tekan Simpan baris terpilih.", false);
}

async function savePengImportRows() {
  const checked = [...document.querySelectorAll("#px-tbody input[type=checkbox]:checked")]
    .map((cb) => parseInt(cb.dataset.no, 10));
  if (!checked.length) { setMsg("px-msg", "Tidak ada baris yang dipilih.", true); return; }

  const btn = $("px-save");
  btn.disabled = true;
  let saved = 0;
  const fails = [];
  try {
    for (let i = 0; i < checked.length; i++) {
      const row = pengImportRows.find((r) => r.no === checked[i]);
      if (!row || !row.ok) continue;
      setMsg("px-msg", "Menyimpan baris " + row.no + "… (" + (i + 1) + "/" + checked.length + ")", false);
      try {
        await db.upsertPengawasan({
          area_id: row.areaId,
          tahun: row.tahun,
          tanggal: row.tanggal || null,
          petugas: row.petugas,
          catatan: row.catatan
        });
        saved++;
      } catch (err) {
        fails.push("baris " + row.no + ": " + friendlyError(err));
      }
    }
    const summary = "Selesai. Berhasil menyimpan " + saved + " catatan." +
      (fails.length ? " Gagal " + fails.length + " — " + fails.join(" | ") : "");
    const hasError = fails.length > 0 && saved === 0;
    resetPengImport();
    setMsg("px-msg", summary, hasError);
  } finally {
    btn.disabled = false;
  }
}

function resetPengImport() {
  pengImportRows = [];
  $("px-file").value = "";
  $("px-all").checked = true;
  $("px-tbody").innerHTML = "";
  $("px-preview-wrap").hidden = true;
  setMsg("px-msg", "");
}

// -------------------------------------------------------------------------
// HELPER
// -------------------------------------------------------------------------
// Parse isi file/teks GeoJSON menjadi objek geometry.
function parseGeoJSON(text) {
  const json = JSON.parse(text);
  if (json.type === "FeatureCollection" && json.features && json.features.length) {
    return json.features[0].geometry;
  }
  if (json.type === "Feature") return json.geometry;
  return json; // dianggap geometry langsung
}

// Validasi tipe geometri & koordinat.
function validateGeometry(geom) {
  if (!geom || typeof geom !== "object") return { ok: false, error: "bukan objek geometri" };
  const allowed = ["Polygon", "LineString", "Point"];
  if (!allowed.includes(geom.type))
    return { ok: false, error: "tipe '" + geom.type + "' tidak didukung (harus Polygon/LineString/Point)" };
  if (!Array.isArray(geom.coordinates))
    return { ok: false, error: "properti coordinates tidak ada" };
  // cek koordinat berisi angka
  if (!coordsHaveNumbers(geom.coordinates))
    return { ok: false, error: "koordinat tidak berisi angka" };
  return { ok: true, error: "" };
}

function coordsHaveNumbers(c) {
  // koordinat GeoJSON: Point=[lon,lat]; lainnya bersarang array
  if (typeof c[0] === "number") return c.length >= 2 && typeof c[1] === "number";
  return Array.isArray(c[0]) && coordsHaveNumbers(c[0]);
}

// Parse angka koordinat: mendukung koma ("112,40") maupun titik ("112.40").
// Mengembalikan null bila bukan angka yang valid.
function parseCoord(v) {
  let s = String(v == null ? "" : v)
    .replace(/\u2212/g, "-")            // minus unicode (−)
    .replace(/[\u00A0\u202F]/g, " ")    // spasi tidak terputus
    .trim();
  let neg = false;
  if (/^\(.*\)$/.test(s)) {             // format akuntansi Excel: (7.2) = -7.2
    neg = true;
    s = s.slice(1, -1).trim();
  }
  s = s.replace(",", ".");              // pemisah desimal koma ("112,40")
  if (!s) return null;
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return neg ? -Math.abs(n) : n;
}

function setMsg(id, msg, isError = false) {
  const el = $(id);
  el.textContent = msg;
  el.className = "form-msg" + (msg ? (isError ? " error" : " ok") : "");
}
