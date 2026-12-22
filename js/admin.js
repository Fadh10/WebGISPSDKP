// =========================================================================
// js/admin.js
// Pengontrol halaman admin (admin.html): login, kelola area (tambah/edit/
// hapus + unggah GeoJSON), catat pengawasan, dan daftar area.
// Semua tulisan hanya boleh dilakukan oleh pengguna terautentikasi
// (dijamin RLS di database).
// =========================================================================

import * as db from "./db.js?v=3";
import * as map from "./map.js?v=3";
import { escapeHtml, friendlyError } from "./util.js?v=3";

const $ = (id) => document.getElementById(id);
let areas = [];          // daftar area (cache lokal admin)
let editingId = null;    // id area yang sedang diedit (null = tambah baru)
let miniMapInited = false;

document.addEventListener("DOMContentLoaded", init);

function init() {
  wireLogin();
  wireAreaForm();
  wirePengawasanForm();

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

  $("area-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    setMsg("area-msg", "");
    // Validasi input
    const nama = $("a-nama").value.trim();
    const bidang = $("a-bidang").value;
    if (!nama) { setMsg("area-msg", "Nama area wajib diisi.", true); return; }
    if (!["SDK", "SDP"].includes(bidang)) { setMsg("area-msg", "Pilih bidang SDK atau SDP.", true); return; }
    let geom;
    try { geom = JSON.parse($("a-geo").value); }
    catch (e) { setMsg("area-msg", "Geometri (GeoJSON) wajib dan harus berupa JSON valid.", true); return; }
    const v = validateGeometry(geom);
    if (!v.ok) { setMsg("area-msg", "Geometri tidak valid: " + v.error, true); return; }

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
  $("a-geo").value = JSON.stringify(a.geom, null, 2);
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
  $("a-geo").value = "";
  map.showPreview(null);
  setMsg("area-msg", "");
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

function setMsg(id, msg, isError = false) {
  const el = $(id);
  el.textContent = msg;
  el.className = "form-msg" + (msg ? (isError ? " error" : " ok") : "");
}
