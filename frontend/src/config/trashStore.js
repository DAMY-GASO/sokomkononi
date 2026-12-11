// ============================================================
// trashStore.js — API-only via /api/trash/
//
// Marekebisho (cache-first):
//  - TRASH_OVERVIEW_TTL_MS = dakika 5; ITEMS_TTL_MS = dakika 2.
//  - hydrateTrashOverviewFromApi: cache-first; 429 → cache.
//  - fetchTrashItemsAsync: cache-first kwa items.
// ============================================================
import { useEffect, useState } from "react";
import { trashApi } from "../api/trash.js";
import { api } from "../api/client.js";

const OVERVIEW_KEY = "sokomkononi_trash_overview_v1";
const ITEMS_KEY = "sokomkononi_trash_items_v1";
const OVERVIEW_AT_KEY = "sokomkononi_trash_overview_at";
const ITEMS_AT_KEY = "sokomkononi_trash_items_at";
const EV = "sokomkononi:trash-updated";

const OVERVIEW_TTL_MS = 5 * 60 * 1000; // dakika 5
const ITEMS_TTL_MS = 2 * 60 * 1000;    // dakika 2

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

export const TRASH_TYPES = [
  { key: "listings",      label: { sw: "Mali", en: "Listings" },          iconKey: "Home",        color: "#FEA406" },
  { key: "users",         label: { sw: "Watumiaji", en: "Users" },        iconKey: "Users",       color: "#0062FD" },
  { key: "verifications", label: { sw: "Uthibitisho", en: "Verifications" }, iconKey: "ShieldCheck", color: "#2F6D4F" },
  { key: "tickets",       label: { sw: "Tiketi", en: "Tickets" },          iconKey: "Headphones",  color: "#C1502E" },
  { key: "banners",       label: { sw: "Banner", en: "Banners" },          iconKey: "Image",       color: "#FD8706" },
  { key: "announcements", label: { sw: "Matangazo", en: "Announcements" }, iconKey: "Megaphone",   color: "#3D8BFF" },
  { key: "deals",         label: { sw: "Deals", en: "Deals" },             iconKey: "Handshake",   color: "#5EC494" },
];

const TYPE_ALIASES = {
  listing: "listings", listings: "listings",
  user: "users", users: "users",
  verification: "verifications", verifications: "verifications",
  verificationrequest: "verifications",
  ticket: "tickets", tickets: "tickets", supportticket: "tickets",
  banner: "banners", banners: "banners",
  announcement: "announcements", announcements: "announcements",
  deal: "deals", deals: "deals",
};
function canonicalType(k) {
  if (!k) return null;
  const model = String(k).split(".").pop().toLowerCase().replace(/[\s_-]/g, "");
  return TYPE_ALIASES[model] || null;
}
function prettyName(n) {
  return String(n || "").replace(/([a-z])([A-Z])/g, "$1 $2");
}

const EMPTY_OVERVIEW = {
  listings: 0, users: 0, verifications: 0, tickets: 0,
  banners: 0, announcements: 0, deals: 0, total: 0, lastUpdated: null,
  others: [],
  backendTypes: {},
  protectedTypes: [],
};

function readOverview() {
  if (typeof window === "undefined") return EMPTY_OVERVIEW;
  try {
    const raw = window.localStorage.getItem(OVERVIEW_KEY);
    if (!raw) return EMPTY_OVERVIEW;
    const p = JSON.parse(raw);
    return p && typeof p === "object" ? { ...EMPTY_OVERVIEW, ...p } : EMPTY_OVERVIEW;
  } catch { return EMPTY_OVERVIEW; }
}
function writeOverview(o) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(OVERVIEW_KEY, JSON.stringify(o));
  window.dispatchEvent(new Event(EV));
}
function readItems() {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(ITEMS_KEY);
    if (!raw) return {};
    const p = JSON.parse(raw);
    return p && typeof p === "object" ? p : {};
  } catch { return {}; }
}
function writeItems(items) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(ITEMS_KEY, JSON.stringify(items));
  window.dispatchEvent(new Event(EV));
}

function normOverview(raw) {
  if (!raw || typeof raw !== "object") return EMPTY_OVERVIEW;
  if (Array.isArray(raw.totals)) {
    const o = {
      ...EMPTY_OVERVIEW,
      others: [],
      backendTypes: {},
      protectedTypes: [],
      lastUpdated: new Date().toISOString(),
    };
    for (const t of raw.totals) {
      const type = t?.type;
      if (!type) continue;
      const count = Number(t.count) || 0;
      o.total += count;
      const key = canonicalType(type);
      if (key && !o.backendTypes[key]) {
        o[key] = count;
        o.backendTypes[key] = type;
        if (t.protected) {
          o.protectedTypes.push(key);
        }
      } else if (count > 0) {
        o.others.push({
          key: type,
          name: prettyName(t.model || String(type).split(".").pop()),
          count,
          protected: !!t.protected,
        });
      }
    }
    return o;
  }

  const src = raw.counts && typeof raw.counts === "object" ? raw.counts : raw;
  const o = {
    listings: Number(src.listings) || 0,
    users: Number(src.users) || 0,
    verifications: Number(src.verifications) || 0,
    tickets: Number(src.tickets) || 0,
    banners: Number(src.banners) || 0,
    announcements: Number(src.announcements) || 0,
    deals: Number(src.deals) || 0,
    lastUpdated: new Date().toISOString(),
  };
  o.total = Number(src.total) ||
    o.listings + o.users + o.verifications + o.tickets + o.banners + o.announcements + o.deals;
  return o;
}

function normItem(raw, fallbackType) {
  if (!raw) return null;
  return {
    id: raw.id,
    type: canonicalType(raw.type) || fallbackType,
    name: raw.name || raw.title || raw.subject || raw.repr || `#${raw.id}`,
    subtitle: raw.subtitle || raw.description || "",
    deletedAt: raw.deleted_at || raw.created_at,
    deletedBy: raw.deleted_by_name || "—",
    details: raw.details || raw.reason || "",
    thumbnail: raw.thumbnail || raw.image_url || null,
    protected: !!raw.protected,
  };
}

function apiType(key) {
  const bt = readOverview().backendTypes;
  return encodeURIComponent((bt && bt[key]) || key);
}
function adjustCount(o, type, delta) {
  if (delta !== "all" && Number(delta) > 0) {
    console.warn("[trashStore] adjustCount called with positive delta:", delta);
    return o;
  }
  const next = { ...o, others: (o.others || []).map((x) => ({ ...x })) };
  let removed = 0;
  if (TRASH_TYPES.some((t) => t.key === type)) {
    const cur = Number(next[type]) || 0;
    removed = delta === "all" ? cur : Math.min(cur, -delta);
    next[type] = cur - removed;
  } else {
    const row = next.others.find((x) => x.key === type);
    if (row) {
      removed = delta === "all" ? row.count : Math.min(row.count, -delta);
      row.count -= removed;
    }
  }
  next.total = Math.max(0, (Number(next.total) || 0) - removed);
  next.lastUpdated = new Date().toISOString();
  return next;
}
export function getAllTrashTypes(o = readOverview()) {
  const base = TRASH_TYPES.map((t) => ({
    ...t,
    count: Number(o[t.key]) || 0,
    isProtected: (o.protectedTypes || []).includes(t.key),
  }));
  const extra = (o.others || []).map((x) => ({
    key: x.key,
    label: { sw: x.name, en: x.name },
    iconKey: "File",
    color: "#626C80",
    count: Number(x.count) || 0,
    isProtected: !!x.protected,
  }));
  return [...base, ...extra];
}
export function getTrashTypeConfig(key) {
  return (
    getAllTrashTypes().find((t) => t.key === key) || {
      key, label: { sw: key, en: key }, iconKey: "File", color: "#626C80", count: 0, isProtected: false,
    }
  );
}

export function getTrashOverview() { return readOverview(); }
export function getTrashTotal() { return readOverview().total; }
export function hasTrashItems() { return readOverview().total > 0; }
export function getTrashCountByType(type) { return Number(readOverview()[type]) || 0; }
export function getTrashBreakdown() {
  const o = readOverview();
  return TRASH_TYPES.map((t) => ({
    key: t.key,
    label: t.label,
    iconKey: t.iconKey,
    color: t.color,
    count: Number(o[t.key]) || 0,
    isProtected: (o.protectedTypes || []).includes(t.key),
  }));
}
export function getTrashItemsByType(type) {
  const all = readItems();
  return Array.isArray(all[type]) ? all[type] : [];
}
export function getTrashItem(type, id) { return getTrashItemsByType(type).find((i) => i.id === id) || null; }
function setTrashItemsByType(type, list) {
  writeItems({ ...readItems(), [type]: list });
}

// ============================================================
// HYDRATE — cache-first
// ============================================================
let _overviewInFlight = null;

export async function hydrateTrashOverviewFromApi({ force = false } = {}) {
  if (!force) {
    const lastAt = readTimestamp(OVERVIEW_AT_KEY);
    const existing = readOverview();
    if (existing.total > 0 && Date.now() - lastAt < OVERVIEW_TTL_MS) {
      return { ok: true, overview: existing, cached: true };
    }
  }

  if (_overviewInFlight) return _overviewInFlight;

  _overviewInFlight = (async () => {
    try {
      const data = await trashApi.overview();
      const o = normOverview(data);
      writeOverview(o);
      writeTimestamp(OVERVIEW_AT_KEY);
      return { ok: true, overview: o };
    } catch (err) {
      if (err?.status === 429 && readOverview().total > 0) {
        return { ok: true, overview: readOverview(), cached: true };
      }
      return { ok: false, error: err };
    } finally {
      _overviewInFlight = null;
    }
  })();

  return _overviewInFlight;
}

const _itemsInFlight = new Map();

export async function fetchTrashItemsAsync(type, { force = false } = {}) {
  if (!type) return { ok: false, error: new Error("type required"), items: [] };

  if (!force) {
    const lastAt = readTimestamp(`${ITEMS_AT_KEY}_${type}`);
    const existing = getTrashItemsByType(type);
    if (existing.length > 0 && Date.now() - lastAt < ITEMS_TTL_MS) {
      return { ok: true, items: existing, cached: true };
    }
  }

  if (_itemsInFlight.has(type)) return _itemsInFlight.get(type);

  const promise = (async () => {
    try {
      const data = await api.get(`/trash/${apiType(type)}/`);
      const list = Array.isArray(data) ? data : data?.results || data?.items || [];
      const normalized = list.map((r) => normItem(r, type)).filter(Boolean);
      setTrashItemsByType(type, normalized);
      writeTimestamp(`${ITEMS_AT_KEY}_${type}`);
      return { ok: true, items: normalized };
    } catch (err) {
      if (err?.status === 429 && getTrashItemsByType(type).length > 0) {
        return { ok: true, items: getTrashItemsByType(type), cached: true };
      }
      return { ok: false, error: err, items: [] };
    } finally {
      _itemsInFlight.delete(type);
    }
  })();

  _itemsInFlight.set(type, promise);
  return promise;
}

export async function restoreTrashItemAsync(type, id) {
  try {
    await api.post(`/trash/${apiType(type)}/${id}/restore/`, {});
    setTrashItemsByType(type, getTrashItemsByType(type).filter((i) => i.id !== id));
    writeOverview(adjustCount(readOverview(), type, -1));
    return { ok: true };
  } catch (err) { return { ok: false, error: err }; }
}

export async function permanentDeleteTrashItemAsync(type, id) {
  try {
    await api.delete(`/trash/${apiType(type)}/${id}/?force=true`);
    setTrashItemsByType(type, getTrashItemsByType(type).filter((i) => i.id !== id));
    writeOverview(adjustCount(readOverview(), type, -1));
    return { ok: true };
  } catch (err) {
    console.error("[trashStore] permanent delete failed:", {
      url: `/trash/${apiType(type)}/${id}/?force=true`,
      status: err?.status,
      data: err?.data,
    });
    return { ok: false, error: err };
  }
}

export async function emptyTrashByTypeAsync(type) {
  try {
    const data = await api.post(`/trash/${apiType(type)}/empty/?force=true`, {
      confirm: "DELETE ALL",
    });
    setTrashItemsByType(type, []);
    writeOverview(adjustCount(readOverview(), type, "all"));
    if (data?.skipped) {
      fetchTrashItemsAsync(type, { force: true });
      hydrateTrashOverviewFromApi({ force: true });
    }
    return { ok: true, data };
  } catch (err) { return { ok: false, error: err }; }
}

export async function emptyTrashAsync() {
  try {
    const data = await api.post("/trash/empty/?force=true", {
      confirm: "DELETE ALL",
    });
    writeItems({});
    writeOverview({
      ...EMPTY_OVERVIEW,
      others: [],
      backendTypes: readOverview().backendTypes || {},
      protectedTypes: readOverview().protectedTypes || [],
      lastUpdated: new Date().toISOString(),
    });
    hydrateTrashOverviewFromApi({ force: true });
    return { ok: true, data };
  } catch (err) { return { ok: false, error: err }; }
}

export function useTrashOverview() {
  const [o, setO] = useState(() => readOverview());
  useEffect(() => {
    hydrateTrashOverviewFromApi();
    const sync = () => setO(readOverview());
    window.addEventListener("storage", sync);
    window.addEventListener(EV, sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener(EV, sync);
    };
  }, []);
  return o;
}
export function useHasTrash() { return useTrashOverview().total > 0; }
export function useTrashItemsState(type) {
  const [items, setItems] = useState(() => (type ? getTrashItemsByType(type) : []));
  const [loading, setLoading] = useState(!!type);
  const [error, setError] = useState(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!type) {
      setItems([]);
      setLoading(false);
      setError(null);
      return undefined;
    }
    let alive = true;
    setItems(getTrashItemsByType(type));
    setLoading(true);
    setError(null);
    fetchTrashItemsAsync(type).then((r) => {
      if (!alive) return;
      if (r.ok) setItems(r.items);
      else setError(r.error || new Error("Failed"));
      setLoading(false);
    });
    const sync = () => setItems(getTrashItemsByType(type));
    window.addEventListener("storage", sync);
    window.addEventListener(EV, sync);
    return () => {
      alive = false;
      window.removeEventListener("storage", sync);
      window.removeEventListener(EV, sync);
    };
  }, [type, tick]);

  const reload = () => setTick((n) => n + 1);
  return { items, loading, error, reload };
}
export function useTrashItems(type) { return useTrashItemsState(type).items; }

// ============================================================
// RECYCLE BIN
// ============================================================
const HISTORY_KEY = "sokomkononi_recycle_history_v1";
const HISTORY_EV = "sokomkononi:recycle-history-updated";

function _readHistory() {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    const p = raw ? JSON.parse(raw) : [];
    return Array.isArray(p) ? p : [];
  } catch { return []; }
}

function _writeHistory(list) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, 500)));
  window.dispatchEvent(new Event(HISTORY_EV));
}

export function getRecycleHistory() {
  return _readHistory();
}

export function recordRecycleAction({ type, id, name, action, actor }) {
  const entry = {
    id: `rh_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    type, itemId: id, name,
    action,
    actor: actor || "Admin",
    at: new Date().toISOString(),
  };
  _writeHistory([entry, ..._readHistory()]);
  return entry;
}

export function clearRecycleHistory() {
  _writeHistory([]);
}

const _origRestore = restoreTrashItemAsync;
export async function restoreTrashItemAsyncWithHistory(type, id) {
  const item = getTrashItem(type, id);
  const res = await _origRestore(type, id);
  if (res.ok) recordRecycleAction({ type, id, name: item?.name, action: "restored" });
  return res;
}