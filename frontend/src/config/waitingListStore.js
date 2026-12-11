// ============================================================
// waitingListStore.js — API-only via /api/waiting-list/
//
// Marekebisho (cache-first):
//  - WAITING_TTL_MS = dakika 2.
//  - hydrateWaitingListFromApi: cache-first; 429 → cache.
// ============================================================
import { useCallback, useEffect, useState } from "react";
import { waitingListApi } from "../api/waitingList.js";
import { getAccessToken } from "../api/client.js";

const KEY = "sokomkononi_waiting_list_v1";
const HYDRATED_AT_KEY = "sokomkononi_waiting_list_at";
const EV = "sokomkononi:waiting-list-updated";

const WAITING_TTL_MS = 2 * 60 * 1000; // dakika 2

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

function read() {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return [];
    const p = JSON.parse(raw);
    return Array.isArray(p) ? p : [];
  } catch {
    return [];
  }
}
function write(list) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(KEY, JSON.stringify(list));
  window.dispatchEvent(new Event(EV));
}
function norm(raw) {
  if (!raw) return null;
  const listing = raw.listing || {};
  return {
    id: raw.id,
    listingId: listing.id,
    property: listing.title || "",
    category: listing.category?.slug || listing.category || null,
    price: Number(listing.price) || 0,
    location: listing.location || "",
    status: (raw.status || "WAITING").toLowerCase(),
    position: raw.position ?? null,
    joinedAt: raw.joined_at,
    notifiedAt: raw.notified_at,
    respondBy: raw.respond_by,
    reservationExpiresAt: raw.reservation_expires_at,
    updatedAt: raw.updated_at,
  };
}

export function getWaitingList() {
  return read();
}
export function getWaitingListEntry(id) {
  return read().find((e) => e.id === id) || null;
}
export function getWaitingListForListing(id) {
  return read().filter((e) => e.listingId === id);
}

let _hydrateInFlight = null;

export async function hydrateWaitingListFromApi({ force = false } = {}) {
  if (!force) {
    const lastAt = readTimestamp(HYDRATED_AT_KEY);
    const existing = read();
    if (existing.length > 0 && Date.now() - lastAt < WAITING_TTL_MS) {
      return { ok: true, count: existing.length, cached: true };
    }
  }

  if (_hydrateInFlight) return _hydrateInFlight;

  _hydrateInFlight = (async () => {
    try {
      const data = await waitingListApi.mine();
      const list = Array.isArray(data) ? data : data?.results || [];
      const normalized = list.map(norm).filter(Boolean);
      write(normalized);
      writeTimestamp(HYDRATED_AT_KEY);
      return { ok: true, count: normalized.length };
    } catch (err) {
      if (err?.status === 429 && read().length > 0) {
        return { ok: true, count: read().length, cached: true };
      }
      return { ok: false, error: err };
    } finally {
      _hydrateInFlight = null;
    }
  })();

  return _hydrateInFlight;
}

export async function joinWaitingListAsync(listingId) {
  if (!listingId) return { ok: false, error: new Error("listingId required") };
  try {
    const raw = await waitingListApi.join(listingId);
    const created = norm(raw);
    const current = read().filter((e) => e.listingId !== listingId);
    if (created) write([created, ...current]);
    return { ok: true, entry: created };
  } catch (err) {
    return { ok: false, error: err };
  }
}

export async function leaveWaitingListAsync(id) {
  try {
    await waitingListApi.leave(id);
    write(read().filter((e) => e.id !== id));
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err };
  }
}

export function joinWaitingList(listingId) {
  return joinWaitingListAsync(listingId);
}
export function leaveWaitingList(id) {
  return leaveWaitingListAsync(id);
}

export function useWaitingList() {
  const [list, setList] = useState(() => read());
  useEffect(() => {
    let hasToken = false;
    try { hasToken = Boolean(getAccessToken()); } catch {}
    if (!hasToken) return undefined;
    hydrateWaitingListFromApi();
    const sync = () => setList(read());
    window.addEventListener("storage", sync);
    window.addEventListener(EV, sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener(EV, sync);
    };
  }, []);
  return list;
}
export function useWaitingListForListing(id) {
  const list = useWaitingList();
  return id ? list.filter((e) => e.listingId === id) : [];
}
export function useWaitingListCount() {
  return useWaitingList().length;
}

export function useWaitingListState() {
  const [state, setState] = useState({ list: read(), loading: true, error: null });
  const refresh = useCallback(async () => {
    const res = await hydrateWaitingListFromApi({ force: true });
    setState({
      list: read(),
      loading: false,
      error: res.ok ? null : (res.error?.message || "Failed to load waitlist"),
    });
    return res;
  }, []);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const res = await hydrateWaitingListFromApi();
      if (cancelled) return;
      setState({
        list: read(),
        loading: false,
        error: res.ok ? null : (res.error?.message || "Failed to load waitlist"),
      });
    })();
    const sync = () => setState((s) => ({ ...s, list: read() }));
    window.addEventListener("storage", sync);
    window.addEventListener(EV, sync);
    return () => {
      cancelled = true;
      window.removeEventListener("storage", sync);
      window.removeEventListener(EV, sync);
    };
  }, []);
  return { ...state, refresh };
}