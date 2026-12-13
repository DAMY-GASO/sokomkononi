// src/config/promotionsStore.js
// ============================================================
// promotionsStore.js — API-only
//
// KANUNI FINAL v16:
//  1. Boost → /listings/?is_boosted=true (CHUJA boost zilizoisha muda)
//  2. Leading → getPublicListings() filter isLeadingListing
//  3. Advertised → /banners/ filter expiresAt > now NA active !== false
//     - paused_by_admin inasomwa kutoka banner
//     - expiresAt inasomwa kutoka banner
//     - cancel (active=false) HAIONEKANI kwenye admin panel
//  4. Uhifadhi → /transactions/?type=RESERVATION
//  5. Success Fee → IDADI ya mali zenye success fee
//  6. Listing Fee → IDADI ya mali zilizolipiwa listing fee
//  7. ID blacklist: LEGACY_LISTING_FEE_IDS = [10]
//
// v16: Optimistic UI — pause/resume/cancel zinabadilisha cache PAPO HAPO,
//      kisha background refresh inafanyika bila kuzuia UI.
// ============================================================
import { useEffect, useState } from "react";
import { api } from "../api/client";
import { promotionsApi } from "../api/promotions.js";
import {
  mergeListingsFromApi,
  getPublicListings,
} from "./listingsStore.js";
import { isLeadingListing } from "./listingRanking.js";

const A_KEY = "sokomkononi_promotions_analytics_v1";
const C_KEY = "sokomkononi_promotions_campaigns_v1";
const A_EV = "sokomkononi:promotions-analytics-updated";
const C_EV = "sokomkononi:campaigns-updated";

// ============================================================
// CUTOFF DATES
// ============================================================
const LISTING_FEE_CUTOFF = "2025-12-01T00:00:00Z";
const SUCCESS_FEE_CUTOFF = "2025-12-01T00:00:00Z";

// ============================================================
// BLACKLIST
// ============================================================
const LEGACY_LISTING_FEE_IDS = [10];
const LEGACY_SUCCESS_FEE_IDS = [];

const LEGACY_STATUSES = ["LEGACY", "TEST", "ARCHIVED", "DELETED", "CANCELLED"];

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
// TEST DATA FILTER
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

function isLegacyStatus(item) {
  const status = String(item?.status || "").toUpperCase();
  return LEGACY_STATUSES.includes(status);
}

// ============================================================
// CUTOFF FILTER
// ============================================================
function isAfterCutoff(item, cutoffIso) {
  if (!cutoffIso) return true;
  const cutoff = new Date(cutoffIso).getTime();
  if (Number.isNaN(cutoff)) return true;

  const dateStr =
    item?.date ||
    item?.created_at ||
    item?.createdAt ||
    item?.paid_at ||
    item?.transaction_date ||
    item?.timestamp ||
    item?.time ||
    item?.completed_at ||
    item?.processed_at ||
    item?.updated_at ||
    item?.updatedAt ||
    null;
  if (!dateStr) return true;

  const t = new Date(dateStr).getTime();
  if (Number.isNaN(t)) return true;
  return t >= cutoff;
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
  if (k === "BOOKING") return "BOOKING";
  if (k === "SUCCESS_FEE" || k === "SUCCESSFEE") return "SUCCESS_FEE";
  if (k === "LISTING_FEE" || k === "LISTINGFEE") return "LISTING_FEE";
  return k;
}

function isFutureDate(v) {
  if (!v) return false;
  const t = new Date(v).getTime();
  if (Number.isNaN(t)) return false;
  return t > Date.now();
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
    raw.booking_id ??
    raw.reservation_id ??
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
    buyer_name:
      asString(raw.buyer_name) ||
      asString(raw.buyer) ||
      asString(raw.customer_name) ||
      asString(raw.buyer?.name) ||
      asString(raw.customer) ||
      "",
    amount: Number(raw.amount ?? raw.fee_amount ?? raw.total) || 0,
    price:
      raw.price != null
        ? Number(raw.price)
        : raw.listing?.price != null
          ? Number(raw.listing.price)
          : null,
    daysRemaining:
      Number(
        raw.daysRemaining ??
          raw.days_remaining ??
          raw.days_left ??
          raw.listing?.days_remaining
      ) || 0,
    date:
      raw.date ||
      raw.created_at ||
      raw.createdAt ||
      raw.paid_at ||
      raw.transaction_date ||
      raw.timestamp ||
      raw.time ||
      raw.completed_at ||
      raw.processed_at ||
      raw.updated_at ||
      raw.updatedAt ||
      raw.booking_date ||
      raw.reserved_at ||
      raw.postedAt ||
      raw.listing?.created_at ||
      null,
    status: raw.status || raw.listing?.status || "ACTIVE",
    paused_by_admin: Boolean(
      raw.paused_by_admin || raw.pausedByAdmin || raw.listing?.paused_by_admin
    ),
    boost_paused_by_admin: Boolean(
      raw.boost_paused_by_admin || raw.boostPausedByAdmin
    ),
    leading_paused_by_admin: Boolean(
      raw.leading_paused_by_admin || raw.leadingPausedByAdmin
    ),
    banner_paused_by_admin: Boolean(
      raw.banner_paused_by_admin || raw.bannerPausedByAdmin
    ),
    admin_note: asString(raw.admin_note),
    active: raw.active !== false && raw.listing?.active !== false,
    promotionType:
      normalizeType(
        raw.promotionType ||
          raw.promotion_type ||
          raw.banner_type ||
          raw.type
      ) || null,
    // BOOST
    isBoosted: Boolean(
      raw.isBoosted ||
        raw.is_boosted ||
        raw.listing?.is_boosted ||
        raw.boostExpiresAt ||
        raw.boostedUntil
    ),
    boostedUntil:
      raw.boostedUntil ||
      raw.boosted_until ||
      raw.boost_expires_at ||
      raw.boostExpiresAt ||
      raw.listing?.boosted_until ||
      null,
    // LEADING
    isLeading: Boolean(
      raw.isLeading ||
        raw.is_leading ||
        raw.is_featured ||
        raw.leading === true ||
        raw.leadingActive === true ||
        raw.hasSearchPriority === true ||
        raw.searchPriority === true ||
        raw.listing?.is_leading ||
        raw.listing?.is_featured ||
        raw.listing?.leading === true
    ),
    leadingUntil:
      raw.leadingUntil ||
      raw.leading_until ||
      raw.leadingExpiresAt ||
      raw.leading_expires_at ||
      raw.featured_until ||
      raw.listing?.leading_until ||
      raw.listing?.leading_expires_at ||
      null,
    // BANNER
    expiresAt:
      raw.expiresAt ||
      raw.expires_at ||
      raw.end_date ||
      raw.expiry_date ||
      raw.listing?.expires_at ||
      null,
  };
}

function normListingList(list, expectedType = null, { excludeTest = true } = {}) {
  if (!Array.isArray(list)) return [];
  return list
    .map((raw, i) => normListing(raw, i))
    .filter(Boolean)
    .filter((l) => {
      if (expectedType) {
        const t = normalizeType(l.promotionType);
        if (expectedType === "RESERVATION") {
          if (t !== "RESERVATION" && t !== "BOOKING" && t !== "") return false;
        } else if (t !== expectedType) {
          return false;
        }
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
// OPTIMISTIC CACHE PATCH
// ============================================================
const _TYPE_TO_LIST_KEY = {
  boost: "boostedListings",
  leading: "leadingListings",
  advertise: "advertisedListings",
  reservation: "reservedListings",
};

const _TYPE_TO_COUNT_KEY = {
  boost: "boosted",
  leading: "leading",
  advertise: "advertised",
  reservation: "reserved",
};

function _recalcTotalActive(counts) {
  if (!counts) return counts;
  counts.totalActive =
    (counts.boosted || 0) +
    (counts.leading || 0) +
    (counts.advertised || 0) +
    (counts.reserved || 0);
  return counts;
}

/**
 * Badilisha item moja kwenye cache papo hapo (bila fetch).
 * Inatumika kwa pause/resume — badge "PAUSED" inabadilika mara moja.
 */
function _patchPromotionInCache(type, id, patch) {
  const cached = readJson(A_KEY, null);
  if (!cached || typeof cached !== "object") return null;

  const listKey = _TYPE_TO_LIST_KEY[type];
  if (!listKey || !Array.isArray(cached[listKey])) return cached;

  let found = false;
  cached[listKey] = cached[listKey].map((item) => {
    if (String(item.id) === String(id)) {
      found = true;
      return { ...item, ...patch };
    }
    return item;
  });
  if (!found) return cached;

  writeJson(A_KEY, A_EV, cached);
  return cached;
}

/**
 * Ondoa item kwenye cache papo hapo (cancel/delete).
 * Inasasisha counts pia.
 */
function _removePromotionFromCache(type, id) {
  const cached = readJson(A_KEY, null);
  if (!cached || typeof cached !== "object") return null;

  const listKey = _TYPE_TO_LIST_KEY[type];
  if (!listKey || !Array.isArray(cached[listKey])) return cached;

  const before = cached[listKey].length;
  cached[listKey] = cached[listKey].filter(
    (item) => String(item.id) !== String(id)
  );
  const removed = before - cached[listKey].length;
  if (removed <= 0) return cached;

  const countKey = _TYPE_TO_COUNT_KEY[type];
  if (countKey && cached.counts) {
    cached.counts[countKey] = Math.max(
      0,
      (cached.counts[countKey] || 0) - removed
    );
    _recalcTotalActive(cached.counts);
  }

  writeJson(A_KEY, A_EV, cached);
  return cached;
}

// ============================================================
// FETCHERS
// ============================================================
const withPaused = (flag) => (l) => ({
  ...l,
  paused_by_admin: Boolean(l.paused_by_admin || l[flag]),
});

async function _fetchBoosted() {
  const candidates = [
    "/listings/?is_boosted=true&page_size=100&ordering=-created_at",
    "/listings/?is_boosted=1&page_size=100&ordering=-created_at",
    "/listings/?boosted=true&page_size=100&ordering=-created_at",
  ];
  const now = Date.now();
  for (const url of candidates) {
    try {
      const data = await api.get(url);
      const list = asList(data);
      if (list.length > 0) {
        const filtered = normListingList(list, null, { excludeTest: true })
          .filter((l) => l.isBoosted || l.boostedUntil)
          .filter((l) => {
            if (!l.boostedUntil) return false;
            const until = new Date(l.boostedUntil).getTime();
            if (Number.isNaN(until)) return false;
            return until > now;
          });
        if (filtered.length > 0) {
          return filtered.map(withPaused("boost_paused_by_admin"));
        }
      }
    } catch {
      // jaribu inayofuata
    }
  }
  return [];
}

async function _fetchLeading() {
  try {
    await mergeListingsFromApi({ page_size: 200, ordering: "-created_at" });
    const all = getPublicListings();
    const leading = all.filter(isLeadingListing);

    if (typeof console !== "undefined") {
      console.log(
        "[Promotions] _fetchLeading total listings:",
        all.length,
        "leading:",
        leading.length
      );
    }

    return leading
      .map((l, i) => normListing(l, i))
      .filter(Boolean)
      .map(withPaused("leading_paused_by_admin"));
  } catch (err) {
    if (typeof console !== "undefined") {
      console.error("[Promotions] _fetchLeading error:", err);
    }
    return [];
  }
}

// ✅ chuja active=false (cancel), soma paused_by_admin
async function _fetchAdvertised() {
  try {
    const bannersData = await api.get("/banners/?page_size=100");
    const banners = asList(bannersData);
    if (banners.length === 0) return [];

    const now = Date.now();

    // ✅ Chuja banners zilizofutwa (active=false) au zilizoisha muda
    const activeBanners = banners.filter((b) => {
      if (b.active === false) return false;
      const expiresAt =
        b.expiresAt || b.expires_at || b.end_date || b.expiry_date;
      if (!expiresAt) return true;
      const until = new Date(expiresAt).getTime();
      if (Number.isNaN(until)) return true;
      return until > now;
    });

    if (activeBanners.length === 0) return [];

    // ✅ Tafuta listing ID kwa kila banner
    const bannerListingIds = new Set(
      activeBanners
        .map((b) => {
          const id = b.listingId || b.listing_id || b.listing?.id;
          return id ? String(id) : null;
        })
        .filter(Boolean)
    );
    if (bannerListingIds.size === 0) return [];

    const listingsData = await api.get("/listings/?page_size=200");
    const listings = asList(listingsData);

    return listings
      .filter((l) => bannerListingIds.has(String(l.id)))
      .map((l, i) => {
        const normalized = normListing(l, i);
        if (!normalized) return null;

        const banner = activeBanners.find((bn) => {
          const bnListingId = bn.listingId || bn.listing_id || bn.listing?.id;
          return String(bnListingId) === String(l.id);
        });

        return {
          ...normalized,
          // ✅ Banner ID ni muhimu kwa pause/resume/cancel (backend
          // inatafuta kwa listing_id, lakini cache patch inahitaji id
          // ya banner ili ku-match na analytics output).
          id: banner?.id ?? normalized.id,
          active: banner?.active !== false,
          paused_by_admin: banner?.paused_by_admin === true,
          promotionType: "ADVERTISEMENT",
          expiresAt:
            banner?.expiresAt ||
            banner?.expires_at ||
            banner?.end_date ||
            banner?.expiry_date ||
            normalized.expiresAt ||
            null,
        };
      })
      .filter(Boolean)
      .filter((l) => !isTestData(l));
  } catch {
    return [];
  }
}

async function _fetchReservations() {
  const candidates = [
    "/transactions/?type=RESERVATION&page_size=100",
    "/reservations/?page_size=100",
    "/deals/?page_size=100",
    "/bookings/?page_size=100",
  ];
  for (const url of candidates) {
    try {
      const data = await api.get(url);
      const list = asList(data);
      if (list.length > 0) {
        return normListingList(list, "RESERVATION", { excludeTest: true });
      }
    } catch {
      // jaribu inayofuata
    }
  }
  return [];
}

async function _fetchSuccessFeeCount() {
  const candidates = [
    "/transactions/?type=SUCCESS_FEE&page_size=200",
    "/payments/?type=SUCCESS_FEE&page_size=200",
  ];
  for (const url of candidates) {
    try {
      const data = await api.get(url);
      const list = asList(data);
      if (list.length > 0) {
        const filtered = list
          .map((raw, i) => normListing(raw, i))
          .filter(Boolean)
          .filter((l) => !isTestData(l))
          .filter((l) => !isLegacyStatus(l))
          .filter((l) => isAfterCutoff(l, SUCCESS_FEE_CUTOFF))
          .filter((l) => !LEGACY_SUCCESS_FEE_IDS.includes(Number(l.id)));

        if (typeof console !== "undefined") {
          console.log(
            "[Promotions] _fetchSuccessFeeCount:",
            url,
            "total:", list.length,
            "filtered:", filtered.length
          );
        }
        return filtered.length;
      }
    } catch (err) {
      if (typeof console !== "undefined") {
        console.log(
          "[Promotions] _fetchSuccessFeeCount error:",
          url,
          err?.message
        );
      }
    }
  }
  return 0;
}

async function _fetchListingFeeCount() {
  const candidates = [
    "/transactions/?type=LISTING_FEE&page_size=200",
    "/payments/?type=LISTING_FEE&page_size=200",
  ];
  for (const url of candidates) {
    try {
      const data = await api.get(url);
      const list = asList(data);
      if (list.length > 0) {
        const filtered = list
          .map((raw, i) => normListing(raw, i))
          .filter(Boolean)
          .filter((l) => !isTestData(l))
          .filter((l) => !isLegacyStatus(l))
          .filter((l) => isAfterCutoff(l, LISTING_FEE_CUTOFF))
          .filter((l) => !LEGACY_LISTING_FEE_IDS.includes(Number(l.id)));

        if (typeof console !== "undefined") {
          console.log(
            "[Promotions] _fetchListingFeeCount:",
            url,
            "total:", list.length,
            "filtered:", filtered.length,
            "blacklist:", LEGACY_LISTING_FEE_IDS
          );
        }
        return filtered.length;
      }
    } catch (err) {
      if (typeof console !== "undefined") {
        console.log(
          "[Promotions] _fetchListingFeeCount error:",
          url,
          err?.message
        );
      }
    }
  }
  return 0;
}

// ============================================================
// HYDRATE — ANALYTICS
// ============================================================
async function _hydratePromoImpl() {
  try {
    const [
      boosted,
      leading,
      advertised,
      reserved,
      successFeeCount,
      listingFeeCount,
    ] = await Promise.all([
      _fetchBoosted(),
      _fetchLeading(),
      _fetchAdvertised(),
      _fetchReservations(),
      _fetchSuccessFeeCount(),
      _fetchListingFeeCount(),
    ]);

    if (typeof console !== "undefined") {
      console.log("[Promotions] results:", {
        boosted: boosted.length,
        leading: leading.length,
        advertised: advertised.length,
        reserved: reserved.length,
        successFeeCount,
        listingFeeCount,
      });
    }

    let campaignsCount = 0;
    try {
      const data = await promotionsApi.analytics();
      campaignsCount = Number(data?.counts?.campaigns) || 0;
    } catch {
      // puuza
    }

    const merged = {
      ...EMPTY_ANALYTICS,
      boostedListings: boosted,
      leadingListings: leading,
      advertisedListings: advertised,
      reservedListings: reserved,
      successFeeDeals: [],
      listingFeeTransactions: [],
      counts: {
        boosted: boosted.length,
        leading: leading.length,
        advertised: advertised.length,
        reserved: reserved.length,
        successFee: successFeeCount,
        listingFee: listingFeeCount,
        campaigns: campaignsCount,
        totalActive:
          boosted.length +
          leading.length +
          advertised.length +
          reserved.length,
      },
      source: "api",
    };

    if (typeof console !== "undefined") {
      console.log("[Promotions] final counts:", merged.counts);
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
// PROMOTION ADMIN ACTIONS — OPTIMISTIC UI
// ============================================================
// Kila action: (1) await API call, (2) patch cache PAPO HAPO ili UI
// ibadilike mara moja, (3) background hydrate (bila await) ili data
// kamili ipatikane baadaye. Hii inazuia mtumiaji kubofya mara nyingi.

export async function pausePromotionAsync(type, id, reason = "") {
  if (!type || !id)
    return { ok: false, error: new Error("type + id required") };
  try {
    const res = await promotionsApi.admin.pause(type, id, reason);

    // ✅ Papo hapo: badge "PAUSED" inaonekana
    _patchPromotionInCache(type, id, { paused_by_admin: true });

    // ✅ Background refresh — HATUWAIT
    hydratePromotionsAnalyticsFromApi().catch(() => {});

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

    // ✅ Papo hapo: badge "PAUSED" inaondoka
    _patchPromotionInCache(type, id, { paused_by_admin: false });

    hydratePromotionsAnalyticsFromApi().catch(() => {});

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

    // ✅ Papo hapo: card inaondoka kwenye list
    _removePromotionFromCache(type, id);

    hydratePromotionsAnalyticsFromApi().catch(() => {});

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
      if (cached) setA(cached);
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