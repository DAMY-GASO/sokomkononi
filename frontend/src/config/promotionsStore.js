// src/config/promotionsStore.js
// ============================================================
// promotionsStore.js — API-only
//
// KANUNI:
//  1. counts kutoka /banners/analytics/ ni SOURCE OF TRUTH
//  2. Fallback inatumika TU kama counts zote ni 0 (backend haitoi data)
//  3. Kila item ya fallback lazima iwe na promotionType inayolingana
//  4. Test data ("Report download", "test") inaondolewa
//  5. Reservations: /reservations/ tu (404 = 0, sio /bookings/)
// ============================================================
import { useEffect, useState } from "react";
import { api } from "../api/client";
import { promotionsApi } from "../api/promotions.js";

const A_KEY = "sokomkononi_promotions_analytics_v1";
const C_KEY = "sokomkononi_promotions_campaigns_v1";
const A_EV = "sokomkononi:promotions-analytics-updated";
const C_EV = "sokomkononi:campaigns-updated";

const EMPTY_ANALYTICS = {
  boostedListings: [],
  leadingListings: [],
  advertisedListings: [],
  reservedListings: [],
  successFeeDeals: [],
  listingFeeTransactions: [],
  counts: {
    boosted: 0,
    leading: 0,
    advertised: 0,
    reserved: 0,
    successFee: 0,
    listingFee: 0,
    campaigns: 0,
    totalActive: 0,
  },
  topPromotedSellers: [],
  source: "empty",
};

// ============================================================
// TEST DATA FILTER — ond. "Report download", "test", n.k.
// ============================================================
const TEST_TITLE_PATTERNS = [
  /report\s*download/i,
  /\btest\b/i,
  /\bdummy\b/i,
  /\bsample\b/i,
  /^report\s*—/i,
];

function isTestData(item) {
  const title = String(item?.title || "");
  return TEST_TITLE_PATTERNS.some((re) => re.test(title));
}

// ============================================================
// HELPERS
// ============================================================
function readJson(key, fb) {
  if (typeof window === "undefined") return fb;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fb;
    return JSON.parse(raw) ?? fb;
  } catch {
    return fb;
  }
}

function writeJson(key, ev, v) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(v));
  } catch {
    // Storage blocked — puuza
  }
  try {
    window.dispatchEvent(new Event(ev));
  } catch {
    // puuza
  }
}

function asList(data) {
  if (Array.isArray(data)) return data;
  if (!data || typeof data !== "object") return [];
  if (Array.isArray(data.results)) return data.results;
  if (Array.isArray(data.data)) return data.data;
  if (Array.isArray(data.items)) return data.items;
  return [];
}

function asString(v) {
  if (v == null) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number") return String(v);
  if (typeof v === "boolean") return String(v);
  if (typeof v === "object") {
    return (
      v.name ||
      v.full_name ||
      v.username ||
      v.email ||
      v.title ||
      v.label ||
      ""
    );
  }
  return "";
}

function normalizeType(v) {
  const k = String(v ?? "").trim().toUpperCase();
  if (k === "BOOST" || k === "BOOSTING") return "BOOST";
  if (k === "LEADING") return "LEADING";
  if (
    k === "ADVERTISEMENT" ||
    k === "ADVERTISE" ||
    k === "BANNER" ||
    k === "AD"
  )
    return "ADVERTISEMENT";
  if (k === "RESERVATION" || k === "RESERVED" || k === "RESERVE")
    return "RESERVATION";
  return k;
}

// ============================================================
// LISTING NORMALIZER
// ============================================================
function normListing(raw, index = 0) {
  if (!raw) return null;
  const id =
    raw.id ??
    raw.promotion_id ??
    raw.banner_id ??
    raw.transaction_id ??
    raw.uuid ??
    raw.pk ??
    `tmp-${index}`;
  return {
    id,
    listingId: raw.listingId ?? raw.listing_id ?? raw.listing?.id ?? null,
    title:
      asString(raw.title) ||
      asString(raw.listing_title) ||
      asString(raw.listing?.title) ||
      "",
    category:
      asString(raw.category) || asString(raw.listing?.category) || "",
    seller_name:
      asString(raw.seller_name) ||
      asString(raw.seller) ||
      asString(raw.user_name) ||
      asString(raw.seller?.name) ||
      asString(raw.user) ||
      asString(raw.listing?.seller_name) ||
      asString(raw.listing?.seller) ||
      asString(raw.listing?.user) ||
      "",
    amount: Number(raw.amount ?? raw.fee_amount ?? raw.total) || 0,
    price: raw.price != null ? Number(raw.price) : null,
    daysRemaining:
      Number(
        raw.daysRemaining ?? raw.days_remaining ?? raw.days_left
      ) || 0,
    date:
      raw.date || raw.created_at || raw.createdAt || raw.paid_at || null,
    status: raw.status || "ACTIVE",
    paused_by_admin: Boolean(raw.paused_by_admin || raw.pausedByAdmin),
    admin_note: asString(raw.admin_note),
    active: raw.active !== false,
    promotionType:
      normalizeType(
        raw.promotionType || raw.promotion_type || raw.banner_type || raw.type
      ) || null,
  };
}

function normListingList(list, expectedType = null, { excludeTest = true } = {}) {
  if (!Array.isArray(list)) return [];
  return list
    .map((raw, i) => normListing(raw, i))
    .filter(Boolean)
    .filter((l) => {
      // Kama expectedType imetolewa, item lazima iwe na type inayolingana
      if (expectedType) {
        const t = normalizeType(l.promotionType);
        if (t !== expectedType) return false;
      }
      if (excludeTest && isTestData(l)) return false;
      return true;
    });
}

// ============================================================
// CAMPAIGN NORMALIZER
// ============================================================
function toBilingual(field) {
  if (!field) return { sw: "", en: "" };
  if (typeof field === "string") return { sw: field, en: field };
  if (typeof field === "object") {
    return {
      sw: asString(field.sw) || asString(field.en) || "",
      en: asString(field.en) || asString(field.sw) || "",
    };
  }
  return { sw: "", en: "" };
}

function normCampaign(raw) {
  if (!raw) return null;
  return {
    id: raw.id,
    name: toBilingual(raw.name),
    description: toBilingual(raw.description),
    discountPercent: Number(raw.discount_percent ?? raw.discountPercent) || 0,
    appliesTo: raw.applies_to || raw.appliesTo || "ALL",
    type: raw.type || "DISCOUNT",
    startDate: raw.start_date || raw.startDate,
    endDate: raw.end_date || raw.endDate,
    active: raw.active !== false,
    createdAt: raw.created_at || raw.createdAt,
  };
}

// ============================================================
// READS
// ============================================================
export function getPromotionsAnalyticsCache() {
  return readJson(A_KEY, null);
}

export function getCampaigns() {
  return readJson(C_KEY, []);
}

// ============================================================
// FALLBACK FETCHERS — FILTERED kwa type
// ============================================================
async function _fetchByType(expectedType, urls) {
  for (const url of urls) {
    try {
      const data = await api.get(url);
      const list = asList(data);
      if (list.length > 0) {
        // Filter kwa expectedType
        const filtered = normListingList(list, expectedType, {
          excludeTest: true,
        });
        if (filtered.length > 0) return filtered;
      }
    } catch {
      // jaribu inayofuata
    }
  }
  return [];
}

const _fetchBoostedFallback = () =>
  _fetchByType("BOOST", [
    "/banners/?type=BOOST&active=true",
    "/banners/?type=boost&active=true",
    "/promotions/?type=BOOST&active=true",
  ]);

const _fetchLeadingFallback = () =>
  _fetchByType("LEADING", [
    "/banners/?type=LEADING&active=true",
    "/banners/?type=leading&active=true",
    "/promotions/?type=LEADING&active=true",
  ]);

const _fetchAdvertiseFallback = () =>
  _fetchByType("ADVERTISEMENT", [
    "/banners/?type=ADVERTISEMENT&active=true",
    "/banners/?type=advertisement&active=true",
    "/promotions/?type=ADVERTISEMENT&active=true",
  ]);

const _fetchReservationsFallback = () =>
  _fetchByType("RESERVATION", [
    "/banners/?type=RESERVATION&active=true",
    "/banners/?type=RESERVED&active=true",
    // USITUMIE /bookings/ — bookings si reservations
    // USITUMIE /reservations/ kama 404
  ]);

const _fetchSuccessFeeFallback = () =>
  _fetchByType("SUCCESS_FEE", [
    "/transactions/?type=SUCCESS_FEE",
    "/transactions/?type=success_fee",
  ]);

const _fetchListingFeeFallback = () =>
  _fetchByType("LISTING_FEE", [
    "/transactions/?type=LISTING_FEE",
    "/transactions/?type=listing_fee",
  ]);

// ============================================================
// HYDRATE — ANALYTICS
// ============================================================
async function _hydratePromoImpl() {
  try {
    const data = await promotionsApi.analytics();

    if (typeof console !== "undefined") {
      console.log(
        "[Promotions] analytics raw:",
        JSON.stringify(data, null, 2)
      );
    }

    // ===== HATUA 1: soma lists na counts kutoka analytics =====
    const rawBoosted = data?.boostedListings || data?.boosted_listings || [];
    const rawLeading = data?.leadingListings || data?.leading_listings || [];
    const rawAdvertised =
      data?.advertisedListings || data?.advertised_listings || [];
    const rawReserved =
      data?.reservedListings || data?.reserved_listings || [];
    const rawSuccess =
      data?.successFeeDeals || data?.success_fee_deals || [];
    const rawListing =
      data?.listingFeeTransactions || data?.listing_fee_transactions || [];

    const counts = { ...EMPTY_ANALYTICS.counts, ...(data?.counts || {}) };
    const apiCounts = {
      boosted: Number(counts.boosted) || 0,
      leading: Number(counts.leading) || 0,
      advertised: Number(counts.advertised) || 0,
      reserved: Number(counts.reserved) || 0,
      successFee: Number(counts.successFee) || 0,
      listingFee: Number(counts.listingFee) || 0,
    };

    // Normalize lists (filter test data)
    let boosted = normListingList(rawBoosted, "BOOST");
    let leading = normListingList(rawLeading, "LEADING");
    let advertised = normListingList(rawAdvertised, "ADVERTISEMENT");
    let reserved = normListingList(rawReserved, "RESERVATION");
    let successFee = normListingList(rawSuccess, "SUCCESS_FEE");
    let listingFee = normListingList(rawListing, "LISTING_FEE");

    // ===== HATUA 2: KANUNI — fallback TU kama counts ZOTE ni 0 =====
    const allCountsZero =
      apiCounts.boosted === 0 &&
      apiCounts.leading === 0 &&
      apiCounts.advertised === 0 &&
      apiCounts.reserved === 0 &&
      apiCounts.successFee === 0 &&
      apiCounts.listingFee === 0;

    if (typeof console !== "undefined") {
      console.log("[Promotions] apiCounts:", apiCounts, "allCountsZero:", allCountsZero);
    }

    if (allCountsZero) {
      // Backend haitoi data kabisa — tumia fallback
      if (typeof console !== "undefined") {
        console.log("[Promotions] counts zote 0 — tumia fallback");
      }
      const [fbB, fbL, fbA, fbR, fbS, fbLi] = await Promise.all([
        _fetchBoostedFallback(),
        _fetchLeadingFallback(),
        _fetchAdvertiseFallback(),
        _fetchReservationsFallback(),
        _fetchSuccessFeeFallback(),
        _fetchListingFeeFallback(),
      ]);
      boosted = fbB;
      leading = fbL;
      advertised = fbA;
      reserved = fbR;
      successFee = fbS;
      listingFee = fbLi;

      if (typeof console !== "undefined") {
        console.log("[Promotions] fallback results:", {
          boosted: fbB.length,
          leading: fbL.length,
          advertised: fbA.length,
          reserved: fbR.length,
          successFee: fbS.length,
          listingFee: fbLi.length,
        });
      }
    } else {
      // Counts ni source of truth — tumia lists zenye data TU
      // Kama count > 0 lakini list ni tupu, bado onyesha count
      // (backend inaweza kuwa na count bila list — hii ni OK)
      if (typeof console !== "undefined") {
        console.log("[Promotions] counts ni source of truth — fallback HAIKUJA");
      }
    }

    // ===== HATUA 3: counts za mwisho =====
    // Kama counts zilikuwa 0 lakini fallback imepata data, tumia length
    // Kama counts zilikuwa > 0, tumia counts (backend ndio sahihi)
    const finalCounts = {
      boosted: apiCounts.boosted > 0 ? apiCounts.boosted : boosted.length,
      leading: apiCounts.leading > 0 ? apiCounts.leading : leading.length,
      advertised:
        apiCounts.advertised > 0 ? apiCounts.advertised : advertised.length,
      reserved: apiCounts.reserved > 0 ? apiCounts.reserved : reserved.length,
      successFee:
        apiCounts.successFee > 0 ? apiCounts.successFee : successFee.length,
      listingFee:
        apiCounts.listingFee > 0 ? apiCounts.listingFee : listingFee.length,
      campaigns: counts.campaigns || 0,
    };
    finalCounts.totalActive =
      finalCounts.boosted +
      finalCounts.leading +
      finalCounts.advertised +
      finalCounts.reserved;

    const merged = {
      ...EMPTY_ANALYTICS,
      ...data,
      boostedListings: boosted,
      leadingListings: leading,
      advertisedListings: advertised,
      reservedListings: reserved,
      successFeeDeals: successFee,
      listingFeeTransactions: listingFee,
      counts: finalCounts,
    };

    if (typeof console !== "undefined") {
      console.log("[Promotions] final counts:", finalCounts);
    }

    writeJson(A_KEY, A_EV, merged);
    return { ok: true, data: merged };
  } catch (err) {
    if (typeof console !== "undefined") {
      console.error("[Promotions] hydrate error:", err);
    }
    return { ok: false, error: err };
  }
}

let _inflight_hydratePromotionsAnalyticsFromApi = null;

export function hydratePromotionsAnalyticsFromApi(...args) {
  if (_inflight_hydratePromotionsAnalyticsFromApi) {
    return _inflight_hydratePromotionsAnalyticsFromApi;
  }
  _inflight_hydratePromotionsAnalyticsFromApi = _hydratePromoImpl(
    ...args
  ).finally(() => {
    _inflight_hydratePromotionsAnalyticsFromApi = null;
  });
  return _inflight_hydratePromotionsAnalyticsFromApi;
}

// ============================================================
// HYDRATE — CAMPAIGNS
// ============================================================
export async function hydrateCampaignsFromApi() {
  try {
    const data = await promotionsApi.campaigns.list();
    const list = asList(data);
    const normalized = list.map(normCampaign).filter(Boolean);
    writeJson(C_KEY, C_EV, normalized);
    return { ok: true, count: normalized.length, data: normalized };
  } catch (err) {
    return { ok: false, error: err };
  }
}

// ============================================================
// CAMPAIGN MUTATIONS
// ============================================================
export async function addCampaignAsync(form) {
  if (!form?.name) return { ok: false, error: new Error("name required") };
  try {
    const raw = await promotionsApi.campaigns.create({
      name: form.name,
      description: form.description,
      discount_percent: form.discountPercent || 0,
      applies_to: form.appliesTo || "ALL",
      start_date: form.startDate,
      end_date: form.endDate,
      active: form.active !== false,
    });
    const created = normCampaign(raw);
    writeJson(C_KEY, C_EV, [created, ...getCampaigns()]);
    return { ok: true, campaign: created };
  } catch (err) {
    return { ok: false, error: err };
  }
}

export async function updateCampaignAsync(id, patch) {
  try {
    const body = {};
    if (patch.name != null) body.name = patch.name;
    if (patch.description != null) body.description = patch.description;
    if (patch.discountPercent != null)
      body.discount_percent = patch.discountPercent;
    if (patch.appliesTo != null) body.applies_to = patch.appliesTo;
    if (patch.startDate != null) body.start_date = patch.startDate;
    if (patch.endDate != null) body.end_date = patch.endDate;
    if (patch.active != null) body.active = patch.active;
    const raw = await promotionsApi.campaigns.update(id, body);
    const updated = normCampaign(raw);
    writeJson(
      C_KEY,
      C_EV,
      getCampaigns().map((c) => (c.id === id ? updated : c))
    );
    return { ok: true, campaign: updated };
  } catch (err) {
    return { ok: false, error: err };
  }
}

export async function removeCampaignAsync(id) {
  try {
    await promotionsApi.campaigns.remove(id);
    writeJson(
      C_KEY,
      C_EV,
      getCampaigns().filter((c) => c.id !== id)
    );
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err };
  }
}

export async function toggleCampaignAsync(id) {
  try {
    const res = await promotionsApi.campaigns.toggle(id);
    await hydrateCampaignsFromApi();
    return { ok: true, active: res?.active };
  } catch (err) {
    return { ok: false, error: err };
  }
}

// ============================================================
// PROMOTION ADMIN ACTIONS
// ============================================================
export async function pausePromotionAsync(type, id, reason = "") {
  if (!type || !id)
    return { ok: false, error: new Error("type + id required") };
  try {
    const res = await promotionsApi.admin.pause(type, id, reason);
    await hydratePromotionsAnalyticsFromApi();
    return { ok: true, data: res };
  } catch (err) {
    return { ok: false, error: err };
  }
}

export async function resumePromotionAsync(type, id, note = "") {
  if (!type || !id)
    return { ok: false, error: new Error("type + id required") };
  try {
    const res = await promotionsApi.admin.resume(type, id, note);
    await hydratePromotionsAnalyticsFromApi();
    return { ok: true, data: res };
  } catch (err) {
    return { ok: false, error: err };
  }
}

export async function cancelPromotionAsync(
  type,
  id,
  reason = "",
  refund = false
) {
  if (!type || !id)
    return { ok: false, error: new Error("type + id required") };
  try {
    const res = await promotionsApi.admin.cancel(type, id, reason, refund);
    await hydratePromotionsAnalyticsFromApi();
    return { ok: true, data: res };
  } catch (err) {
    return { ok: false, error: err };
  }
}

// ============================================================
// HOOKS
// ============================================================
export function usePromotions() {
  const [a, setA] = useState(null);
  const [c, setC] = useState([]);

  useEffect(() => {
    let alive = true;

    (async () => {
      const res = await hydratePromotionsAnalyticsFromApi();
      if (alive && res?.ok && res.data) {
        setA(res.data);
      } else if (alive) {
        const cached = readJson(A_KEY, null);
        if (cached) setA(cached);
      }

      const cRes = await hydrateCampaignsFromApi();
      if (alive && cRes?.ok && cRes.data) setC(cRes.data);
      else if (alive) setC(getCampaigns());
    })();

    const sa = () => {
      const cached = readJson(A_KEY, null);
      if (cached) setA((prev) => prev || cached);
    };
    const sc = () => setC(getCampaigns());

    window.addEventListener("storage", sa);
    window.addEventListener(A_EV, sa);
    window.addEventListener("storage", sc);
    window.addEventListener(C_EV, sc);

    return () => {
      alive = false;
      window.removeEventListener("storage", sa);
      window.removeEventListener(A_EV, sa);
      window.removeEventListener("storage", sc);
      window.removeEventListener(C_EV, sc);
    };
  }, []);

  const base =
    a && typeof a === "object"
      ? { ...EMPTY_ANALYTICS, ...a }
      : EMPTY_ANALYTICS;

  return { ...base, campaigns: c, source: a ? "api" : "empty" };
}

export function useCampaigns() {
  const [list, setList] = useState(() => getCampaigns());

  useEffect(() => {
    let alive = true;
    (async () => {
      const res = await hydrateCampaignsFromApi();
      if (alive && res?.ok && res.data) setList(res.data);
    })();

    const sync = () => setList(getCampaigns());
    window.addEventListener("storage", sync);
    window.addEventListener(C_EV, sync);
    return () => {
      alive = false;
      window.removeEventListener("storage", sync);
      window.removeEventListener(C_EV, sync);
    };
  }, []);

  return list;
}

export function useActiveCampaigns() {
  const now = Date.now();
  return useCampaigns().filter((c) => {
    if (!c.active) return false;
    if (c.startDate && new Date(c.startDate).getTime() > now) return false;
    if (c.endDate && new Date(c.endDate).getTime() < now) return false;
    return true;
  });
}