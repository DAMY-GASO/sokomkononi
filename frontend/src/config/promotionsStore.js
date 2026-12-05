// src/config/promotionsStore.js
// ============================================================
// promotionsStore.js — API-only
//
// KANUNI FINAL:
//  1. Boost/Leading/Advertise → /banners/?type=...&active=true
//  2. Uhifadhi → /bookings/ (bookings zilizofanyika)
//  3. Listing Fee → IDADI ya mali zilizolipiwa (/transactions/?type=LISTING_FEE)
//  4. Success Fee → IDADI ya mali zenye success fee (/transactions/?type=SUCCESS_FEE)
//  5. Test data ("Report download", "test") inaondolewa
//  6. Kiasi cha fedha (TZS) kinaonekana Overview/Reports — sio hapa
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

function asCount(data) {
  // Kwa transactions, tunahitaji COUNT tu (idadi), sio items
  if (data == null) return 0;
  if (typeof data === "number") return data;
  if (typeof data === "object") {
    if (typeof data.count === "number") return data.count;
    if (typeof data.total === "number") return data.total;
    if (Array.isArray(data.results)) return data.results.length;
    if (Array.isArray(data.data)) return data.data.length;
    if (Array.isArray(data.items)) return data.items.length;
  }
  if (Array.isArray(data)) return data.length;
  return 0;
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
    price: raw.price != null ? Number(raw.price) : null,
    daysRemaining:
      Number(
        raw.daysRemaining ?? raw.days_remaining ?? raw.days_left
      ) || 0,
    date:
      raw.date ||
      raw.created_at ||
      raw.createdAt ||
      raw.paid_at ||
      raw.booking_date ||
      raw.reserved_at ||
      null,
    status: raw.status || "ACTIVE",
    paused_by_admin: Boolean(raw.paused_by_admin || raw.pausedByAdmin),
    admin_note: asString(raw.admin_note),
    active: raw.active !== false,
    promotionType:
      normalizeType(
        raw.promotionType ||
          raw.promotion_type ||
          raw.banner_type ||
          raw.type
      ) || null,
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
        } else if (expectedType === "SUCCESS_FEE") {
          if (t !== "SUCCESS_FEE") return false;
        } else if (expectedType === "LISTING_FEE") {
          if (t !== "LISTING_FEE") return false;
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
// FALLBACK FETCHERS
// ============================================================
async function _tryEndpoints(urls) {
  for (const url of urls) {
    try {
      const data = await api.get(url);
      const list = asList(data);
      if (list.length > 0) return list;
    } catch {
      // jaribu inayofuata
    }
  }
  return [];
}

async function _tryCount(urls) {
  for (const url of urls) {
    try {
      const data = await api.get(url);
      const count = asCount(data);
      if (count > 0) return count;
    } catch {
      // jaribu inayofuata
    }
  }
  return 0;
}

const _fetchBoosted = async () => {
  const list = await _tryEndpoints([
    "/banners/?type=BOOST&active=true",
    "/banners/?type=boost&active=true",
    "/banners/?type=BOOST",
  ]);
  return normListingList(list, "BOOST");
};

const _fetchLeading = async () => {
  const list = await _tryEndpoints([
    "/banners/?type=LEADING&active=true",
    "/banners/?type=leading&active=true",
    "/banners/?type=LEADING",
  ]);
  return normListingList(list, "LEADING");
};

const _fetchAdvertise = async () => {
  const list = await _tryEndpoints([
    "/banners/?type=ADVERTISEMENT&active=true",
    "/banners/?type=advertisement&active=true",
    "/banners/?type=ADVERTISE&active=true",
    "/banners/?type=ADVERTISEMENT",
  ]);
  return normListingList(list, "ADVERTISEMENT");
};

const _fetchReservations = async () => {
  const list = await _tryEndpoints([
    "/bookings/",
    "/bookings/?status=ACTIVE",
    "/reservations/",
    "/reservations/?status=ACTIVE",
  ]);
  return normListingList(list, "RESERVATION", { excludeTest: true });
};

// Success Fee — IDADI ya mali zenye success fee (sio kiasi)
const _fetchSuccessFeeCount = async () => {
  return _tryCount([
    "/transactions/?type=SUCCESS_FEE&count_only=true",
    "/transactions/?type=SUCCESS_FEE",
    "/payments/?type=SUCCESS_FEE",
  ]);
};

// Listing Fee — IDADI ya mali zilizolipiwa listing fee (sio kiasi)
const _fetchListingFeeCount = async () => {
  return _tryCount([
    "/transactions/?type=LISTING_FEE&count_only=true",
    "/transactions/?type=LISTING_FEE",
    "/payments/?type=LISTING_FEE",
  ]);
};

// ============================================================
// HYDRATE — ANALYTICS
// ============================================================
async function _hydratePromoImpl() {
  try {
    // ===== HATUA 1: chukua banners + bookings + counts =====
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
      _fetchAdvertise(),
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

    // ===== HATUA 2: campaigns count =====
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
      // Kwa success fee & listing fee — tunahifadhi items tupu (tunaonyesha count tu)
      successFeeDeals: [],
      listingFeeTransactions: [],
      counts: {
        boosted: boosted.length,
        leading: leading.length,
        advertised: advertised.length,
        reserved: reserved.length,
        // IDADI ya mali zenye success fee / listing fee (sio kiasi cha fedha)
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