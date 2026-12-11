// ============================================================
// bannerAdsStore.js — API-only via /api/banners/
//
// Marekebisho (cache-first):
//  - BANNERS_TTL_MS = dakika 5.
//  - hydrateBannerAdsFromApi: cache-first; 429 → cache.
// ============================================================
import { useEffect, useState } from "react";
import { api } from "../api/client";

const KEY = "sokomkononi_banner_ads_v1";
const HYDRATED_AT_KEY = "sokomkononi_banners_at";
const EV = "sokomkononi:banner-ads-updated";

const BANNERS_TTL_MS = 5 * 60 * 1000; // dakika 5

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
  } catch { return []; }
}
function write(list) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(KEY, JSON.stringify(list));
  window.dispatchEvent(new Event(EV));
}
export function isBannerActive(b) {
  if (!b || b.active === false) return false;
  return !b.expiresAt || new Date(b.expiresAt).getTime() > Date.now();
}
export function getBannerAds() { return read(); }
export function getActiveBannerAds() { return read().filter(isBannerActive); }
export function bannerDaysRemaining(b) {
  if (!isBannerActive(b)) return 0;
  return Math.max(1, Math.ceil((new Date(b.expiresAt).getTime() - Date.now()) / 86400000));
}
function norm(raw) {
  if (!raw) return null;
  const nestedListing = raw.listing && typeof raw.listing === "object" ? raw.listing : null;
  return {
    id: raw.id,
    listingId:
      nestedListing?.id ??
      raw.listingId ??
      raw.listing_id ??
      (typeof raw.listing === "number" || typeof raw.listing === "string" ? raw.listing : null),
    listingTitle: raw.listingTitle ?? raw.listing_title ?? "",
    category: raw.category || "",
    location: raw.location || "",
    price: Number(raw.price) || 0,
    sellerName: raw.sellerName ?? raw.seller_name ?? "",
    createdAt: raw.created_at,
    expiresAt: raw.expires_at,
    active: !!raw.active,
  };
}

let _bannersInFlight = null;

async function _hydrateBannersImpl({ force = false } = {}) {
  // Cache-first.
  if (!force) {
    const lastAt = readTimestamp(HYDRATED_AT_KEY);
    const existing = read();
    if (existing.length > 0 && Date.now() - lastAt < BANNERS_TTL_MS) {
      return { ok: true, cached: true, count: existing.length };
    }
  }

  if (_bannersInFlight) return _bannersInFlight;

  _bannersInFlight = (async () => {
    try {
      const d = await api.get("/banners/?page_size=200");
      const list = Array.isArray(d) ? d : d?.results || [];
      write(list.map(norm).filter(Boolean));
      writeTimestamp(HYDRATED_AT_KEY);
      return { ok: true, count: list.length };
    } catch (err) {
      if (err?.status === 429 && read().length > 0) {
        return { ok: true, cached: true, count: read().length };
      }
      return { ok: false, error: err };
    } finally {
      _bannersInFlight = null;
    }
  })();

  return _bannersInFlight;
}

export function hydrateBannerAdsFromApi(...args) {
  return _hydrateBannersImpl(...args);
}

export async function createBannerAdAsync(listingId, payment_reference = "") {
  try {
    const raw = await api.post("/banners/", { listing: listingId });
    const b = norm(raw);
    write([b, ...getBannerAds()]);
    return { ok: true, banner: b };
  } catch (err) { return { ok: false, error: err }; }
}

export async function payBannerAdAsync(bannerId, body = {}) {
  if (!bannerId) return { ok: false, error: new Error("bannerId required") };
  const safeBody = body && typeof body === "object" ? body : {};
  try {
    const raw = await api.post(`/banners/${bannerId}/pay/`, {
      ...safeBody,
      payment_reference: safeBody.payment_reference || `BAN-${Date.now()}`,
    });
    const updated = norm(raw) || null;
    if (updated) {
      write(getBannerAds().map((b) => (b.id === bannerId ? updated : b)));
    }
    return { ok: true, banner: updated };
  } catch (err) {
    return { ok: false, error: err };
  }
}

export async function removeBannerAdAsync(id) {
  try {
    await api.delete(`/banners/${id}/`);
    write(getBannerAds().filter((b) => b.id !== id));
    return { ok: true };
  } catch (err) { return { ok: false, error: err }; }
}

export function useBannerAds() {
  const [list, setList] = useState(() => read());
  useEffect(() => {
    hydrateBannerAdsFromApi();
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
let _bannerSyncSubscribers = 0;
let _bannerSyncInterval = null;

export function useActiveBannerAds() {
  const [list, setList] = useState(() => getActiveBannerAds());
  useEffect(() => {
    hydrateBannerAdsFromApi();
    const sync = () => setList(getActiveBannerAds());
    window.addEventListener("storage", sync);
    window.addEventListener(EV, sync);

    _bannerSyncSubscribers++;
    if (_bannerSyncInterval == null) {
      _bannerSyncInterval = setInterval(() => {
        window.dispatchEvent(new Event(EV));
      }, 60000);
    }

    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener(EV, sync);
      _bannerSyncSubscribers = Math.max(0, _bannerSyncSubscribers - 1);
      if (_bannerSyncSubscribers <= 0 && _bannerSyncInterval != null) {
        clearInterval(_bannerSyncInterval);
        _bannerSyncInterval = null;
      }
    };
  }, []);
  return list;
}