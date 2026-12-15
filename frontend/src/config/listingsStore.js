// ============================================================
// listingsStore.js
//
// Marekebisho (cache-first + dedupe):
//  - hydrateListingsFromApi: cache-first (TTL dakika 5).
//  - fetchMyListingsFromApi: cache-first (TTL dakika 2) + dedupe.
//  - fetchListingDetailAsync: dedupe ya in-flight requests.
//  - Cache inaisha kwa TTL au kwa `force: true`.
//  - 429 handling: usifute cache; rudisha cache iliyopo.
//
// ✅ v2: normalizeListingFromApi inasoma admin pause flags:
//    boost_paused_by_admin, leading_paused_by_admin, banner_paused_by_admin.
//    Hizi zinatumika kwenye homepage kuondoa/ kurudisha promotion papo hapo.
// ============================================================
import { useEffect, useMemo, useRef, useState } from "react";
import { getPlatformPolicy } from "./systemSettingsStore.js";
import { listingsApi } from "../api/listings.js";
import { authApi } from "../api/auth.js";
import { api } from "../api/client.js";
import { getSeedKeyFromSlug } from "./categoriesStore.js";
import { pickImageUrl, resolveImageUrl } from "../pages/dashboard/components/shared.js";

const PUBLIC_KEY = "sokomkononi_listings_public_v1";
const MINE_KEY = "sokomkononi_listings_mine_v1";
const LEGACY_KEY = "sokomkononi_listings_v1";
const UPDATE_EVENT = "sokomkononi:listings-updated";

// ── Cache timestamps ──────────────────────────────────────
const PUBLIC_HYDRATED_AT_KEY = "sokomkononi_listings_public_at";
const MINE_FETCHED_AT_KEY = "sokomkononi_listings_mine_at";
const PUBLIC_HYDRATE_TTL_MS = 5 * 60 * 1000;   // dakika 5
const MINE_FETCH_TTL_MS = 2 * 60 * 1000;       // dakika 2

export const LISTING_LIFETIME_DAYS_FALLBACK = 60;

export const LISTING_STATUS_MAP = {
  live: "LIVE",
  paused: "PAUSED",
  reserved: "RESERVED",
  sold: "SOLD",
  expired: "ARCHIVED",
  pending_approval: "PENDING_APPROVAL",
  in_review: "PENDING_APPROVAL",
  pending_payment: "DRAFT",
  rejected: "REJECTED",
  needs_edit: "NEEDS_EDIT",
  approved_pending_payment: "APPROVED_PENDING_PAYMENT",
  paid_pending_approval: "PAID_PENDING_APPROVAL",
};

const API_TO_FRONTEND_STATUS = {
  live: "live",
  paused: "paused",
  reserved: "reserved",
  sold: "sold",
  expired: "expired",
  in_review: "in_review",
  pending_approval: "pending_approval",
  pending_payment: "pending_payment",
  rejected: "rejected",
  needs_edit: "needs_edit",
  approved_pending_payment: "approved_pending_payment",
  paid_pending_approval: "paid_pending_approval",
  active: "live",
  archived: "paused",
  draft: "pending_payment",
  pending_review: "pending_approval",
  LIVE: "live",
  PAUSED: "paused",
  RESERVED: "reserved",
  SOLD: "sold",
  EXPIRED: "expired",
  IN_REVIEW: "in_review",
  PENDING_PAYMENT: "pending_payment",
  REJECTED: "rejected",
  AVAILABLE: "live",
  ARCHIVED: "paused",
  DRAFT: "pending_payment",
  PENDING_APPROVAL: "pending_approval",
  REJECT: "rejected",
  NEEDS_EDIT: "needs_edit",
  APPROVED_PENDING_PAYMENT: "approved_pending_payment",
  PAID_PENDING_APPROVAL: "paid_pending_approval",
};

// ============================================================
// SAFE HELPERS
// ============================================================
function safeStr(v) {
  if (v == null) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return "";
  if (typeof v === "object") {
    if (typeof v.slug === "string") return v.slug;
    if (typeof v.key === "string") return v.key;
    if (typeof v.name === "string") return v.name;
    if (typeof v.sw === "string") return v.sw;
    if (typeof v.en === "string") return v.en;
  }
  return "";
}

function toApiPatch(patch) {
  if (!patch || !patch.status) return patch;
  return { ...patch, status: LISTING_STATUS_MAP[patch.status] || patch.status };
}

function toFrontendPatch(patch) {
  if (!patch || !patch.status) return patch;
  return { ...patch, status: API_TO_FRONTEND_STATUS[patch.status] || patch.status };
}

function getListingLifetimeDays() {
  try {
    const policy = getPlatformPolicy();
    const days = Number(policy?.listingLifetimeDays);
    if (Number.isFinite(days) && days >= 1) return days;
  } catch { /* noop */ }
  return LISTING_LIFETIME_DAYS_FALLBACK;
}

function computeExpiresAt() {
  return new Date(Date.now() + getListingLifetimeDays() * 86400000).toISOString();
}

export const SEED_LISTINGS = [];

function readKey(key) {
  if (typeof window === "undefined") return SEED_LISTINGS;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return SEED_LISTINGS;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : SEED_LISTINGS;
  } catch { return SEED_LISTINGS; }
}
function emit() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(UPDATE_EVENT));
}
function writeKey(key, list, silent = false) {
  if (typeof window === "undefined") return;
  try { window.localStorage.setItem(key, JSON.stringify(list)); }
  catch (err) { console.warn("[listingsStore] storage write failed:", err); }
  if (!silent) emit();
}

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

if (typeof window !== "undefined") {
  try { window.localStorage.removeItem(LEGACY_KEY); } catch { /* noop */ }
}

function snapshot() { return { pub: readKey(PUBLIC_KEY), mine: readKey(MINE_KEY) }; }
function restore(snap) {
  writeKey(PUBLIC_KEY, snap.pub, true);
  writeKey(MINE_KEY, snap.mine, true);
  emit();
}
function mutateBoth(fn) {
  writeKey(PUBLIC_KEY, fn(readKey(PUBLIC_KEY)), true);
  writeKey(MINE_KEY, fn(readKey(MINE_KEY)), true);
  emit();
}

export function getPublicListings() { return readKey(PUBLIC_KEY); }
export function getMyListings() { return readKey(MINE_KEY); }
export function savePublicListings(listings) { writeKey(PUBLIC_KEY, listings); }
export function saveMyListings(listings) { writeKey(MINE_KEY, listings); }

export function getListings() {
  const map = new Map();
  readKey(PUBLIC_KEY).forEach((l) => map.set(String(l.id), l));
  readKey(MINE_KEY).forEach((l) => map.set(String(l.id), l));
  return Array.from(map.values());
}
export function saveListings(listings) { saveMyListings(listings); }

export function addListing(listing) {
  const withExpiry = listing.expiresAt ? listing : { ...listing, expiresAt: computeExpiresAt() };
  saveMyListings([withExpiry, ...readKey(MINE_KEY)]);
  return getListings();
}
export function removeListing(id) {
  mutateBoth((list) => list.filter((l) => String(l.id) !== String(id)));
  return getListings();
}
export function updateListing(id, patch) {
  mutateBoth((list) => list.map((l) => (String(l.id) === String(id) ? { ...l, ...patch } : l)));
  return getListings();
}
export function decideListing(id, status, reason = "") {
  const listing = getListing(id);
  const patch = { status };
  if (status === "live" && listing && !listing.expiresAt) patch.expiresAt = computeExpiresAt();
  if (status === "rejected" && reason) patch.rejectionReason = reason;
  return updateListing(id, patch);
}
export function findListingByTitle(title) {
  if (!title) return null;
  return getListings().find((l) => l.title === title) || null;
}
export function updateListingByTitle(title, patch) {
  const listing = findListingByTitle(title);
  if (!listing) return getListings();
  return updateListing(listing.id, patch);
}
export function getListing(id) {
  return getListings().find((l) => String(l.id) === String(id)) || null;
}
export function checkListingExpiry() { return getListings(); }
export function checkListingExpiringSoon() { return getListings(); }
export function pauseListing(id) {
  return updateListing(id, { status: "paused", pausedAt: new Date().toISOString() });
}
export function unpauseListing(id) { return updateListing(id, { status: "live", pausedAt: null }); }
export function markAsSold(id) {
  return updateListing(id, { status: "sold", soldAt: new Date().toISOString() });
}

// ============================================================
// DUPLICATE DETECTION
// ============================================================
function normalizeForCompare(str) {
  return String(str || "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[^\w\s\u00C0-\u024F\u1E00-\u1EFF]/g, "");
}

export function checkDuplicateListing({
  title,
  price,
  location,
  category,
  sellerId,
  windowDays = 30,
}) {
  if (!title || !sellerId) return { isDuplicate: false, existing: null };

  const all = getListings();
  const normalizedTitle = normalizeForCompare(title);
  const normalizedLocation = normalizeForCompare(location);
  const priceNum = Number(price) || 0;

  const cutoff = Date.now() - windowDays * 24 * 60 * 60 * 1000;

  for (const listing of all) {
    if (String(listing.sellerId) !== String(sellerId)) continue;
    if (listing.postedAt && new Date(listing.postedAt).getTime() < cutoff) continue;
    if (listing.status === "deleted" || listing.status === "rejected") continue;

    const sameTitle = normalizeForCompare(listing.title) === normalizedTitle;
    const sameLocation =
      normalizeForCompare(listing.location) === normalizedLocation;
    const sameCategory = String(listing.category) === String(category);
    const samePrice = Math.abs((Number(listing.price) || 0) - priceNum) < 1;

    if (sameTitle && sameLocation && sameCategory && samePrice) {
      return { isDuplicate: true, existing: listing };
    }
  }

  return { isDuplicate: false, existing: null };
}

export async function checkDuplicateListingAsync({
  title,
  price,
  location,
  category,
  windowDays = 30,
}) {
  try {
    const res = await api.post("/listings/check-duplicate/", {
      title,
      price,
      location,
      category,
      window_days: windowDays,
    });
    return {
      ok: true,
      isDuplicate: !!res?.is_duplicate,
      existing: res?.existing || null,
      source: "backend",
    };
  } catch (err) {
    if (err?.status === 404 || err?.status === 405) {
      console.warn(
        "[listingsStore] /listings/check-duplicate/ haipo — tumia local check"
      );
      try {
        const me = await authApi.me();
        const sellerId = me?.id;
        if (!sellerId) return { ok: true, isDuplicate: false, existing: null, source: "local" };

        const local = checkDuplicateListing({
          title,
          price,
          location,
          category,
          sellerId,
          windowDays,
        });
        return { ok: true, ...local, source: "local" };
      } catch (authErr) {
        return { ok: false, error: authErr };
      }
    }
    return { ok: false, error: err };
  }
}

function useStoreValue(getter) {
  const [value, setValue] = useState(() => getter());
  useEffect(() => {
    const sync = () => setValue(getter());
    window.addEventListener("storage", sync);
    window.addEventListener(UPDATE_EVENT, sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener(UPDATE_EVENT, sync);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return value;
}

export function useListings() { return useStoreValue(getListings); }
export function useMyListings() { return useStoreValue(getMyListings); }

// ============================================================
// usePublicListings
// "sold" IMEONDOLEWA — haionekani kwenye kurasa za umma.
// ============================================================
export function usePublicListings() {
  const listings = useStoreValue(getPublicListings);
  return useMemo(
    () =>
      listings.filter(
        (l) =>
          l.status === "live" ||
          l.status === "reserved"
      ),
    [listings]
  );
}

// ============================================================
// useListingsByIds(ids, { onMissing })
// Inarudisha listings (hali yoyote ya umma, pamoja na sold) kwa ids
// zilizopewa. Zisizopo kwenye store zinaombwa kwa request MOJA
// (`?ids=`), bila kuongeza `views_count` (haipitii detail endpoint).
// `onMissing(ids)` inaitwa TU kwa ids ambazo seva ilijibu vizuri lakini
// hazikurudishwa (si za umma / zimefutwa).
// Inahitaji backend `ids` filter; kama seva inapuuza `ids` (inarudisha
// zaidi ya tulizoomba) hatuhukumu chochote kuwa "missing".
// ============================================================
export function useListingsByIds(ids, { onMissing } = {}) {
  const all = useStoreValue(getPublicListings);
  const idList = useMemo(
    () => Array.from(new Set((ids || []).map((x) => String(x)).filter(Boolean))),
    [ids]
  );
  const idKey = idList.join(",");

  const found = useMemo(() => {
    const byId = new Map(all.map((l) => [String(l.id), l]));
    return idList.map((id) => byId.get(id)).filter(Boolean);
  }, [all, idKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const attemptedRef = useRef(new Set());
  const onMissingRef = useRef(onMissing);
  onMissingRef.current = onMissing;

  useEffect(() => {
    if (!idList.length) return undefined;
    const have = new Set(getPublicListings().map((l) => String(l.id)));
    const missing = idList.filter(
      (id) => !have.has(id) && !attemptedRef.current.has(id)
    );
    if (!missing.length) return undefined;
    missing.forEach((id) => attemptedRef.current.add(id));

    let cancelled = false;
    (async () => {
      const res = await mergeListingsFromApi({
        ids: missing.join(","),
        page_size: missing.length,
      });
      if (cancelled || !res.ok) {
        // Ruhusu jaribio jingine baadaye (mtandao ulikatika).
        missing.forEach((id) => attemptedRef.current.delete(id));
        return;
      }
      // Seva ilipuuza `ids` => usihukumu.
      if (res.count > missing.length) return;
      const now = new Set(getPublicListings().map((l) => String(l.id)));
      const gone = missing.filter((id) => !now.has(id));
      if (gone.length) onMissingRef.current?.(gone);
    })();
    return () => { cancelled = true; };
  }, [idKey, all.length]); // eslint-disable-line react-hooks/exhaustive-deps

  return found;
}

export function useLiveListings() {
  const listings = useStoreValue(getPublicListings);
  return useMemo(() => listings.filter((l) => l.status === "live"), [listings]);
}
export function useListing(id) {
  const listings = useStoreValue(getListings);
  if (!id) return null;
  return listings.find((l) => String(l.id) === String(id)) || null;
}

export function useMyListingsSync({ pollMs = 60000 } = {}) {
  useEffect(() => {
    const refresh = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      fetchMyListingsFromApi();
    };
    refresh();
    const onVisible = () => { if (document.visibilityState === "visible") refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    const timer = setInterval(() => {
      const WAITING = ["in_review", "pending_approval", "paid_pending_approval"];
      const hasPending = readKey(MINE_KEY).some((l) => WAITING.includes(l.status));
      if (hasPending) refresh();
    }, pollMs);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      clearInterval(timer);
    };
  }, [pollMs]);
}

export function useHydratePublicListings() {
  useEffect(() => { hydrateListingsFromApi(); }, []);
}

export function sweepGhostListings() {
  if (typeof window === "undefined") return;
  try {
    const now = Date.now();
    const mine = readKey(MINE_KEY);
    const cleaned = mine.filter((l) => {
      if (!String(l.id || "").startsWith("temp_")) return true;
      const age = now - new Date(l.postedAt || 0).getTime();
      return age < 30 * 1000;
    });
    if (cleaned.length !== mine.length) {
      console.warn("[listingsStore] purged", mine.length - cleaned.length, "stale temp_ listing(s)");
      writeKey(MINE_KEY, cleaned, true);
      emit();
    }
  } catch { /* noop */ }
}

export function normalizeListingFromApi(raw, fallbackStatus = "pending_approval") {
  if (!raw) return null;

  let photos = [];
  if (Array.isArray(raw.photos)) photos = raw.photos;
  else if (Array.isArray(raw.images)) photos = raw.images;
  else if (Array.isArray(raw.gallery)) photos = raw.gallery;

  photos = photos
    .map((img) => {
      if (typeof img === "string") return img;
      if (!img) return null;
      const base = img.image_url || img.url || img.image || img.src || null;
      if (!base) return null;
      return {
        image_url: base,
        thumb:  img.thumb  || img.thumb_url  || null,
        card:   img.card   || img.card_url   || null,
        detail: img.detail || img.detail_url || null,
        large:  img.large  || img.large_url  || null,
      };
    })
    .filter(Boolean);

  const singleImage = pickImageUrl(raw);
  if (singleImage) {
    const hasSingle = photos.some((p) =>
      typeof p === "string" ? p === singleImage : p.image_url === singleImage
    );
    if (!hasSingle) {
      const rawObj = raw.image || raw.primary_image || null;
      if (rawObj && typeof rawObj === "object") {
        photos.unshift({
          image_url: singleImage,
          thumb:  rawObj.thumb  || rawObj.thumb_url  || null,
          card:   rawObj.card   || rawObj.card_url   || null,
          detail: rawObj.detail || rawObj.detail_url || null,
          large:  rawObj.large  || rawObj.large_url  || null,
        });
      } else {
        photos.unshift(singleImage);
      }
    }
  }

  const categoryObj = raw.category;

  let rawCategorySlug = "";

  if (typeof categoryObj === "string") {
    rawCategorySlug = categoryObj;
  } else if (categoryObj && typeof categoryObj === "object") {
    rawCategorySlug =
      (typeof categoryObj.slug === "string" && categoryObj.slug) ||
      (typeof categoryObj.key === "string" && categoryObj.key) ||
      (typeof categoryObj.name === "string" && categoryObj.name) ||
      "";
  }

  if (!rawCategorySlug && raw.category_slug) {
    rawCategorySlug = String(raw.category_slug);
  }

  const category = rawCategorySlug
    ? (getSeedKeyFromSlug(rawCategorySlug) || rawCategorySlug)
    : null;

  let categoryId = null;
  if (categoryObj && typeof categoryObj === "object" && categoryObj.id != null) {
    const n = Number(categoryObj.id);
    if (Number.isFinite(n)) categoryId = n;
  } else if (raw.category_id != null) {
    const n = Number(raw.category_id);
    if (Number.isFinite(n)) categoryId = n;
  } else if (typeof categoryObj === "number") {
    const n = Number(categoryObj);
    if (Number.isFinite(n)) categoryId = n;
  }

  const rawStatus = raw.status ? String(raw.status).toUpperCase() : "";
  const status =
    API_TO_FRONTEND_STATUS[raw.status] ||
    API_TO_FRONTEND_STATUS[rawStatus] ||
    null;

  if (!status) {
    console.warn("[listingsStore] unknown status, skipping listing:", raw.status, raw.id);
    return null;
  }

  const sellerName =
    raw.seller_name ||
    raw.seller?.name ||
    (typeof raw.seller === "string" ? raw.seller : "");

  const futureDateOrNull = (v) => {
    if (!v) return null;
    const ms = new Date(v).getTime();
    return Number.isFinite(ms) && ms > Date.now() ? v : null;
  };
  const rawBoostedUntil = raw.boosted_until || raw.boostedUntil || null;
  const explicitBoostExpiry = raw.boostExpiresAt || rawBoostedUntil;
  const boostedUntil = futureDateOrNull(rawBoostedUntil);
  // Tarehe ya boost inatoka backend (boosted_until) pekee.
  const boostExpiresAt = futureDateOrNull(explicitBoostExpiry);
  const leadingExpiresAt = futureDateOrNull(
    raw.leading_expires_at || raw.leadingExpiresAt
  );

  const normalizeOne = (p) => {
    if (typeof p === "string") return resolveImageUrl(p);
    return {
      image_url: resolveImageUrl(p.image_url),
      thumb:  p.thumb  ? resolveImageUrl(p.thumb)  : null,
      card:   p.card   ? resolveImageUrl(p.card)   : null,
      detail: p.detail ? resolveImageUrl(p.detail) : null,
      large:  p.large  ? resolveImageUrl(p.large)  : null,
    };
  };

  const normalizedPhotos = photos.map(normalizeOne).filter(Boolean);

  const firstPhoto = normalizedPhotos[0] || null;
  const primaryPhoto =
    typeof firstPhoto === "string"
      ? firstPhoto
      : firstPhoto?.image_url || null;

  return {
    ...raw,
    id: raw.id ?? raw.pk,
    title: raw.title || raw.name || "",
    description: raw.description || "",
    price: Number(raw.price) || 0,
    category,
    categoryId,
    location: raw.location || raw.region || raw.address || "",
    attributes: raw.attributes || {},
    region: raw.region || raw.location || "",
    status,
    views: Number(raw.views_count ?? raw.views) || 0,
    reservationCount: Number(raw.reservation_count ?? raw.reservationCount) || 0,
    inquiries: Number(raw.inquiries) || 0,
    verified: Boolean(raw.verified ?? raw.is_verified),
    isFeatured: Boolean(raw.is_featured),
    isBoosted: Boolean(raw.is_boosted) && Boolean(boostExpiresAt),
    boostedUntil,
    boostExpiresAt,
    boostStartedAt:
      raw.boost_started_at || raw.boostStartedAt || raw.boosted_at || null,
    leadingExpiresAt,
    // ✅ Admin pause flags — homepage inafilter hizi
    boostPausedByAdmin: Boolean(
      raw.boost_paused_by_admin ?? raw.boostPausedByAdmin
    ),
    leadingPausedByAdmin: Boolean(
      raw.leading_paused_by_admin ?? raw.leadingPausedByAdmin
    ),
    bannerPausedByAdmin: Boolean(
      raw.banner_paused_by_admin ?? raw.bannerPausedByAdmin
    ),
    photos: normalizedPhotos,
    imageUrl: primaryPhoto,
    seller: sellerName || raw.seller,
    seller_name: sellerName,
    sellerId:
      raw.seller?.id ??
      raw.seller_id ??
      (typeof raw.seller === "number" ? raw.seller : null),
    postedAt: raw.created_at || raw.postedAt || new Date().toISOString(),
    expiresAt: raw.expires_at || raw.expiresAt || null,
    statusLabel: raw.status_label || raw.statusLabel || "",
    paymentStatus:
      raw.payment_status ||
      raw.paymentStatus ||
      (raw.listing_fee?.payment_status) ||
      "PENDING",
    paymentLabel:
      raw.payment_label ||
      raw.paymentLabel ||
      (raw.payment_status === "PAID" ? "Imelipwa" : "Haijalipwa"),
    feeAmount: (() => {
      const rawFee =
        raw.fee_amount ?? raw.feeAmount ?? raw.listing_fee?.amount ?? null;
      if (rawFee == null || rawFee === "") return null;
      const n = Number(rawFee);
      return Number.isFinite(n) ? n : null;
    })(),
    isPaid: Boolean(
      raw.is_paid ??
      raw.isPaid ??
      (raw.payment_status === "PAID" ||
       raw.listing_fee?.payment_status === "PAID")
    ),
    listingFee: Number(raw.listing_fee) || 0,
    rejectionReason: raw.rejection_reason || raw.rejectionReason || "",
    approvedAt: raw.approved_at || null,
    rejectedAt: raw.rejected_at || null,
  };
}

function extractList(data) {
  return Array.isArray(data) ? data : data?.results || [];
}

// Mali zilizounganishwa (merge) nje ya hydrate ya 200.
const EXTRAS_TTL_MS = 10 * 60 * 1000;
const _extras = new Map();

// ============================================================
// CACHE-FIRST HYDRATE — dakika 5
// ============================================================
let _hydrateInFlight = null;

export async function hydrateListingsFromApi({ force = false } = {}) {
  // Cache-first: kama tumeshahydrate dakika 5 zilizopita, usipige API.
  if (!force) {
    const lastAt = readTimestamp(PUBLIC_HYDRATED_AT_KEY);
    const existing = getPublicListings();
    if (lastAt > 0 && Date.now() - lastAt < PUBLIC_HYDRATE_TTL_MS) {
      return { source: "cache", count: existing.length, age: Date.now() - lastAt };
    }
  }

  // Dedupe: kama request ipo tayari, subiri.
  if (_hydrateInFlight) return _hydrateInFlight;

  _hydrateInFlight = (async () => {
    try {
      const data = await listingsApi.list({ page_size: 200 });
      const normalized = extractList(data).map((r) => normalizeListingFromApi(r)).filter(Boolean);
      const freshIds = new Set(normalized.map((l) => String(l.id)));
      const now = Date.now();
      const extras = [];
      for (const [id, e] of _extras) {
        if (now - e.at > EXTRAS_TTL_MS) _extras.delete(id);
        else if (!freshIds.has(id)) extras.push(e.listing);
      }
      savePublicListings(extras.length ? [...normalized, ...extras] : normalized);
      writeTimestamp(PUBLIC_HYDRATED_AT_KEY);
      return { source: "api", count: normalized.length, age: 0 };
    } catch (err) {
      console.warn("[listingsStore] hydrate failed:", err);
      // 429: usifute cache; rudisha cache iliyopo.
      const cached = getPublicListings();
      if (err?.status === 429 && cached.length > 0) {
        return { source: "cache-429", count: cached.length, age: Date.now() - readTimestamp(PUBLIC_HYDRATED_AT_KEY) };
      }
      return { source: "error", count: cached.length, age: 0, error: err };
    } finally {
      _hydrateInFlight = null;
    }
  })();

  return _hydrateInFlight;
}

export async function mergeListingsFromApi(params = {}) {
  try {
    const data = await listingsApi.list(params);
    const incoming = extractList(data)
      .map((r) => normalizeListingFromApi(r))
      .filter(Boolean);
    const byId = new Map(getPublicListings().map((l) => [String(l.id), l]));
    let added = 0;
    for (const l of incoming) {
      const k = String(l.id);
      if (!byId.has(k)) added += 1;
      const merged = { ...(byId.get(k) || {}), ...l };
      byId.set(k, merged);
      _extras.set(k, { listing: merged, at: Date.now() });
    }
    if (incoming.length) savePublicListings(Array.from(byId.values()));
    return {
      ok: true,
      added,
      count: incoming.length,
      hasNext: Boolean(data && !Array.isArray(data) && data.next),
    };
  } catch (err) {
    console.warn("[listingsStore] merge failed:", err);
    return { ok: false, added: 0, count: 0, hasNext: false, error: err };
  }
}

export function refreshLatestListingsFromApi() {
  return mergeListingsFromApi({ page: 1, page_size: 30, ordering: "-created_at" });
}

let _myListingsUserId = null;
let _myListingsInFlight = null;

async function _fetchMyListingsImpl({ refreshUser = false } = {}) {
  try {
    if (refreshUser || _myListingsUserId == null) {
      const me = await authApi.me();
      _myListingsUserId = me?.id ?? null;
    }
    if (!_myListingsUserId) return { source: "empty", count: 0 };

    // Requests 2 tu: mine (kurasa hadi 5) + unpaid. Seller anaona hali zote
    // za tangazo lake kwenye mine, kwa hiyo hatuhitaji ombi kwa kila status.
    const fetchMinePages = async () => {
      const out = [];
      for (let page = 1; page <= 5; page += 1) {
        const data = await listingsApi.mine(_myListingsUserId, { page_size: 200, page });
        out.push(data);
        if (Array.isArray(data) || !data?.next) break;
      }
      return out;
    };

    const [minePages, unpaid] = await Promise.all([
      fetchMinePages(),
      api.get("/listings/mine/unpaid/?page_size=200").catch(() => null),
    ]);
    const results = [...minePages, unpaid];

    const byId = new Map();
    for (const data of results) {
      if (!data) continue;
      const list = extractList(data);
      for (const raw of list) {
        const id = raw?.id ?? raw?.pk ?? raw?.listing_id ?? raw?.listingId;
        if (id == null) continue;
        byId.set(String(id), raw);
      }
    }

    const normalized = Array.from(byId.values())
      .map((r) => normalizeListingFromApi(r))
      .filter(Boolean);

    const localExisting = readKey(MINE_KEY);
    const fetchedIds = new Set(normalized.map((l) => String(l.id)));
    const now = Date.now();
    const GHOST_MS = 60 * 1000;
    const localOnly = localExisting.filter((l) => {
      const isTemp = String(l.id).startsWith("temp_");
      if (!isTemp) return false;
      const age = now - new Date(l.postedAt || 0).getTime();
      if (age > GHOST_MS) {
        console.warn("[listingsStore] dropping ghost temp_ listing", l.id, l.title);
        return false;
      }
      return true;
    });

    saveMyListings([...normalized, ...localOnly]);
    writeTimestamp(MINE_FETCHED_AT_KEY);
    return {
      source: normalized.length ? "api" : "empty",
      count: normalized.length,
      localOnly: localOnly.length,
    };
  } catch (err) {
    console.warn("[listingsStore] fetchMyListings failed:", err);
    return { source: "error", count: getMyListings().length, error: err };
  }
}

// ============================================================
// CACHE-FIRST MINE — dakika 2
// ============================================================
export function fetchMyListingsFromApi(opts = {}) {
  const { force = false } = opts || {};

  // Cache-first: kama tumefetch dakika 2 zilizopita, usipige API.
  if (!force) {
    const lastAt = readTimestamp(MINE_FETCHED_AT_KEY);
    const existing = getMyListings();
    if (lastAt > 0 && Date.now() - lastAt < MINE_FETCH_TTL_MS) {
      return Promise.resolve({
        source: "cache",
        count: existing.length,
        age: Date.now() - lastAt,
      });
    }
  }

  // Dedupe: kama request ipo tayari, subiri.
  if (_myListingsInFlight) {
    if (!force) return _myListingsInFlight;
    return _myListingsInFlight.then(() => fetchMyListingsFromApi({ force: true }));
  }

  _myListingsInFlight = _fetchMyListingsImpl(opts || {}).finally(() => {
    _myListingsInFlight = null;
  });
  return _myListingsInFlight;
}

export async function fetchFeaturedFromApi(params = {}) {
  try {
    const data = await listingsApi.featured({ page_size: 20, ...params });
    return {
      ok: true,
      listings: extractList(data).map((r) => normalizeListingFromApi(r)).filter(Boolean),
    };
  } catch (err) {
    console.warn("[listingsStore] fetchFeatured failed:", err);
    return { ok: false, error: err, listings: [] };
  }
}

export async function fetchByCategoryFromApi(categoryId, params = {}) {
  try {
    const data = await listingsApi.byCategory(categoryId, { page_size: 20, ...params });
    return {
      ok: true,
      listings: extractList(data).map((r) => normalizeListingFromApi(r)).filter(Boolean),
    };
  } catch (err) {
    console.warn("[listingsStore] fetchByCategory failed:", err);
    return { ok: false, error: err, listings: [] };
  }
}

export async function fetchPendingListingsAsync() {
  try {
    const data = await listingsApi.pending();
    const listings = extractList(data)
      .map((r) => normalizeListingFromApi(r, "pending_approval"))
      .filter(Boolean);
    return { ok: true, listings };
  } catch (err) {
    console.warn("[listingsStore] fetchPending failed:", err);
    return { ok: false, error: err, listings: [] };
  }
}

const API_STATUS_FOR_FILTER = {
  live: ["LIVE"],
  rejected: ["REJECTED"],
  in_review: ["PENDING_APPROVAL"],
  pending_approval: ["PENDING_APPROVAL"],
  paid_pending_approval: ["PAID_PENDING_APPROVAL"],
  pending_payment: ["PENDING_PAYMENT", "DRAFT"],
  paused: ["PAUSED", "ARCHIVED"],
  sold: ["SOLD"],
  reserved: ["RESERVED"],
  expired: ["EXPIRED"],
};

async function tryOneStatus(apiStatus, frontendStatus, params) {
  const data = await listingsApi.list({
    status: apiStatus, page_size: 200, ...params,
  });
  return extractList(data)
    .map((r) => normalizeListingFromApi(r, frontendStatus))
    .filter(Boolean);
}

export async function fetchListingsByStatusAsync(frontendStatus, params = {}) {
  const key = String(frontendStatus).toLowerCase();
  const candidates =
    API_STATUS_FOR_FILTER[key] ||
    [LISTING_STATUS_MAP[frontendStatus] || frontendStatus];

  const merged = new Map();
  const used = [];
  let lastErr = null;
  for (const apiStatus of candidates) {
    try {
      const listings = await tryOneStatus(apiStatus, frontendStatus, params);
      listings.forEach((l) => merged.set(String(l.id), l));
      used.push(apiStatus);
    } catch (err) {
      lastErr = err;
      if ([400, 404, 405].includes(err?.status)) continue;
      break;
    }
  }
  if (used.length > 0) {
    return {
      ok: true,
      listings: Array.from(merged.values()),
      statusUsed: used.join(","),
      source: "api",
    };
  }

  const local = getListings().filter((l) => l.status === frontendStatus);
  if (local.length > 0) {
    return { ok: true, listings: local, source: "cache" };
  }

  return {
    ok: false,
    error: lastErr || new Error("Failed to load listings"),
    listings: [],
  };
}

export function saveFreshlyCreatedListing(raw) {
  if (!raw) return null;
  const normalized = normalizeListingFromApi(raw, "pending_payment");
  if (!normalized || normalized.id == null) return null;

  const current = readKey(MINE_KEY);
  const next = [
    normalized,
    ...current.filter((l) => String(l.id) !== String(normalized.id)),
  ];
  writeKey(MINE_KEY, next);
  return normalized;
}

export async function createListingAsync(payload) {
  const tempId = `temp_${Date.now()}`;
  const optimistic = {
    ...payload,
    id: tempId,
    status: "pending_payment",
    postedAt: new Date().toISOString(),
  };
  const snap = snapshot();
  saveMyListings([optimistic, ...snap.mine]);

  try {
    const created = await listingsApi.create(payload);

    let resolved = created;
    const hasId =
      created && (created.id ?? created.pk ?? created.listing_id ?? created.listingId);
    if (!hasId) {
      try {
        const me = await authApi.me();
        const mine = await listingsApi.mine(me.id, { ordering: "-created_at", page_size: 10 });
        const list = extractList(mine);
        const knownIds = new Set(snap.mine.map((l) => String(l.id)));
        const match = list.find(
          (l) => l.title === payload.title && !knownIds.has(String(l.id))
        );
        if (match?.id) resolved = { ...created, ...match, id: match.id };
      } catch (lookupErr) {
        console.warn("[listingsStore] id lookup failed:", lookupErr);
      }
    }

    const normalized = normalizeListingFromApi(resolved, "pending_payment");
    if (!normalized || !normalized.id) {
      throw new Error("Backend haikurudisha listing id (createListingAsync)");
    }
    saveMyListings([normalized, ...readKey(MINE_KEY).filter((l) => l.id !== tempId)]);
    return { ok: true, listing: normalized };
  } catch (err) {
    restore(snap);
    console.warn("[listingsStore] createListing failed:", err);
    return { ok: false, error: err, listing: null };
  }
}

export async function updateListingAsync(id, patch) {
  const snap = snapshot();
  updateListing(id, toFrontendPatch(patch));
  try {
    await listingsApi.update(id, toApiPatch(patch));
    return { ok: true };
  } catch (err) {
    restore(snap);
    console.warn("[listingsStore] updateListing failed:", err);
    return { ok: false, error: err };
  }
}

export async function removeListingAsync(id) {
  const snap = snapshot();
  removeListing(id);
  try {
    await listingsApi.remove(id);
    return { ok: true };
  } catch (err) {
    restore(snap);
    console.warn("[listingsStore] removeListing failed:", err);
    return { ok: false, error: err };
  }
}

export async function restoreListingAsync(id) {
  const snap = snapshot();
  try {
    await listingsApi.restore(id);
    await fetchMyListingsFromApi({ force: true });
    return { ok: true };
  } catch (err) {
    if (err?.status === 404 || err?.status === 405) {
      console.warn(
        "[listingsStore] /restore/ haipo — tumia PATCH /listings/{id}/"
      );
      restore(snap);
      return { ok: false, error: err };
    }
    restore(snap);
    return { ok: false, error: err };
  }
}

export async function pauseListingAsync(id) {
  const snap = snapshot();
  updateListing(id, { status: "paused", pausedAt: new Date().toISOString() });
  try {
    await listingsApi.pause(id);
    return { ok: true };
  } catch (err) {
    restore(snap);
    console.warn("[listingsStore] pause failed:", err);
    return { ok: false, error: err };
  }
}
export async function unpauseListingAsync(id) {
  const snap = snapshot();
  updateListing(id, { status: "live", pausedAt: null });
  try {
    await listingsApi.unpause(id);
    return { ok: true };
  } catch (err) {
    restore(snap);
    console.warn("[listingsStore] unpause failed:", err);
    return { ok: false, error: err };
  }
}

export async function publishListingAsync(id) {
  if (String(id).startsWith("temp_")) {
    return { ok: false, error: new Error("Listing bado haijasawazishwa.") };
  }
  const snap = snapshot();
  updateListing(id, { status: "pending_approval", rejectionReason: "" });
  try {
    const data = await listingsApi.publish(id);
    fetchMyListingsFromApi({ force: true });
    return { ok: true, alreadySubmitted: data?.code === "ALREADY_SUBMITTED" };
  } catch (err) {
    try {
      const fresh = await listingsApi.detail(id);
      const n = normalizeListingFromApi(fresh);
      if (n && ["pending_approval", "paid_pending_approval"].includes(n.status)) {
        mutateBoth((list) =>
          list.map((l) => (String(l.id) === String(id) ? n : l))
        );
        return { ok: true, alreadySubmitted: true, status: n.status };
      }
    } catch { /* noop */ }
    restore(snap);
    console.warn("[listingsStore] publish failed:", err);
    return { ok: false, error: err };
  }
}

export async function markSoldAsync(id) {
  const snap = snapshot();

  updateListing(id, {
    status: "sold",
    soldAt: new Date().toISOString(),
  });

  try {
    await listingsApi.markSold(id);
    await fetchMyListingsFromApi({ force: true });
    return { ok: true };
  } catch (err) {
    restore(snap);
    console.warn("[listingsStore] markSold failed:", err);
    return { ok: false, error: err };
  }
}

export function resetMyListingsUserCache() {
  _myListingsUserId = null;
  _myListingsInFlight = null;
  try { window.localStorage.removeItem(MINE_FETCHED_AT_KEY); } catch { /* noop */ }
}

export async function payListingFeeAsync(id, payload) {
  if (String(id).startsWith("temp_")) {
    return {
      ok: false,
      error: new Error(
        "Listing bado haijathibitishwa na backend (temp id). Subiri sync au jaribu tena."
      ),
    };
  }
  const snap = snapshot();
  updateListing(id, { status: "paid_pending_approval", paidAt: new Date().toISOString() });
  try {
    const data = await listingsApi.payFee(id, payload);
    return { ok: true, data };
  } catch (err) {
    restore(snap);
    console.warn("[listingsStore] payFee failed:", err);
    return { ok: false, error: err };
  }
}

function applyServerListing(id, data, fallbackStatus) {
  if (!data || !data.id || !data.title) return;
  const normalized = normalizeListingFromApi(data, fallbackStatus);
  if (normalized) mutateBoth((list) => list.map((l) => (l.id === id ? normalized : l)));
}

export async function approveListingAsync(id) {
  const snap = snapshot();
  updateListing(id, {
    status: "live",
    approvedAt: new Date().toISOString(),
    rejectionReason: "",
    expiresAt: computeExpiresAt(),
  });
  try {
    const data = await listingsApi.approve(id);
    applyServerListing(id, data, "live");
    const nowLive = getListing(id);
    if (nowLive && nowLive.status === "live") {
      const pub = readKey(PUBLIC_KEY);
      if (!pub.some((l) => String(l.id) === String(id))) {
        writeKey(PUBLIC_KEY, [nowLive, ...pub]);
      }
    }
    return { ok: true, data };
  } catch (err) {
    restore(snap);
    console.warn("[listingsStore] approve failed:", err);
    return { ok: false, error: err };
  }
}

export async function rejectListingAsync(id, rejectionReason) {
  const snap = snapshot();
  updateListing(id, {
    status: "rejected",
    rejectionReason: rejectionReason || "",
    rejectedAt: new Date().toISOString(),
  });
  try {
    const data = await listingsApi.reject(id, rejectionReason);
    applyServerListing(id, data, "rejected");
    writeKey(
      PUBLIC_KEY,
      readKey(PUBLIC_KEY).filter((l) => String(l.id) !== String(id))
    );
    return { ok: true, data };
  } catch (err) {
    restore(snap);
    console.warn("[listingsStore] reject failed:", err);
    return { ok: false, error: err };
  }
}

export async function fetchListingImagesAsync(listingId) {
  try {
    const data = await listingsApi.listImages(listingId);
    return { ok: true, images: extractList(data) };
  } catch (err) {
    return { ok: false, error: err, images: [] };
  }
}
export async function uploadListingImageAsync(listingId, formData) {
  try {
    const data = await listingsApi.uploadImage(listingId, formData);
    return { ok: true, image: data };
  } catch (err) { return { ok: false, error: err }; }
}
export async function updateListingImageAsync(listingId, imageId, payload) {
  try {
    const data = await listingsApi.updateImage(listingId, imageId, payload);
    return { ok: true, image: data };
  } catch (err) { return { ok: false, error: err }; }
}
export async function deleteListingImageAsync(listingId, imageId) {
  try {
    await listingsApi.deleteImage(listingId, imageId);
    return { ok: true };
  } catch (err) { return { ok: false, error: err }; }
}

// ============================================================
// DETAIL — cache-first + dedupe
// ============================================================
const _detailInFlight = new Map(); // id -> Promise

export async function fetchListingDetailAsync(id, { force = false } = {}) {
  if (!id) return { ok: false, error: new Error("id required"), listing: null };

  // Cache-first
  const cached = getListing(id);
  if (!force && cached && cached.status && cached.photos !== undefined) {
    return { ok: true, listing: cached, raw: cached, source: "cache" };
  }

  // Dedupe
  if (_detailInFlight.has(String(id))) {
    return _detailInFlight.get(String(id));
  }

  const promise = (async () => {
    try {
      const data = await listingsApi.detail(id);
      const normalized = normalizeListingFromApi(data);
      if (normalized) {
        const inPub = readKey(PUBLIC_KEY).some((l) => String(l.id) === String(id));
        const inMine = readKey(MINE_KEY).some((l) => String(l.id) === String(id));
        if (inPub) {
          savePublicListings(
            readKey(PUBLIC_KEY).map((l) =>
              String(l.id) === String(id) ? normalized : l
            )
          );
        }
        if (inMine) {
          saveMyListings(
            readKey(MINE_KEY).map((l) =>
              String(l.id) === String(id) ? normalized : l
            )
          );
        }
        if (!inPub && !inMine && ["live", "reserved"].includes(normalized.status)) {
          savePublicListings([normalized, ...readKey(PUBLIC_KEY)]);
        }
        // Hydrate ya 200 inafuta kila kisichokuwemo; `_extras` inakilinda
        // kwa dakika 10 ili tangazo lililofunguliwa lisipotee.
        if (inPub || (!inMine && ["live", "reserved"].includes(normalized.status))) {
          _extras.set(String(id), { listing: normalized, at: Date.now() });
        }
      }
      return { ok: true, listing: normalized, raw: data, source: "api" };
    } catch (err) {
      console.warn("[listingsStore] fetchListingDetail failed:", err);
      if ((err?.status === 429 || err?.status === 0) && cached) {
        return { ok: true, listing: cached, raw: cached, source: "cache-429" };
      }
      return { ok: false, error: err, listing: null };
    } finally {
      _detailInFlight.delete(String(id));
    }
  })();

  _detailInFlight.set(String(id), promise);
  return promise;
}

export async function createPropertyDetailsAsync(id, payload) {
  try { const data = await listingsApi.createPropertyDetails(id, payload); return { ok: true, data }; }
  catch (err) { return { ok: false, error: err }; }
}
export async function createLandDetailsAsync(id, payload) {
  try { const data = await listingsApi.createLandDetails(id, payload); return { ok: true, data }; }
  catch (err) { return { ok: false, error: err }; }
}
export async function createVehicleDetailsAsync(id, payload) {
  try { const data = await listingsApi.createVehicleDetails(id, payload); return { ok: true, data }; }
  catch (err) { return { ok: false, error: err }; }
}
export async function createBusinessDetailsAsync(id, payload) {
  try { const data = await listingsApi.createBusinessDetails(id, payload); return { ok: true, data }; }
  catch (err) { return { ok: false, error: err }; }
}
export async function createEquipmentDetailsAsync(id, payload) {
  try { const data = await listingsApi.createEquipmentDetails(id, payload); return { ok: true, data }; }
  catch (err) { return { ok: false, error: err }; }
}

export function useUnpaidListings() {
  const mine = useMyListings();
  return mine.filter(
    (l) =>
      !l.isPaid &&
      l.status === "approved_pending_payment" &&
      l.feeAmount !== 0
  );
}

export function useUnpaidListingsCount() {
  return useUnpaidListings().length;
}

export async function fetchMyUnpaidListingsAsync() {
  try {
    const data = await api.get("/listings/mine/unpaid/?page_size=100");
    const list = Array.isArray(data) ? data : data?.results || [];
    return {
      ok: true,
      count: Number(data?.count ?? list.length) || 0,
      listings: list.map((r) => normalizeListingFromApi(r)).filter(Boolean),
    };
  } catch (err) {
    console.warn("[listingsStore] fetchMyUnpaidListings failed:", err);
    return { ok: false, error: err, count: 0, listings: [] };
  }
}

export async function payListingFeeWithFimiPayAsync(
  id,
  { payment_method = "", phone = "" } = {}
) {
  if (String(id).startsWith("temp_")) {
    return {
      ok: false,
      error: new Error(
        "Listing bado haijathibitishwa na backend (temp id). Subiri sync."
      ),
    };
  }
  try {
    const res = await api.post(`/listings/${id}/fee/pay/`, {
      payment_method,
      phone,
    });
    const candidates = [
      res?.fimipay,
      res?.data?.fimipay,
      res?.data,
      res,
    ].filter(Boolean);
    const payload =
      candidates.find((c) => c && (c.order_id || c.payment_status)) || {};
    return {
      ok: true,
      orderId: payload.order_id || null,
      paymentStatus: (payload.payment_status || "").toUpperCase() || null,
      transid: payload.transid || null,
      gatewayUrl: payload.payment_gateway_url || null,
      simulated: !!payload.simulated,
      raw: payload,
    };
  } catch (err) {
    return { ok: false, error: err };
  }
}

export async function createListingWithImagesAsync({ payload, images = [], onProgress }) {
  if (!payload) {
    return { ok: false, error: new Error("payload is required") };
  }
  const tempId = `temp_${Date.now()}`;
  const optimistic = {
    id: tempId,
    title: payload.title,
    category: payload.category_key || payload.category,
    price: Number(payload.price) || 0,
    location: payload.location,
    description: payload.description,
    latitude: payload.latitude ?? null,
    longitude: payload.longitude ?? null,
    address_text: payload.address_text || "",
    status: "pending_payment",
    postedAt: new Date().toISOString(),
    photos: [],
  };
  const snap = snapshot();
  saveMyListings([optimistic, ...snap.mine]);

  try {
    const fd = new FormData();
    fd.append("category", String(payload.category));
    fd.append("title", payload.title);
    fd.append("description", payload.description);
    fd.append("price", String(payload.price));
    fd.append("location", payload.location);

    if (payload.latitude != null && payload.longitude != null) {
      const r6 = (n) => Number(Number(n).toFixed(6));
      fd.append("latitude", String(r6(payload.latitude)));
      fd.append("longitude", String(r6(payload.longitude)));
    }
    if (payload.address_text) {
      fd.append("address_text", payload.address_text);
    }
    fd.append("attributes", JSON.stringify(payload.attributes || {}));

    for (const f of images) {
      if (f && (f.file || f instanceof File || f instanceof Blob)) {
        fd.append("images", f.file || f);
      }
    }

    const created = await listingsApi.createWithImages(fd, onProgress ? { onProgress } : undefined);
    const normalized = normalizeListingFromApi(created, "pending_payment");
    if (!normalized || !normalized.id) {
      throw new Error("Backend haikurudisha listing id (createListingWithImagesAsync)");
    }
    saveMyListings([
      normalized,
      ...readKey(MINE_KEY).filter((l) => l.id !== tempId && l.id !== normalized.id),
    ]);
    return { ok: true, listing: normalized, raw: created };
  } catch (err) {
    restore(snap);
    console.warn("[listingsStore] createListingWithImages failed:", err);
    return { ok: false, error: err, listing: null };
  }
}

export async function updateListingLocationAsync(id, payload) {
  const snap = snapshot();
  mutateBoth((list) =>
    list.map((l) =>
      String(l.id) === String(id)
        ? {
            ...l,
            latitude: payload.latitude ?? l.latitude,
            longitude: payload.longitude ?? l.longitude,
            location: payload.location ?? l.location,
            address_text: payload.address_text ?? l.address_text,
            location_updated_at: new Date().toISOString(),
          }
        : l
    )
  );

  try {
    const raw = await listingsApi.updateLocation(id, payload);
    const normalized = normalizeListingFromApi(raw);
    if (normalized) {
      mutateBoth((list) =>
        list.map((l) => (String(l.id) === String(id) ? normalized : l))
      );
    }
    return { ok: true, listing: normalized || raw };
  } catch (err) {
    restore(snap);
    console.warn("[listingsStore] updateLocation failed:", err);
    return { ok: false, error: err };
  }
}

export async function bulkUploadListingImagesAsync(id, files = [], { onProgress, signal } = {}) {
  if (!Array.isArray(files) || files.length === 0) {
    return { ok: false, error: new Error("No files provided") };
  }
  try {
    const fd = new FormData();
    for (const f of files) {
      fd.append("images", f.file || f);
    }
    const raw = await listingsApi.bulkUploadImages(id, fd, { onProgress, signal });
    await fetchListingDetailAsync(id, { force: true });
    return { ok: true, data: raw, count: raw?.count ?? files.length };
  } catch (err) {
    console.warn("[listingsStore] bulkUploadImages failed:", err);
    return { ok: false, error: err };
  }
}

export async function deleteImagesAndRefresh(id, removedImageIds = []) {
  for (const imgId of removedImageIds) {
    await listingsApi.deleteImage(id, imgId);
  }
}

export async function syncListingImagesAsync(
  id,
  { newFiles = [], removedImageIds = [], onProgress, signal } = {}
) {
  try {
    if (newFiles.length) {
      const r = await bulkUploadListingImagesAsync(id, newFiles, { onProgress, signal });
      if (!r.ok) return r;
    }
    // Ukighairi, usifute picha za zamani
    if (signal?.aborted) return { ok: false, aborted: true };
    if (removedImageIds.length) {
      await deleteImagesAndRefresh(id, removedImageIds);
    }
    await fetchListingDetailAsync(id, { force: true });
    return { ok: true };
  } catch (err) {
    console.warn("[listingsStore] syncListingImages failed:", err);
    return { ok: false, error: err };
  }
}