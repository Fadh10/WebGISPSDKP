// =========================================================================
// js/db.js
// Semua akses ke Supabase (Postgres + REST + Auth) diletakkan di sini.
// Hanya SUPABASE_ANON_KEY yang dipakai; tidak ada service_role key.
// =========================================================================

import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js?v=5";

// Buat satu instance client Supabase untuk seluruh aplikasi.
export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,       // ingat login admin di perangkat
    autoRefreshToken: true,
    detectSessionInUrl: false
  }
});

// -------------------------------------------------------------------------
// BACA DATA PUBLIK (anon boleh)
// -------------------------------------------------------------------------

// Ambil semua area (tanpa filter tahun). Geom ada di dalamnya.
export async function getAreas() {
  const { data, error } = await supabase
    .from("area")
    .select("*")
    .order("nama", { ascending: true });
  if (error) throw error;
  return data || [];
}

// Ambil status per area untuk satu tahun dari view v_area_status.
export async function getStatusForYear(tahun) {
  const { data, error } = await supabase
    .from("v_area_status")
    .select("area_id, sudah_diawasi, belum_pernah")
    .eq("tahun", tahun);
  if (error) throw error;
  return data || [];
}

// Ambil semua catatan pengawasan (dipakai untuk riwayat tiap area).
export async function getPengawasan() {
  const { data, error } = await supabase
    .from("pengawasan")
    .select("*")
    .order("tahun", { ascending: false });
  if (error) throw error;
  return data || [];
}

// Catatan pengawasan satu area tertentu (untuk cek duplikat tahun di admin).
export async function getPengawasanByArea(areaId) {
  const { data, error } = await supabase
    .from("pengawasan")
    .select("*")
    .eq("area_id", areaId)
    .order("tahun", { ascending: false });
  if (error) throw error;
  return data || [];
}

// Waktu pembaruan terakhir (nilai maksimum updated_at di tabel area).
export async function getLastUpdated() {
  const { data, error } = await supabase
    .from("area")
    .select("updated_at")
    .order("updated_at", { ascending: false })
    .limit(1);
  if (error) throw error;
  return data && data[0] ? data[0].updated_at : null;
}

// -------------------------------------------------------------------------
// ADMIN: tulis data (hanya role authenticated yang diizinkan RLS)
// -------------------------------------------------------------------------

// Tambah/edit area. Bila `area.id` ada -> update, bila tidak -> insert.
export async function upsertArea(area) {
  const { data, error } = await supabase
    .from("area")
    .upsert(area, { onConflict: "id" })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function deleteArea(id) {
  const { error } = await supabase.from("area").delete().eq("id", id);
  if (error) throw error;
}

// Catat/perbarui pengawasan. Unik per (area_id, tahun).
export async function upsertPengawasan(rec) {
  const { data, error } = await supabase
    .from("pengawasan")
    .upsert(rec, { onConflict: "area_id,tahun" })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function deletePengawasan(id) {
  const { error } = await supabase.from("pengawasan").delete().eq("id", id);
  if (error) throw error;
}

// -------------------------------------------------------------------------
// AUTH (Supabase Auth)
// -------------------------------------------------------------------------

export async function signIn(email, password) {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data;
}

export async function signOut() {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

export async function getSession() {
  const { data } = await supabase.auth.getSession();
  return data.session;
}

// Daftarkan callback perubahan auth (login/logout).
export function onAuthChange(callback) {
  return supabase.auth.onAuthStateChange((event, session) => callback(event, session));
}
