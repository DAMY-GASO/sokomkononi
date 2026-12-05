

// src/config/promotionsStore.js
// ============================================================
// promotionsStore.js — API-only via /api/banners/
// Counts na listings za promotions.
//
// Marekebisho:
//  - Ongeza pausePromotionAsync(type, id, reason)
//  - Ongeza resumePromotionAsync(type, id, note)
//  - Ongeza cancelPromotionAsync(type, id, reason, refund)
//  - normalizeListings inasoma `paused_by_admin` na `status`
//  - hydratePromotionsAnalyticsFromApi inarudisha data kamili
//  - FALLBACK: kama analytics haitoi list, chukua kutoka endpoints
//    nyingine (/banners/?type=..., /reservations/, /transactions/)
//  - normListing imeboreshwa kusoma fields nyingi za backend
//  - counts recomputed kutoka lists halisi
//
// REVENUE: Inatoka usePlatformRevenue("all") (shared/revenue.js).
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

function readJson(key, fb) {
  if (typeof window === "undefined") return fb;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fb;
    const p = JSON.parse(raw);
    return p ?? fb;
  } catch {
    return fb;
  }
}

function writeJson(key, ev, v) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(key, JSON.stringify(v));
  window.dispatchEvent(new Event(ev));
}

// ============================================================
// HELPERS
// ============================================================
function asList(data) {
  if (Array.isArray(data)) return data;
  if (!data || typeof data !== "object") return [];
  if (Array.isArray(data.results)) return data.results;
  if (Array.isArray(data.data)) return data.data;
  if (Array.isArray(data.items)) return data.items;
  return [];
}

// ============================================================
// LISTING NORMALIZERS
// ============================================================
function normListing(raw) {
  if (!raw) return null;
  return {
    id: raw.id ?? raw.promotion_id ?? raw.banner_id ?? raw.transaction_id,
    listingId: raw.listingId ?? raw.listing_id ?? raw.listing?.id ?? null,
    title: raw.title || raw.listing_title || raw.listing?.title || "",
    category: raw.category || raw.listing?.category || "",
    seller_name:
      raw.seller_name ||
      raw.seller ||
      raw.user_name ||
      raw.seller?.name ||
      raw.listing?.seller_name ||
      "",
    amount: Number(raw.amount ?? raw.fee_amount ?? raw.total) || 0,
    price: raw.price != null ? Number(raw.price) : null,
    daysRemaining:
      Number(raw.daysRemaining ?? raw.days_remaining ?? raw.days_left) || 0,
    date:
      raw.date || raw.created_at || raw.createdAt || raw.paid_at || null,
    // Hali ya promotion
    status: raw.status || "ACTIVE",
    paused_by_admin: Boolean(raw.paused_by_admin || raw.pausedByAdmin),
    admin_note: raw.admin_note || "",
    active: raw.active !== false,
    // Aina ya promotion (kwa filtering/refund mapping)
    promotionType:
      raw.promotionType || raw.promotion_type || raw.banner_type || null,
  };
}

function normListingList(list) {
  if (!Array.isArray(list)) return [];
  return list.map(normListing).filter(Boolean);
}

// ============================================================
// CAMPAIGN NORMALIZER
// ============================================================
function toBilingual(field) {
  if (!field) return { sw: "", en: "" };
  if (typeof field === "string") return { sw: field, en: field };
  return {
    sw: field.sw || field.en || "",
    en: field.en || field.sw || "",
  };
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
// FALLBACK FETCHERS — kwa kila aina ya promotion
// ============================================================
async function _fetchBoostedFallback() {
  try {
    const data = await api.get("/banners/?type=BOOST&active=true");
    return normListingList(asList(data));
  } catch {
    return [];
  }
}

async function _fetchLeadingFallback() {
  try {
    const data = await api.get("/banners/?type=LEADING&active=true");
    return normListingList(asList(data));
  } catch {
    return [];
  }
}

async function _fetchAdvertiseFallback() {
  try {
    const data = await api.get("/banners/?type=ADVERTISEMENT&active=true");
    return normListingList(asList(data));
  } catch {
    return [];
  }
}

async function _fetchReservationsFallback() {
  try {
    const data = await api.get("/reservations/?status=ACTIVE");
    return normListingList(asList(data));
  } catch {
    return [];
  }
}

async function _fetchSuccessFeeFallback() {
  try {
    const data = await api.get("/transactions/?type=SUCCESS_FEE");
    return normListingList(asList(data));
  } catch {
    return [];
  }
}

async function _fetchListingFeeFallback() {
  try {
    const data = await api.get("/transactions/?type=LISTING_FEE");
    return normListingList(asList(data));
  } catch {
    return [];
  }
}

// ============================================================
// HYDRATE — ANALYTICS
// ============================================================
async function _hydratePromoImpl() {
  try {
    const data = await promotionsApi.analytics();

    // Debug — angalia kile backend inarudisha (ondoa baadaye)
    if (typeof console !== "undefined") {
      console.log("[Promotions] analytics raw:", data);
    }

    // Chukua lists moja kwa moja kama zipo (support snake_case pia)
    let boosted = normListingList(
      data?.boostedListings || data?.boosted_listings
    );
    let leading = normListingList(
      data?.leadingListings || data?.leading_listings
    );
    let advertised = normListingList(
      data?.advertisedListings || data?.advertised_listings
    );
    let reserved = normListingList(
      data?.reservedListings || data?.reserved_listings
    );
    let successFee = normListingList(
      data?.successFeeDeals || data?.success_fee_deals
    );
    let listingFee = normListingList(
      data?.listingFeeTransactions || data?.listing_fee_transactions
    );

    // FALLBACK: kama analytics haitoi list, chukua kutoka endpoints nyingine
    const needBoost = boosted.length === 0;
    const needLeading = leading.length === 0;
    const needAdvertise = advertised.length === 0;
    const needReserve = reserved.length === 0;
    const needSuccess = successFee.length === 0;
    const needListing = listingFee.length === 0;

    if (
      needBoost ||
      needLeading ||
      needAdvertise ||
      needReserve ||
      needSuccess ||
      needListing
    ) {
      const [
        fbBoost,
        fbLeading,
        fbAdvertise,
        fbReserve,
        fbSuccess,
        fbListing,
      ] = await Promise.all([
        needBoost ? _fetchBoostedFallback() : Promise.resolve([]),
        needLeading ? _fetchLeadingFallback() : Promise.resolve([]),
        needAdvertise ? _fetchAdvertiseFallback() : Promise.resolve([]),
        needReserve ? _fetchReservationsFallback() : Promise.resolve([]),
        needSuccess ? _fetchSuccessFeeFallback() : Promise.resolve([]),
        needListing ? _fetchListingFeeFallback() : Promise.resolve([]),
      ]);

      if (needBoost) boosted = fbBoost;
      if (needLeading) leading = fbLeading;
      if (needAdvertise) advertised = fbAdvertise;
      if (needReserve) reserved = fbReserve;
      if (needSuccess) successFee = fbSuccess;
      if (needListing) listingFee = fbListing;

      if (typeof console !== "undefined") {
        console.log("[Promotions] fallback results:", {
          boosted: fbBoost.length,
          leading: fbLeading.length,
          advertised: fbAdvertise.length,
          reserved: fbReserve.length,
          successFee: fbSuccess.length,
          listingFee: fbListing.length,
        });
      }
    }

    const merged = {
      ...EMPTY_ANALYTICS,
      ...data,
      boostedListings: boosted,
      leadingListings: leading,
      advertisedListings: advertised,
      reservedListings: reserved,
      successFeeDeals: successFee,
      listingFeeTransactions: listingFee,
      counts: {
        ...EMPTY_ANALYTICS.counts,
        ...(data?.counts || {}),
        // Recompute counts kutoka lists halisi (ukweli wa data)
        boosted: boosted.length,
        leading: leading.length,
        advertised: advertised.length,
        reserved: reserved.length,
        successFee: successFee.length,
        listingFee: listingFee.length,
        totalActive:
          boosted.length +
          leading.length +
          advertised.length +
          reserved.length +
          successFee.length +
          listingFee.length,
      },
    };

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
    return { ok: true, count: normalized.length };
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
    // Refresh campaigns kutoka API
    await hydrateCampaignsFromApi();
    return { ok: true, active: res?.active };
  } catch (err) {
    return { ok: false, error: err };
  }
}

// ============================================================
// PROMOTION ADMIN ACTIONS — pause / resume / cancel
// ============================================================
export async function pausePromotionAsync(type, id, reason = "") {
  if (!type || !id) {
    return { ok: false, error: new Error("type + id required") };
  }
  try {
    const res = await promotionsApi.admin.pause(type, id, reason);
    // Refresh analytics ili UI ionyeshe hali mpya
    await hydratePromotionsAnalyticsFromApi();
    return { ok: true, data: res };
  } catch (err) {
    return { ok: false, error: err };
  }
}

export async function resumePromotionAsync(type, id, note = "") {
  if (!type || !id) {
    return { ok: false, error: new Error("type + id required") };
  }
  try {
    const res = await promotionsApi.admin.resume(type, id, note);
    await hydratePromotionsAnalyticsFromApi();
    return { ok: true, data: res };
  } catch (err) {
    return { ok: false, error: err };
  }
}

/**
 * Cancel promotion. Kama `refund === true`, backend itaunda Refund record
 * na admin atashughulikia kwenye Refunds section.
 */
export async function cancelPromotionAsync(
  type,
  id,
  reason = "",
  refund = false
) {
  if (!type || !id) {
    return { ok: false, error: new Error("type + id required") };
  }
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
  const [a, setA] = useState(() => readJson(A_KEY, null));
  const [c, setC] = useState(() => getCampaigns());

  useEffect(() => {
    hydratePromotionsAnalyticsFromApi();
    hydrateCampaignsFromApi();

    const sa = () => setA(readJson(A_KEY, null));
    const sc = () => setC(getCampaigns());

    window.addEventListener("storage", sa);
    window.addEventListener(A_EV, sa);
    window.addEventListener("storage", sc);
    window.addEventListener(C_EV, sc);

    return () => {
      window.removeEventListener("storage", sa);
      window.removeEventListener(A_EV, sa);
      window.removeEventListener("storage", sc);
      window.removeEventListener(C_EV, sc);
    };
  }, []);

  const base =
    a && typeof a === "object" ? { ...EMPTY_ANALYTICS, ...a } : EMPTY_ANALYTICS;

  return { ...base, campaigns: c, source: a ? "api" : "empty" };
}

export function useCampaigns() {
  const [list, setList] = useState(() => getCampaigns());

  useEffect(() => {
    hydrateCampaignsFromApi();
    const sync = () => setList(getCampaigns());
    window.addEventListener("storage", sync);
    window.addEventListener(C_EV, sync);
    return () => {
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