// =========================================================================
// js/map.js
// Inisialisasi peta Leaflet, menggambar layer area, popup, legenda,
// geolokasi, serta pratinjau Geometry untuk halaman admin.
// Menggunakan objek global `L` dari Leaflet (di-load lewat <script> CDN).
// =========================================================================

import { escapeHtml, statusMeta } from "./util.js?v=5";

const OSM_URL = "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
const OSM_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

let mainMap = null;            // peta utama (halaman publik)
let layerGroup = null;         // grup layer area
let layerById = new Map();     // id area -> layer Leaflet
let myLocationMarker = null;   // penanda "lokasi saya" (agar tidak menumpuk)
let myAccuracyCircle = null;   // lingkaran akurasi GPS (meter)

// Inisialisasi peta utama. Mengembalikan objek map Leaflet.
export function initMap(containerId) {
  mainMap = L.map(containerId, { zoomControl: true, attributionControl: true })
    .setView([-7.1, 113.0], 9);

  L.tileLayer(OSM_URL, { maxZoom: 19, attribution: OSM_ATTR }).addTo(mainMap);
  layerGroup = L.featureGroup().addTo(mainMap);

  addLegend(mainMap);
  return mainMap;
}

// Kontrol legenda di pojok kanan bawah. Menampilkan warna + pola + teks.
function addLegend(map) {
  const Legend = L.Control.extend({
    options: { position: "bottomright" },
    onAdd() {
      const div = L.DomUtil.create("div", "legend");
      div.innerHTML =
        '<div class="legend-title">Status pengawasan</div>' +
        '<div><span class="lg lg-sudah"></span> Sudah diawasi</div>' +
        '<div><span class="lg lg-belum"></span> Belum diawasi thn ini</div>' +
        '<div><span class="lg lg-belumpernah"></span> Belum pernah (garis putus-putus)</div>';
      // cegah klik legenda ikut memperbesar peta
      L.DomEvent.disableClickPropagation(div);
      return div;
    }
  });
  new Legend().addTo(map);
}

// Gaya untuk garis/polygon berdasarkan status.
function styleFor(status, selected) {
  const meta = statusMeta(status);
  return {
    color: meta.color,
    weight: selected ? 4 : 2,
    opacity: 1,
    fillColor: meta.color,
    fillOpacity: selected ? 0.55 : 0.3,
    // belum_pernah digambar dengan garis putus-putus agar bukan cuma beda warna
    dashArray: status === "belum_pernah" ? "6 6" : null
  };
}

// Gaya untuk titik (Point) berbasis circleMarker.
function pointStyle(status, selected) {
  const meta = statusMeta(status);
  return {
    radius: selected ? 11 : 8,
    color: meta.color,
    weight: 3,
    fillColor: meta.color,
    fillOpacity: 0.85,
    dashArray: status === "belum_pernah" ? "3 3" : null
  };
}

// Isi popup area. Semua teks dari DB via escapeHtml (cegah XSS).
function popupHtml(area, status) {
  const meta = statusMeta(status);
  return (
    '<div class="popup">' +
    "<strong>" + escapeHtml(area.nama) + "</strong><br>" +
    '<span class="chip" style="background:' + meta.color + '">' + escapeHtml(meta.label) + "</span>" +
    '<table class="popup-table">' +
    "<tr><td>Pelaku usaha</td><td>" + escapeHtml(area.pelaku_usaha || "-") + "</td></tr>" +
    "<tr><td>Jenis</td><td>" + escapeHtml(area.jenis || "-") + "</td></tr>" +
    "<tr><td>Wilayah</td><td>" + escapeHtml(area.wilayah || "-") + "</td></tr>" +
    "<tr><td>Bidang</td><td>" + escapeHtml(area.bidang) + "</td></tr>" +
    "</table>" +
    "</div>"
  );
}

// Gambar ulang semua area ke peta.
//   areas       : array objek area (berisi geom)
//   statusById  : Map id -> status ("sudah"|"belum"|"belum_pernah")
//   onAreaClick : callback(id) saat area diklik
//   selectedId  : id yang sedang dipilih (ditandai lebih tebal)
// Mengembalikan layerGroup agar pemanggil bisa fitBounds.
export function renderAreas(areas, statusById, onAreaClick, selectedId = null) {
  if (!layerGroup) return null;
  layerGroup.clearLayers();
  layerById = new Map();

  for (const area of areas) {
    const status = statusById.get(area.id) || "belum_pernah";
    const isSel = area.id === selectedId;
    const geom = area.geom;
    if (!geom || !geom.type) continue;

    const layer = L.geoJSON(geom, {
      style: styleFor(status, isSel),
      pointToLayer: (feature, latlng) => L.circleMarker(latlng, pointStyle(status, isSel)),
      onEachFeature: (feature, lyr) => {
        lyr.bindPopup(popupHtml(area, status));
        lyr.on("click", () => { if (onAreaClick) onAreaClick(area.id); });
      }
    });

    layerById.set(area.id, layer);
    layer.addTo(layerGroup);
  }
  return layerGroup;
}

// Sesuaikan gaya tanpa menggambar ulang seluruh peta (untuk highlight pilihan).
export function setSelected(selectedId, areas, statusById) {
  if (!layerGroup) return;
  layerGroup.clearLayers();
  renderAreas(areas, statusById, null, selectedId);
}

// Zoom ke satu area (fitBounds) dan buka popup-nya.
export function zoomToArea(id, { openPopup = true } = {}) {
  const layer = layerById.get(id);
  if (!layer || !mainMap) return;
  try {
    mainMap.fitBounds(layer.getBounds(), { maxZoom: 15, padding: [20, 20] });
  } catch (e) { /* Point mungkin tidak punya bounds luas */ }
  if (openPopup) layer.openPopup();
}

// Paksa Leaflet menghitung ulang ukuran (berguna bila kontainer
// sebelumnya tersembunyi, mis. saat berpindah tab di mobile).
export function invalidateSize() {
  if (mainMap) mainMap.invalidateSize();
}

// Otomatis fitBounds ke seluruh hasil filter.
export function fitToResults() {
  if (layerGroup && mainMap && layerGroup.getLayers().length) {
    mainMap.fitBounds(layerGroup.getBounds(), { padding: [20, 20] });
  }
}

// Tombol "Lokasi saya": geolokasi PRESISI (GPS) lalu zoom + penanda +
// lingkaran akurasi (radius = coords.accuracy meter) agar ketepatan terlihat.
export function goToMyLocation(onError) {
  if (!navigator.geolocation) {
    if (onError) onError("Perangkat tidak mendukung geolokasi.");
    return;
  }
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const { latitude, longitude, accuracy } = pos.coords;
      if (!mainMap) return;

      // Bersihkan penanda/lingkaran sebelumnya (tekan berulang tidak menumpuk)
      if (myLocationMarker) { mainMap.removeLayer(myLocationMarker); myLocationMarker = null; }
      if (myAccuracyCircle) { mainMap.removeLayer(myAccuracyCircle); myAccuracyCircle = null; }

      // Lingkaran akurasi: seberapa besar toleransi titik (dalam meter)
      if (typeof accuracy === "number" && accuracy > 0) {
        myAccuracyCircle = L.circle([latitude, longitude], {
          radius: accuracy,
          color: "#102b46", weight: 1, fillColor: "#102b46", fillOpacity: 0.12
        }).addTo(mainMap);
      }

      myLocationMarker = L.circleMarker([latitude, longitude], {
        radius: 9, color: "#102b46", weight: 3, fillColor: "#102b46", fillOpacity: 0.9
      }).addTo(mainMap);
      myLocationMarker.bindPopup(
        "Lokasi Anda saat ini" +
        (typeof accuracy === "number" ? " (± " + formatAccuracy(accuracy) + ")" : "")
      ).openPopup();

      // Zoom menyesuaikan ketepatan: makin presisi, makin dekat
      const z = typeof accuracy === "number"
        ? (accuracy <= 50 ? 16 : accuracy <= 300 ? 14 : 13)
        : 13;
      mainMap.setView([latitude, longitude], z);
    },
    (err) => { if (onError) onError("Tidak dapat mengambil lokasi: " + err.message); },
    // Opsi wajib: paksa GPS (bukan WiFi/IP), tunggu maks 10 dtk, tanpa cache lama
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
  );
}

// Format nilai akurasi: meter (< 1 km) atau kilometer.
function formatAccuracy(m) {
  if (m < 1000) return Math.round(m) + " m";
  return (m / 1000).toFixed(1) + " km";
}

// -------------------------------------------------------------------------
// Petap kecil untuk pratinjau GeoJSON di halaman admin
// -------------------------------------------------------------------------
let miniMap = null;
let previewLayer = null;

export function initMiniMap(containerId) {
  miniMap = L.map(containerId, { zoomControl: true, attributionControl: false })
    .setView([-7.1, 113.0], 9);
  L.tileLayer(OSM_URL, { maxZoom: 19, attribution: "" }).addTo(miniMap);
  return miniMap;
}

// Tampilkan pratinjau geometry (dipanggil saat file GeoJSON diunggah/diubah).
export function showPreview(geom) {
  if (!miniMap) return;
  if (previewLayer) miniMap.removeLayer(previewLayer);
  if (!geom || !geom.type) return;
  previewLayer = L.geoJSON(geom, {
    style: { color: "#102b46", weight: 3, fillColor: "#102b46", fillOpacity: 0.3 },
    pointToLayer: (f, ll) => L.circleMarker(ll, { radius: 7, color: "#102b46", fillColor: "#102b46", fillOpacity: 0.8 })
  }).addTo(miniMap);
  try { miniMap.fitBounds(previewLayer.getBounds(), { maxZoom: 14 }); } catch (e) {}
}
