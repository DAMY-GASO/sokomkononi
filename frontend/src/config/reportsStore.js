// ============================================================
// reportsStore.js — API-only via /api/finance/reports/
//
// Marekebisho (cache-first):
//  - REPORTS_TTL_MS = dakika 5.
//  - hydrateReportsFromApi: cache-first; 429 → cache.
//  - Dedupe ya in-flight.
// ============================================================
import { useEffect, useState } from "react";
import { api } from "../api/client.js";

const KEY = "sokomkononi_reports_cache_v2";
const HYDRATED_AT_KEY = "sokomkononi_reports_at";
const EV = "sokomkononi:reports-updated";

const REPORTS_TTL_MS = 5 * 60 * 1000; // dakika 5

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

const EMPTY = {
  totalUsers: 0,
  totalSellers: 0,
  totalBuyers: 0,
  totalListings: 0,
  liveListings: 0,
  soldListings: 0,
  totalDeals: 0,
  completedDeals: 0,
  disputedDeals: 0,
  totalRevenue: 0,
  conversionRate: 0,
  usersGrowth: [],
  listingsGrowth: [],
  revenueByMonth: [],
  revenueByDay: [],
  usersBreakdown: { sellers: 0, buyers: 0, both: 0, neither: 0, admins: 0 },
  listingsBreakdown: {},
  dealsBreakdown: {},
  dealsByStatus: {
    negotiating: 0,
    offer_sent: 0,
    accepted: 0,
    reserved: 0,
    awaiting_final_payment: 0,
    payment_proof_submitted: 0,
    completed: 0,
    disputed: 0,
    cancelled: 0,
  },
  revenueByStream: {},
  topSellers: [],
  mostViewedListings: [],
  topCategories: [],
  topLocations: [],
  source: "empty",
};

function read() {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
function write(d) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(KEY, JSON.stringify(d));
  window.dispatchEvent(new Event(EV));
}

function pickNum(obj, ...keys) {
  for (const k of keys) {
    if (obj && obj[k] != null) return Number(obj[k]) || 0;
  }
  return 0;
}
function pickArr(obj, ...keys) {
  for (const k of keys) {
    if (obj && Array.isArray(obj[k])) return obj[k];
  }
  return [];
}

const API_TO_FRONTEND_DEAL_STATUS = {
  OPEN: "negotiating",
  PENDING: "negotiating",
  NEW: "negotiating",
  NEGOTIATING: "negotiating",
  OFFER_SENT: "offer_sent",
  ACCEPTED: "accepted",
  DECLINED: "declined",
  REJECTED: "declined",
  RESERVED: "reserved",
  RESERVATION_PAID: "reserved",
  RESERVATION_PENDING: "reserved",
  RESERVATION_CONFIRMED: "reserved",
  INSPECTION: "inspecting",
  INSPECTING: "inspecting",
  READY_FOR_FINAL_PAYMENT: "awaiting_final_payment",
  AWAITING_FINAL_PAYMENT: "awaiting_final_payment",
  PAYMENT_PROOF_SUBMITTED: "payment_proof_submitted",
  FINAL_PAYMENT_SUBMITTED: "payment_proof_submitted",
  COMPLETED: "completed",
  DONE: "completed",
  CANCELLED: "cancelled",
  CANCELED: "cancelled",
  EXPIRED: "cancelled",
  DISPUTED: "disputed",
};

function normalizeBreakdown(rawObj, mapper = null) {
  const out = {};
  if (!rawObj || typeof rawObj !== "object") return out;
  Object.entries(rawObj).forEach(([key, count]) => {
    const upper = String(key).toUpperCase();
    const feKey = mapper ? mapper[upper] || String(key).toLowerCase() : String(key).toLowerCase();
    out[feKey] = (out[feKey] || 0) + (Number(count) || 0);
  });
  return out;
}

function buildFromApi(raw) {
  const src = raw || {};
  const overview = src.overview || src.summary || src;

  const rawDealsBreakdown =
    src.dealsBreakdown ||
    src.deals_breakdown ||
    src.dealsByStatus ||
    src.deals_by_status ||
    {};
  const dealsBreakdown = normalizeBreakdown(
    rawDealsBreakdown,
    API_TO_FRONTEND_DEAL_STATUS,
  );

  const rawListingsBreakdown =
    src.listingsBreakdown || src.listings_breakdown || {};
  const listingsBreakdown = normalizeBreakdown(rawListingsBreakdown);

  const rawUsersBreakdown = src.usersBreakdown || src.users_breakdown || {};
  const usersBreakdown = {
    sellers: Number(rawUsersBreakdown.sellers) || 0,
    buyers: Number(rawUsersBreakdown.buyers) || 0,
    both: Number(rawUsersBreakdown.both) || 0,
    neither: Number(rawUsersBreakdown.neither) || 0,
    admins: Number(rawUsersBreakdown.admins) || 0,
  };

  const rawRevenueByStream = src.revenueByStream || src.revenue_by_stream || {};
  const revenueByStream = {};
  Object.entries(rawRevenueByStream).forEach(([key, val]) => {
    revenueByStream[key] = Number(val) || 0;
  });

  const dealsByStatus = {
    negotiating: dealsBreakdown.negotiating || 0,
    offer_sent: dealsBreakdown.offer_sent || 0,
    accepted: dealsBreakdown.accepted || 0,
    reserved: dealsBreakdown.reserved || 0,
    awaiting_final_payment: dealsBreakdown.awaiting_final_payment || 0,
    payment_proof_submitted: dealsBreakdown.payment_proof_submitted || 0,
    completed: dealsBreakdown.completed || 0,
    disputed: dealsBreakdown.disputed || 0,
    cancelled: dealsBreakdown.cancelled || 0,
  };

  return {
    totalUsers: pickNum(overview, "totalUsers", "total_users", "users"),
    totalSellers: pickNum(overview, "totalSellers", "total_sellers", "sellers"),
    totalBuyers: pickNum(overview, "totalBuyers", "total_buyers", "buyers"),
    totalListings: pickNum(overview, "totalListings", "total_listings", "listings"),
    liveListings: pickNum(overview, "liveListings", "live_listings"),
    soldListings: pickNum(overview, "soldListings", "sold_listings"),
    totalDeals: pickNum(overview, "totalDeals", "total_deals", "deals"),
    completedDeals: pickNum(overview, "completedDeals", "completed_deals"),
    disputedDeals: pickNum(overview, "disputedDeals", "disputed_deals"),
    totalRevenue: pickNum(overview, "totalRevenue", "total_revenue", "revenue"),
    conversionRate: pickNum(overview, "conversionRate", "conversion_rate"),

    usersGrowth: pickArr(src, "usersGrowth", "users_growth").map((d) => ({
      date: d.date || d.day || d.label,
      label: d.label || d.date || d.day || "",
      count: Number(d.count) || 0,
      cumulative: Number(d.cumulative ?? d.total ?? 0) || 0,
    })),

    listingsGrowth: pickArr(src, "listingsGrowth", "listings_growth").map((d) => ({
      date: d.date || d.day || d.label,
      label: d.label || d.date || d.day || "",
      count: Number(d.count) || 0,
    })),

    revenueByMonth: pickArr(src, "revenueByMonth", "revenue_by_month").map((d) => ({
      date: d.date || d.month || d.label,
      label: d.label || d.month || "",
      total: Number(d.total ?? d.revenue) || 0,
    })),

    revenueByDay: pickArr(src, "revenueByDay", "revenue_by_day").map((d) => ({
      date: d.date || d.day || d.label,
      label: d.label || d.date || d.day || "",
      total: Number(d.total ?? d.revenue) || 0,
    })),

    usersBreakdown,
    listingsBreakdown,
    dealsBreakdown,
    dealsByStatus,
    revenueByStream,

    topSellers: pickArr(src, "topSellers", "top_sellers").map((s) => ({
      name: s.name || s.seller_name || "—",
      listings: Number(s.listings) || 0,
      views: Number(s.views) || 0,
    })),

    mostViewedListings: pickArr(src, "mostViewedListings", "most_viewed_listings").map((l) => ({
      id: l.id,
      title: l.title || "—",
      views: Number(l.views) || 0,
      price: Number(l.price) || 0,
    })),

    topCategories: pickArr(src, "topCategories", "top_categories").map((c) => ({
      key: c.key || c.category__slug || "—",
      name: c.name || c.category__name || "—",
      count: Number(c.count) || 0,
      views: Number(c.views) || 0,
    })),

    topLocations: pickArr(src, "topLocations", "top_locations").map((l) => ({
      name: l.name || l.location || "—",
      count: Number(l.count) || 0,
      views: Number(l.views) || 0,
    })),

    source: "api",
  };
}

// ============================================================
// HYDRATE — cache-first + dedupe
// ============================================================
let _reportsInFlight = null;

export async function hydrateReportsFromApi({ force = false } = {}) {
  // Cache-first: kama tumeshahydrate dakika 5 zilizopita, usipige API.
  if (!force) {
    const lastAt = readTimestamp(HYDRATED_AT_KEY);
    const existing = read();
    if (existing && Date.now() - lastAt < REPORTS_TTL_MS) {
      return { ok: true, data: existing, cached: true };
    }
  }

  if (_reportsInFlight) return _reportsInFlight;

  _reportsInFlight = (async () => {
    try {
      const raw = await api.get("/finance/reports/");
      console.info(
        "[reportsStore] /finance/reports/ keys:",
        Object.keys(raw || {}),
        raw,
      );
      const data = buildFromApi(raw);
      write(data);
      writeTimestamp(HYDRATED_AT_KEY);
      return { ok: true, data };
    } catch (err) {
      console.warn(
        "[reportsStore] /finance/reports/ failed:",
        err?.status,
        err?.message,
      );
      if (err?.status === 429 && read()) {
        return { ok: true, data: read(), cached: true };
      }
      return { ok: false, error: err };
    } finally {
      _reportsInFlight = null;
    }
  })();

  return _reportsInFlight;
}

// ============================================================
// READS / MUTATIONS
// ============================================================
export function getReportsCache() {
  return read();
}
export function clearReportsCache() {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(KEY);
  window.localStorage.removeItem(HYDRATED_AT_KEY);
  window.dispatchEvent(new Event(EV));
}

export async function refreshReports() {
  return hydrateReportsFromApi({ force: true });
}

// ============================================================
// HOOKS
// ============================================================
export function useReports() {
  const [data, setData] = useState(() => read() || EMPTY);
  useEffect(() => {
    hydrateReportsFromApi().then((r) => {
      if (r.ok && r.data) setData(r.data);
      else setData(read() || EMPTY);
    });
    const sync = () => setData(read() || EMPTY);
    window.addEventListener("storage", sync);
    window.addEventListener(EV, sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener(EV, sync);
    };
  }, []);
  return data;
}