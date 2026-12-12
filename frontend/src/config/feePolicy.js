// ============================================================
// feePolicy.js — Reservation Fee (API-backed, tiers-based)
// Backend:
//   GET/PATCH  /api/reservation-settings/        (is_enabled)
//   POST       /api/reservation-settings/toggle/
//   GET/POST   /api/reservation-tiers/
//   PATCH/DEL  /api/reservation-tiers/{id}/
//   POST       /api/reservation-tiers/{id}/toggle/
//
// Marekebisho (cache-first):
//  - SETTINGS_TTL_MS = dakika 60; TIERS_TTL_MS = dakika 60.
//  - hydrateReservationFromApi: cache-first. Kama localStorage ina data
//    ya dakika 60, usipige API. Refresh nyuma (stale-while-revalidate)
//    inaendelea kwa `forceRefresh` tu.
//  - 429: usifute cache; rudisha cache iliyopo.
//  - toggles/CRUD zina `force: true` baada ya mabadiliko.
//  - DEFAULT_SETTINGS.is_enabled = null (haijulikani) + loaded flag.
// ============================================================
import { useEffect, useState } from "react";
import { api } from "../api/client";
import { guarded } from "./hydrateGuard.js";

const SETTINGS_KEY = "sokomkononi_reservation_settings_v1";
const TIERS_KEY = "sokomkononi_reservation_tiers_v1";
const SETTINGS_HYDRATED_AT_KEY = "sokomkononi_reservation_settings_at";
const TIERS_HYDRATED_AT_KEY = "sokomkononi_reservation_tiers_at";
const EV = "sokomkononi:reservation-updated";

// ── Cache TTLs ──────────────────────────────────────────
const SETTINGS_TTL_MS = 60 * 60 * 1000; // dakika 60
const TIERS_TTL_MS = 60 * 60 * 1000;    // dakika 60

// FIX #2: is_enabled = null (haijulikani) — si true
const DEFAULT_SETTINGS = {
  is_enabled: null,
  loaded: false,
  updated_at: null,
};

// Fallback tu — inatumika kama API imeshindikana kabisa
const FALLBACK_TIERS = [
  { id: "t-12", hours: 12, fee: 1000, is_active: true, order: 1 },
  { id: "t-24", hours: 24, fee: 2000, is_active: true, order: 2 },
  { id: "t-36", hours: 36, fee: 3000, is_active: true, order: 3 },
  { id: "t-48", hours: 48, fee: 4000, is_active: true, order: 4 },
  { id: "t-72", hours: 72, fee: 5000, is_active: true, order: 5 },
  { id: "t-96", hours: 96, fee: 6000, is_active: true, order: 6 },
  { id: "t-168", hours: 168, fee: 10000, is_active: true, order: 7 },
];

// ── Storage helpers ──────────────────────────────────────
function readTimestamp(key) {
  if (typeof window === "undefined") return 0;
  try { return Number(window.localStorage.getItem(key) || 0); }
  catch { return 0; }
}
function writeTimestamp(key) {
  if (typeof window === "undefined") return;
  try { window.localStorage.setItem(key, String(Date.now())); }
  catch { /* noop */ }
}

function readSettings() {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const p = JSON.parse(raw);
    return p && typeof p === "object"
      ? { ...DEFAULT_SETTINGS, ...p }
      : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function writeSettings(cfg) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(cfg));
  window.dispatchEvent(new Event(EV));
}

function readTiers() {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(TIERS_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function writeTiers(list) {
  if (typeof window === "undefined") return;
  const sorted = [...list].sort(
    (a, b) => (a.order ?? 0) - (b.order ?? 0) || a.hours - b.hours
  );
  window.localStorage.setItem(TIERS_KEY, JSON.stringify(sorted));
  window.dispatchEvent(new Event(EV));
}

// ── Normalizers ──────────────────────────────────────────
function normSettings(raw) {
  if (!raw) return null;
  return {
    is_enabled:
      raw.is_enabled === undefined || raw.is_enabled === null
        ? null
        : raw.is_enabled !== false,
    loaded: true,
    updated_at: raw.updated_at || null,
  };
}

function normTier(raw) {
  if (!raw) return null;
  return {
    id: raw.id,
    hours: Number(raw.hours) || 0,
    fee: Number(raw.fee) || 0,
    is_active: raw.is_active !== false,
    order: Number(raw.order) || 0,
    updated_at: raw.updated_at || null,
  };
}

// ============================================================
// SYNC READS
// ============================================================
export function getReservationSettings() {
  return readSettings();
}

export function getReservationTiers() {
  return readTiers();
}

// ============================================================
// HYDRATE — cache-first + dedupe
// ============================================================
let _hydrateInFlight = null;

async function _hydrateReservationFromApi({ force = false } = {}) {
  const result = { ok: true, settings: null, tiers: null, cached: false };

  // Cache-first: settings (dakika 60)
  const settingsAge = Date.now() - readTimestamp(SETTINGS_HYDRATED_AT_KEY);
  const settingsCached = readSettings();
  const settingsFresh =
    settingsCached.loaded && settingsAge < SETTINGS_TTL_MS;

  // Cache-first: tiers (dakika 60)
  const tiersAge = Date.now() - readTimestamp(TIERS_HYDRATED_AT_KEY);
  const tiersCached = readTiers();
  const tiersFresh = tiersCached.length > 0 && tiersAge < TIERS_TTL_MS;

  if (!force && settingsFresh && tiersFresh) {
    return {
      ok: true,
      settings: settingsCached,
      tiers: tiersCached,
      cached: true,
      age: Math.max(settingsAge, tiersAge),
    };
  }

  // Settings
  if (!force && settingsFresh) {
    result.settings = settingsCached;
    result.cached = true;
  } else {
    try {
      const s = await api.get("/reservation-settings/");
      const norm = normSettings(Array.isArray(s) ? s[0] : s);
      if (norm) {
        writeSettings(norm);
        writeTimestamp(SETTINGS_HYDRATED_AT_KEY);
        result.settings = norm;
      } else {
        writeSettings({ ...DEFAULT_SETTINGS, loaded: true });
        result.ok = false;
      }
    } catch (err) {
      console.warn("[feePolicy] settings hydrate failed:", err?.message);
      // 429: usifute cache; rudisha cache iliyopo.
      if (err?.status === 429 && settingsCached.loaded) {
        result.settings = settingsCached;
        result.cached = true;
      } else {
        writeSettings({ ...readSettings(), loaded: true });
        result.ok = false;
      }
    }
  }

  // Tiers
  if (!force && tiersFresh) {
    result.tiers = tiersCached;
    result.cached = true;
  } else {
    try {
      const t = await api.get("/reservation-tiers/");
      const arr = Array.isArray(t) ? t : t?.results || [];
      const norm = arr.map(normTier).filter(Boolean);
      writeTiers(norm);
      writeTimestamp(TIERS_HYDRATED_AT_KEY);
      result.tiers = norm;
    } catch (err) {
      console.warn("[feePolicy] tiers hydrate failed:", err?.message);
      // 429 au cache ipo: usifute.
      if (err?.status === 429 && tiersCached.length > 0) {
        result.tiers = tiersCached;
        result.cached = true;
      } else if (tiersCached.length === 0) {
        // Fallback TU baada ya API kushindikana na localStorage iko empty
        console.info("[feePolicy] using fallback tiers (API unavailable)");
        writeTiers(FALLBACK_TIERS);
        result.tiers = FALLBACK_TIERS;
      } else {
        result.tiers = tiersCached;
        result.cached = true;
      }
      result.ok = false;
    }
  }

  console.info("[feePolicy] hydrated:", result);
  return result;
}

// guarded() — dedupes concurrent calls, TTL 1.5s
export const hydrateReservationFromApi = guarded(_hydrateReservationFromApi, {
  key: "feePolicy:hydrate",
});

// guarded() inaondoa { force: true } kabla ya kuita function, kwa hiyo
// cache ya dakika 60 ilikuwa hairukwi. Tunaipitisha mara ya pili.
hydrateReservationFromApi.forceRefresh = () =>
  hydrateReservationFromApi({ force: true }, { force: true });

// ============================================================
// SETTINGS — toggle
// ============================================================
export async function toggleReservationFeeAsync() {
  const cur = readSettings();

  if (!cur.loaded || cur.is_enabled === null) {
    return {
      ok: false,
      error: new Error("Settings bado hazijapakiwa. Subiri au refresh."),
    };
  }

  // Toggle ya seva "inageuza" tu: soma hali ya sasa kwanza, moja kwa moja
  // kutoka kwenye seva (bila cache).
  try {
    const d = await api.get("/reservation-settings/");
    const fresh = normSettings(Array.isArray(d) ? d[0] : d);
    if (!fresh || fresh.is_enabled === null) {
      return { ok: false, error: new Error("Settings hazijapatikana kwenye seva.") };
    }
    writeSettings(fresh);
    if (fresh.is_enabled !== cur.is_enabled) {
      return { ok: false, error: new Error("Hali ilikuwa imebadilika kwenye seva. Sasa unaona hali mpya; bofya tena kama bado unataka kuibadilisha.") };
    }
  } catch (err) {
    return { ok: false, error: err };
  }

  const newState = !cur.is_enabled;
  writeSettings({ ...cur, is_enabled: newState, loaded: true });

  try {
    const raw = await api.post("/reservation-settings/toggle/", {});
    const updated = {
      ...cur,
      is_enabled:
        raw?.is_enabled === undefined || raw?.is_enabled === null
          ? newState
          : raw.is_enabled !== false,
      loaded: true,
    };
    writeSettings(updated);

    // Force refresh baada ya toggle — backend ndiyo source of truth
    try {
      await hydrateReservationFromApi.forceRefresh();
    } catch (e) {
      console.warn("[feePolicy] post-toggle hydrate failed:", e?.message);
    }

    return { ok: true, is_enabled: updated.is_enabled };
  } catch (err) {
    writeSettings(cur);
    return { ok: false, error: err };
  }
}

// ============================================================
// TIERS — CRUD
// ============================================================
export async function addReservationTierAsync({ hours, fee, is_active = true, order }) {
  const h = Number(hours);
  const f = Number(fee);
  if (!Number.isFinite(h) || h < 1) {
    return { ok: false, error: new Error("Hours must be at least 1") };
  }
  if (!Number.isFinite(f) || f < 0) {
    return { ok: false, error: new Error("Fee must be non-negative") };
  }

  try {
    const payload = { hours: h, fee: f, is_active };
    if (Number.isFinite(order)) payload.order = Number(order);
    const raw = await api.post("/reservation-tiers/", payload);
    const created = normTier(raw);
    if (created) {
      writeTiers([...readTiers(), created]);
    }
    return { ok: true, tier: created };
  } catch (err) {
    return { ok: false, error: err };
  }
}

export async function updateReservationTierAsync(id, patch) {
  const cur = readTiers();
  const idx = cur.findIndex((t) => String(t.id) === String(id));
  if (idx === -1) return { ok: false, error: new Error("Tier not found") };

  const prev = cur[idx];
  const optimistic = { ...prev, ...patch };
  const next = [...cur];
  next[idx] = optimistic;
  writeTiers(next);

  try {
    const raw = await api.patch(`/reservation-tiers/${id}/`, patch);
    const updated = normTier(raw) || optimistic;
    const after = readTiers().map((t) =>
      String(t.id) === String(id) ? updated : t
    );
    writeTiers(after);
    return { ok: true, tier: updated };
  } catch (err) {
    const rollback = readTiers().map((t) =>
      String(t.id) === String(id) ? prev : t
    );
    writeTiers(rollback);
    return { ok: false, error: err };
  }
}

export async function removeReservationTierAsync(id) {
  const cur = readTiers();
  const prev = cur.find((t) => String(t.id) === String(id));
  if (!prev) return { ok: false, error: new Error("Tier not found") };

  writeTiers(cur.filter((t) => String(t.id) !== String(id)));

  try {
    await api.delete(`/reservation-tiers/${id}/`);
    return { ok: true };
  } catch (err) {
    writeTiers([...readTiers(), prev]);
    return { ok: false, error: err };
  }
}

export async function toggleReservationTierAsync(id) {
  const shown = readTiers().find((t) => String(t.id) === String(id));
  if (!shown) return { ok: false, error: new Error("Tier not found") };

  // Toggle ya seva "inageuza" tu: soma hali ya sasa kwanza.
  try {
    const d = await api.get("/reservation-tiers/");
    const list = Array.isArray(d) ? d : d?.results || [];
    const fresh = list.map(normTier).find((t) => t && String(t.id) === String(id));
    if (!fresh) {
      writeTiers(readTiers().filter((t) => String(t.id) !== String(id)));
      return { ok: false, error: new Error("Tier hii haipo tena kwenye seva.") };
    }
    writeTiers(readTiers().map((t) => (String(t.id) === String(id) ? fresh : t)));
    if (fresh.is_active !== shown.is_active) {
      return { ok: false, error: new Error("Hali ilikuwa imebadilika kwenye seva. Sasa unaona hali mpya; bofya tena kama bado unataka kuibadilisha.") };
    }
  } catch (err) {
    return { ok: false, error: err };
  }

  const cur = readTiers();
  const idx = cur.findIndex((t) => String(t.id) === String(id));
  if (idx === -1) return { ok: false, error: new Error("Tier not found") };

  const prev = cur[idx];
  const optimistic = { ...prev, is_active: !prev.is_active };
  const next = [...cur];
  next[idx] = optimistic;
  writeTiers(next);

  try {
    const raw = await api.post(`/reservation-tiers/${id}/toggle/`, {});
    const updated = {
      ...optimistic,
      is_active: raw?.is_active ?? optimistic.is_active,
    };
    const after = readTiers().map((t) =>
      String(t.id) === String(id) ? updated : t
    );
    writeTiers(after);
    return { ok: true, tier: updated };
  } catch (err) {
    const rollback = readTiers().map((t) =>
      String(t.id) === String(id) ? prev : t
    );
    writeTiers(rollback);
    return { ok: false, error: err };
  }
}

// ============================================================
// HOOKS
// ============================================================
export function useReservationSettings() {
  const [cfg, setCfg] = useState(() => readSettings());
  useEffect(() => {
    const sync = () => setCfg(readSettings());
    window.addEventListener("storage", sync);
    window.addEventListener(EV, sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener(EV, sync);
    };
  }, []);
  return cfg;
}

export function useReservationTiers() {
  const [list, setList] = useState(() => readTiers());
  useEffect(() => {
    const sync = () => setList(readTiers());
    window.addEventListener("storage", sync);
    window.addEventListener(EV, sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener(EV, sync);
    };
  }, []);
  return list;
}

export function useActiveReservationTiers() {
  const all = useReservationTiers();
  return all
    .filter((t) => t.is_active)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.hours - b.hours);
}

// ============================================================
// CALC
// ============================================================
export function calcReservationFee(hours) {
  const settings = readSettings();
  if (settings.is_enabled !== true) return 0;

  const tiers = readTiers();
  const h = Number(hours);
  const match = tiers.find((t) => Number(t.hours) === h && t.is_active);
  if (match) return Number(match.fee) || 0;

  const sorted = [...tiers]
    .filter((t) => t.is_active && t.hours <= h)
    .sort((a, b) => b.hours - a.hours);
  return sorted[0] ? Number(sorted[0].fee) || 0 : 0;
}