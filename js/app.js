// =========================================================================
// js/app.js
// Pengontrol halaman publik (index.html): state, filter, ringkasan, daftar,
// render peta, detail, mode offline, instalasi PWA, dan service worker.
// =========================================================================

// Catatan "?v=7": cache-busting agar file lama yang tersangkut di cache
// browser/service worker/perantara tidak pernah dipakai (URL baru = cache miss).
import * as db from "./db.js?v=7";
import * as map from "./map.js?v=7";
import { exportCSV } from "./export.js?v=7";
import {
  escapeHtml, statusMeta, formatTanggal, formatWaktu,
  computeStatus, friendlyError
} from "./util.js?v=7";
import { INSTANSI, SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js?v=7";

// -------------------------------------------------------------------------
// STATE
// -------------------------------------------------------------------------
const state = {
  areas: [],            // semua area (dari DB)
  pengawasan: [],       // semua catatan pengawasan
  filtered: [],         // hasil filter (untuk peta, daftar, CSV)
  statusById: new Map(),// id area -> status
  statusByYear: {},     // cache status per tahun (dari view)
  lastUpdated: null,    // max(updated_at)
  selectedId: null,
  filters: {
    search: "",
    bidang: "Semua",
    tahun: new Date().getFullYear(),
    status: "Semua",
    wilayah: "Semua",
    jenis: "Semua",
    kategori: "Semua",
    provinsi: "Semua",
    status_pm: "Semua"
  }
};

const CACHE_KEY = "petapengawasan_cache_v1";
const $ = (id) => document.getElementById(id);

// -------------------------------------------------------------------------
// INISIALISASI
// -------------------------------------------------------------------------
document.addEventListener("DOMContentLoaded", init);

function init() {
  // Subjudul instansi
  const sub = $("sub-instansi");
  if (sub) sub.textContent = `${INSTANSI} · Pengawasan Kelautan dan Perikanan`;

  // Cek konfigurasi Supabase sudah diisi?
  if (!isConfigured()) {
    showError("Konfigurasi belum lengkap. Isi SUPABASE_URL dan SUPABASE_ANON_KEY di file js/config.js.");
    return;
  }

  // Inisialisasi peta
  map.initMap("map");

  // Isi opsi dropdown tahun (tahun berjalan & 2 tahun sebelumnya)
  fillYearOptions();

  // Pasang event filter & tombol
  wireEvents();

  // Indikator online/offline
  updateOnline();
  window.addEventListener("online", () => { updateOnline(); loadAll(); });
  window.addEventListener("offline", updateOnline);

  // Service worker + instalasi PWA
  registerServiceWorker();
  setupInstallPrompt();

  // Muat data pertama kali
  loadAll();
}

function isConfigured() {
  // Deteksi placeholder default dari config.js.
  return !(
    SUPABASE_URL.includes("XXXX") ||
    SUPABASE_ANON_KEY === "PUBLIC-ANON-KEY" ||
    SUPABASE_URL === "https://XXXXXXX.supabase.co"
  );
}

// -------------------------------------------------------------------------
// EVENT
// -------------------------------------------------------------------------
function wireEvents() {
  $("f-search").addEventListener("input", (e) => { state.filters.search = e.target.value; applyFilters(); });
  $("f-bidang").addEventListener("change", (e) => { state.filters.bidang = e.target.value; applyFilters(); });
  $("f-tahun").addEventListener("change", (e) => {
    state.filters.tahun = parseInt(e.target.value, 10);
    loadStatusForYear(state.filters.tahun);   // ubah tahun -> muat ulang status
  });
  $("f-status").addEventListener("change", (e) => { state.filters.status = e.target.value; applyFilters(); });
  $("f-wilayah").addEventListener("change", (e) => { state.filters.wilayah = e.target.value; applyFilters(); });
  $("f-jenis").addEventListener("change", (e) => { state.filters.jenis = e.target.value; applyFilters(); });
  $("f-kategori").addEventListener("change", (e) => { state.filters.kategori = e.target.value; applyFilters(); });
  $("f-provinsi").addEventListener("change", (e) => { state.filters.provinsi = e.target.value; applyFilters(); });
  $("f-statuspm").addEventListener("change", (e) => { state.filters.status_pm = e.target.value; applyFilters(); });

  $("btn-reset").addEventListener("click", resetFilters);
  $("btn-export").addEventListener("click", () => {
    if (!state.filtered.length) { showToast("Tidak ada data untuk diekspor."); return; }
    exportCSV(state.filtered, state.statusById);
    showToast("CSV berhasil diunduh.");
  });
  $("btn-location").addEventListener("click", () =>
    map.goToMyLocation((msg) => showToast(msg))
  );
  $("btn-retry").addEventListener("click", () => loadAll());

  // Navigasi bawah (mobile): Peta / Daftar / Info
  document.querySelectorAll(".bottom-nav button").forEach((btn) => {
    btn.addEventListener("click", () => setView(btn.dataset.view));
  });

  // Tutup detail (mobile bottom sheet)
  const closeDetail = $("detail-close");
  if (closeDetail) closeDetail.addEventListener("click", clearSelection);
}

// -------------------------------------------------------------------------
// MUAT DATA
// -------------------------------------------------------------------------
async function loadAll() {
  showLoading(true);
  hideError();
  try {
    const [areas, pengawasan, last] = await Promise.all([
      db.getAreas(), db.getPengawasan(), db.getLastUpdated()
    ]);
    state.areas = areas || [];
    state.pengawasan = pengawasan || [];
    state.lastUpdated = last;
    saveCache();                 // simpan ke localStorage untuk mode offline
    setOfflineStrip(false);
    buildFilterOptions();
    await loadStatusForYear(state.filters.tahun);
  } catch (err) {
    const cache = loadCache();
    if (cache && cache.areas && cache.areas.length) {
      state.areas = cache.areas;
      state.pengawasan = cache.pengawasan || [];
      state.lastUpdated = cache.lastUpdated;
      state.statusByYear = cache.statusByYear || {};
      setOfflineStrip(true, cache.savedAt);
      buildFilterOptions();
      await loadStatusForYear(state.filters.tahun, true);
      showToast("Mode offline: menampilkan data tersimpan terakhir.");
    } else {
      showError(friendlyError(err));
    }
  } finally {
    showLoading(false);
  }
}

// Muat status per tahun (dari view v_area_status, atau cache/offline).
async function loadStatusForYear(year, fromCacheOnly = false) {
  let rows = null;
  if (!fromCacheOnly) {
    try {
      rows = await db.getStatusForYear(year);
      state.statusByYear[year] = rows;
      saveCache();
    } catch (e) { rows = null; }
  }
  if (!rows) {
    if (state.statusByYear[year]) rows = state.statusByYear[year];
    if (!rows) rows = computeStatusFromCache(year);   // fallback offline
  }
  state.statusById = new Map(
    (rows || []).map((r) => [r.area_id, computeStatus(r.sudah_diawasi, r.belum_pernah)])
  );
  applyFilters();
}

// Hitung status dari cache pengawasan (logika sama dengan view) untuk offline.
function computeStatusFromCache(year) {
  return state.areas.map((a) => {
    const recs = (state.pengawasan || []).filter((p) => p.area_id === a.id);
    const sudah = recs.some((p) => p.tahun === year);
    const belumPernah = !recs.some((p) => p.tahun <= year);
    return { area_id: a.id, sudah_diawasi: sudah, belum_pernah: belumPernah };
  });
}

// -------------------------------------------------------------------------
// FILTER & RENDER
// -------------------------------------------------------------------------
function applyFilters() {
  const f = state.filters;
  const q = f.search.trim().toLowerCase();
  state.filtered = state.areas.filter((a) => {
    if (q) {
      const hay = [a.nama, a.wilayah, a.jenis, a.pelaku_usaha].join(" ").toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (f.bidang !== "Semua" && a.bidang !== f.bidang) return false;
    if (f.wilayah !== "Semua" && a.wilayah !== f.wilayah) return false;
    if (f.jenis !== "Semua" && a.jenis !== f.jenis) return false;
    if (f.kategori !== "Semua" && a.kategori !== f.kategori) return false;
    if (f.provinsi !== "Semua" && a.provinsi !== f.provinsi) return false;
    if (f.status_pm !== "Semua" && a.status_pm !== f.status_pm) return false;
    const st = state.statusById.get(a.id) || "belum_pernah";
    if (f.status !== "Semua" && st !== f.status) return false;
    return true;
  });
  renderAll();
}

function renderAll() {
  renderSummary();
  renderList();
  renderMap();
  updateLastUpdated();
  renderDetail(state.selectedId); // perbarui bila area terpilih masih ada
}

function renderSummary() {
  const total = state.filtered.length;
  let sudah = 0, belum = 0;
  for (const a of state.filtered) {
    const st = state.statusById.get(a.id) || "belum_pernah";
    if (st === "sudah") sudah++;
    else belum++;   // "belum" dan "belum_pernah" dihitung sebagai belum diawasi
  }
  $("stat-total").textContent = total;
  $("stat-sudah").textContent = sudah;
  $("stat-belum").textContent = belum;
}

function renderList() {
  const ul = $("list");
  ul.innerHTML = "";
  if (!state.filtered.length) {
    const li = document.createElement("li");
    li.className = "empty";
    li.textContent = "Tidak ada area yang cocok dengan filter.";
    ul.appendChild(li);
    return;
  }
  for (const a of state.filtered) {
    const st = state.statusById.get(a.id) || "belum_pernah";
    const meta = statusMeta(st);
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.className = "area-item" + (a.id === state.selectedId ? " active" : "");
    btn.dataset.id = a.id;
    btn.setAttribute("aria-pressed", a.id === state.selectedId ? "true" : "false");
    btn.innerHTML =
      '<span class="marker ' + (st === "sudah" ? "m-sudah" : st === "belum" ? "m-belum" : "m-belumpernah") + '" aria-hidden="true"></span>' +
      '<span class="area-item-text">' +
        '<span class="area-item-name">' + escapeHtml(a.nama) + "</span>" +
        '<span class="area-item-sub">' + escapeHtml(a.wilayah || "-") + " · " + escapeHtml(meta.label) + "</span>" +
      "</span>";
    btn.addEventListener("click", () => selectArea(a.id, { zoom: true, switchTab: true }));
    li.appendChild(btn);
    ul.appendChild(li);
  }
}

function renderMap() {
  map.renderAreas(state.filtered, state.statusById, onMapClick, state.selectedId);
  map.fitToResults();
  // pastikan ukuran peta benar setelah layout berubah
  if (window.innerWidth <= 900) setTimeout(() => map.invalidateSize && map.invalidateSize(), 50);
}

function onMapClick(id) {
  selectArea(id, { zoom: true, openPopup: true, switchTab: false });
}

// Pilih sebuah area (dari peta atau daftar).
function selectArea(id, opts = {}) {
  const { zoom = true, openPopup = true, switchTab = false } = opts;
  const changed = id !== state.selectedId;
  state.selectedId = id;

  if (changed) {
    map.renderAreas(state.filtered, state.statusById, onMapClick, id);
  }
  renderDetail(id);
  highlightList(id);
  if (zoom) map.zoomToArea(id, { openPopup });
  if (switchTab) setView("daftar");
}

function clearSelection() {
  state.selectedId = null;
  map.renderAreas(state.filtered, state.statusById, onMapClick, null);
  renderDetail(null);
  highlightList(null);
}

function highlightList(id) {
  document.querySelectorAll("#list .area-item").forEach((b) => {
    const active = String(b.dataset.id) === String(id);
    b.classList.toggle("active", active);
    b.setAttribute("aria-pressed", active ? "true" : "false");
  });
}

// Panel detail area terpilih (chip status, data, riwayat pengawasan).
function renderDetail(id) {
  const el = $("detail");
  if (!id) {
    el.innerHTML = '<p class="detail-hint">Pilih area pada peta atau daftar untuk melihat detail.</p>';
    el.classList.remove("sheet-open");
    return;
  }
  const a = state.areas.find((x) => x.id === id);
  if (!a) { clearSelection(); return; }
  const st = state.statusById.get(a.id) || "belum_pernah";
  const meta = statusMeta(st);
  const riwayat = (state.pengawasan || [])
    .filter((p) => p.area_id === a.id)
    .sort((x, y) => y.tahun - x.tahun);

  let riwayatHtml = '<h3>Riwayat pengawasan</h3>';
  if (!riwayat.length) {
    riwayatHtml += '<p class="muted">Belum ada catatan pengawasan.</p>';
  } else {
    riwayatHtml += '<ul class="riwayat">';
    for (const r of riwayat) {
      riwayatHtml +=
        '<li>' +
          '<span class="rw-tahun">' + escapeHtml(r.tahun) + "</span>" +
          '<div class="rw-body">' +
            "<div>" + escapeHtml(r.petugas || "-") + " · " + formatTanggal(r.tanggal) + "</div>" +
            (r.catatan ? "<div class=\"rw-catatan\">" + escapeHtml(r.catatan) + "</div>" : "") +
          "</div>" +
        "</li>";
    }
    riwayatHtml += "</ul>";
  }

  el.innerHTML =
    '<button id="detail-close" class="detail-close" aria-label="Tutup detail">×</button>' +
    '<span class="chip" style="background:' + meta.color + '">' + escapeHtml(meta.label) + "</span>" +
    "<h2>" + escapeHtml(a.nama) + "</h2>" +
    '<dl class="detail-fields">' +
      row("Pelaku usaha", a.pelaku_usaha) +
      row("Bidang", a.bidang) +
      row("Jenis", a.jenis) +
      row("Kategori", a.kategori) +
      row("Wilayah", a.wilayah) +
      row("Provinsi", a.provinsi) +
      row("Status penanaman modal", a.status_pm) +
    "</dl>" +
    riwayatHtml;

  // pasang ulang tombol tutup (karena innerHTML diganti)
  const close = $("detail-close");
  if (close) close.addEventListener("click", clearSelection);

  // tampilkan sebagai bottom sheet di mobile
  el.classList.add("sheet-open");

  function row(label, val) {
    return "<dt>" + escapeHtml(label) + "</dt><dd>" + escapeHtml(val || "-") + "</dd>";
  }
}

function updateLastUpdated() {
  const el = $("data-updated");
  if (el) el.textContent = "Data per: " + formatWaktu(state.lastUpdated);
}

// -------------------------------------------------------------------------
// OPSI FILTER (distinct dari data)
// -------------------------------------------------------------------------
function buildFilterOptions() {
  fillDistinct("f-wilayah", state.areas.map((a) => a.wilayah));
  fillDistinct("f-jenis", state.areas.map((a) => a.jenis));
  fillDistinct("f-kategori", state.areas.map((a) => a.kategori));
  fillDistinct("f-provinsi", state.areas.map((a) => a.provinsi));
  fillDistinct("f-statuspm", state.areas.map((a) => a.status_pm));
}

// Isi <select> dengan nilai unik, menyimpan pilihan saat ini bila masih ada.
function fillDistinct(selId, values) {
  const sel = $(selId);
  if (!sel) return;
  const current = sel.value;
  const unik = [...new Set(values.filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b)));
  sel.innerHTML = '<option value="Semua">Semua</option>' +
    unik.map((v) => '<option value="' + escapeHtml(v) + '">' + escapeHtml(v) + "</option>").join("");
  // kembalikan pilihan jika masih valid
  if ([...sel.options].some((o) => o.value === current)) sel.value = current;
}

function fillYearOptions() {
  const sel = $("f-tahun");
  const y = new Date().getFullYear();
  const years = [y, y - 1, y - 2];
  sel.innerHTML = years.map((yy) => '<option value="' + yy + '">' + yy + "</option>").join("");
  sel.value = String(state.filters.tahun);
}

// -------------------------------------------------------------------------
// RESET FILTER
// -------------------------------------------------------------------------
function resetFilters() {
  const f = state.filters;
  f.search = ""; f.bidang = "Semua"; f.status = "Semua";
  f.wilayah = "Semua"; f.jenis = "Semua"; f.kategori = "Semua";
  f.provinsi = "Semua"; f.status_pm = "Semua"; f.tahun = new Date().getFullYear();
  // kembalikan nilai kontrol
  $("f-search").value = "";
  $("f-bidang").value = "Semua";
  $("f-status").value = "Semua";
  $("f-wilayah").value = "Semua";
  $("f-jenis").value = "Semua";
  $("f-kategori").value = "Semua";
  $("f-provinsi").value = "Semua";
  $("f-statuspm").value = "Semua";
  fillYearOptions();
  applyFilters();
  showToast("Filter direset.");
}

// -------------------------------------------------------------------------
// OFFLINE / CACHE
// -------------------------------------------------------------------------
function saveCache() {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({
      areas: state.areas,
      pengawasan: state.pengawasan,
      lastUpdated: state.lastUpdated,
      statusByYear: state.statusByYear,
      savedAt: new Date().toISOString()
    }));
  } catch (e) { /* localStorage penuh/disable */ }
}

function loadCache() {
  try { return JSON.parse(localStorage.getItem(CACHE_KEY)); }
  catch (e) { return null; }
}

function setOfflineStrip(offline, savedAt) {
  const el = $("offline-strip");
  if (!el) return;
  if (offline) {
    el.hidden = false;
    el.textContent = "Offline · menampilkan data tersimpan terakhir (" + formatWaktu(savedAt) + ")";
  } else {
    el.hidden = true;
  }
}

// -------------------------------------------------------------------------
// UI HELPER: loading / error / toast / view / online
// -------------------------------------------------------------------------
function showLoading(on) { $("loading").hidden = !on; }
function hideError() { $("error").hidden = true; }
function showError(msg) {
  const el = $("error");
  $("error-msg").textContent = msg;
  el.hidden = false;
}
function showToast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => { t.hidden = true; }, 4000);
}
function updateOnline() {
  const ind = $("online-indicator");
  const online = navigator.onLine;
  ind.textContent = online ? "● Online" : "● Offline";
  ind.className = "indicator " + (online ? "online" : "offline");
}
function setView(view) {
  document.querySelectorAll(".pane").forEach((p) =>
    p.classList.toggle("active", p.dataset.view === view));
  document.querySelectorAll(".bottom-nav button").forEach((b) =>
    b.classList.toggle("active", b.dataset.view === view));
  // perbaiki ukuran peta bila berpindah ke tab Peta di mobile
  if (view === "peta") setTimeout(() => map.invalidateSize && map.invalidateSize(), 60);
}

// -------------------------------------------------------------------------
// PWA: service worker & instalasi
// -------------------------------------------------------------------------
function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;

  // Self-heal: bila service worker BARU mengambil alih kendali (update
  // selesai), muat ulang halaman sekali agar file terbaru (config.js dsb.)
  // terbaca — mencegah tampilan file lama yang tersangkut di cache.
  const hadController = !!navigator.serviceWorker.controller;
  let swReloaded = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController || swReloaded) return;
    swReloaded = true;
    window.location.reload();
  });

  navigator.serviceWorker.register("./sw.js").then((reg) => {
    // Paksa cek versi terbaru setiap halaman dibuka (update check bawaan
    // browser bisa tertunda/di-cache, membuat perubahan lama nyangkut).
    reg.update().catch(() => {});
    reg.addEventListener("updatefound", () => {
      const installing = reg.installing;
      if (!installing) return;
      installing.addEventListener("statechange", () => {
        // versi baru siap & sudah ada controller lama -> beri tahu pengguna
        if (installing.state === "installed" && navigator.serviceWorker.controller) {
          showToast("Versi baru tersedia.");
        }
      });
    });
  }).catch((e) => console.warn("Service worker gagal didaftarkan:", e));
}

let deferredPrompt = null;
function setupInstallPrompt() {
  const btn = $("btn-install");
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPrompt = e;
    btn.hidden = false;
  });
  btn.addEventListener("click", async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null;
    btn.hidden = true;
  });
  window.addEventListener("appinstalled", () => { btn.hidden = true; });
}
