// ============================================================
// recentlyViewedStore.js — local only (hakuna endpoint ya backend)
//
// Marekebisho:
//  - Key ni YA KILA MTUMIAJI (`smk_rv_v2_u<id>` / `smk_rv_v2_anon`).
//  - Prefix `smk_` HAIANZI na `sokomkononi_`, kwa hiyo wipeDataCachesOnLogin /
//    wipeUserScopedCaches / hardReset (zinafuta `sokomkononi_*`) hazifuti
//    historia hii tena. Awali kila login/logout/401/hitilafu ya mtandao
//    ilifuta kila kitu.
//  - trackViewed inakataa: tangazo la mmiliki mwenyewe, na tangazo lisilo
//    la umma (status nje ya live/reserved) likipewa object.
//  - ids zote zinahifadhiwa kama string (hakuna tena `1` vs `"1"`).
//  - removeViewedMany(ids) kwa kuondoa ids zisizopatikana tena.
// ============================================================
import { useEffect, useState } from "react";
import { getCurrentUser } from "./authStore.js";

const KEY_PREFIX = "smk_rv_v2_";
const LEGACY_KEY = "sokomkononi_recently_viewed_v1";
const UPDATE_EVENT = "sokomkononi:recently-viewed-updated";
const AUTH_EVENT = "sokomkononi:auth-updated";
const MAX_ITEMS = 20;
const VIEWABLE_STATUSES = ["live", "reserved"];

export const SEED_RECENTLY_VIEWED = [];

function currentUserId() {
  try {
    const u = getCurrentUser();
    return u?.id != null ? String(u.id) : null;
  } catch {
    return null;
  }
}

function storageKey(uid = currentUserId()) {
  return `${KEY_PREFIX}${uid ? `u${uid}` : "anon"}`;
}

function readFromStorage() {
  if (typeof window === "undefined") return SEED_RECENTLY_VIEWED;
  try {
    const raw = window.localStorage.getItem(storageKey());
    if (!raw) return SEED_RECENTLY_VIEWED;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return SEED_RECENTLY_VIEWED;
    // Dedupe + string; hifadhi mpangilio (mpya kwanza).
    const seen = new Set();
    const out = [];
    for (const v of parsed) {
      const id = String(v);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      out.push(id);
    }
    return out;
  } catch {
    return SEED_RECENTLY_VIEWED;
  }
}

function saveAll(list) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(storageKey(), JSON.stringify(list));
  } catch {
    /* quota / private mode — usivunje UI */
  }
  window.dispatchEvent(new Event(UPDATE_EVENT));
}

// Key ya zamani ilikuwa ya kifaa chote (bila mtumiaji) — usiihamishe kwa
// mtumiaji asiyejulikana; ifute tu.
if (typeof window !== "undefined") {
  try { window.localStorage.removeItem(LEGACY_KEY); } catch { /* noop */ }
}

export function getRecentlyViewed() {
  return readFromStorage();
}

/**
 * trackViewed(listing | id)
 *  - object ({ id, status, sellerId }): inakagua mmiliki + status ya umma.
 *  - id tupu: inahifadhi (utangamano wa nyuma), lakini UI ya kuonyesha
 *    bado huchuja kwa listings halisi zilizopatikana.
 */
export function trackViewed(listingOrId) {
  const isObj = listingOrId && typeof listingOrId === "object";
  const rawId = isObj ? listingOrId.id : listingOrId;
  if (rawId == null || rawId === "") return getRecentlyViewed();
  const id = String(rawId);
  if (id.startsWith("temp_")) return getRecentlyViewed();

  if (isObj) {
    const uid = currentUserId();
    const sellerId =
      listingOrId.sellerId ?? listingOrId.seller_id ?? listingOrId.seller?.id ?? null;
    if (uid && sellerId != null && String(sellerId) === uid) {
      return getRecentlyViewed(); // mmiliki hajitazami mali yake mwenyewe
    }
    if (
      listingOrId.status &&
      !VIEWABLE_STATUSES.includes(String(listingOrId.status).toLowerCase())
    ) {
      return getRecentlyViewed();
    }
  }

  const current = getRecentlyViewed();
  if (current[0] === id) return current; // hakuna mabadiliko
  const next = [id, ...current.filter((x) => x !== id)].slice(0, MAX_ITEMS);
  saveAll(next);
  return next;
}

export function removeViewed(listingId) {
  const id = String(listingId);
  const next = getRecentlyViewed().filter((x) => x !== id);
  saveAll(next);
  return next;
}

export function removeViewedMany(ids = []) {
  const drop = new Set((ids || []).map((x) => String(x)));
  if (!drop.size) return getRecentlyViewed();
  const current = getRecentlyViewed();
  const next = current.filter((x) => !drop.has(x));
  if (next.length !== current.length) saveAll(next);
  return next;
}

export function clearRecentlyViewed() {
  saveAll([]);
  return [];
}

export function useRecentlyViewedIds() {
  const [ids, setIds] = useState(() => getRecentlyViewed());

  useEffect(() => {
    const sync = () => setIds(getRecentlyViewed());
    sync(); // mtumiaji anaweza kuwa amebadilika kabla ya mount
    window.addEventListener("storage", sync);
    window.addEventListener(UPDATE_EVENT, sync);
    window.addEventListener(AUTH_EVENT, sync); // login/logout => key nyingine
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener(UPDATE_EVENT, sync);
      window.removeEventListener(AUTH_EVENT, sync);
    };
  }, []);

  return ids;
}

export function useRecentlyViewedCount() {
  return useRecentlyViewedIds().length;
}
