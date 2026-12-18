// ============================================================
// bundlesStore.js — API-only via /api/bundles/
//
// Marekebisho (cache-first):
//  - BUNDLES_TTL_MS = dakika 10.
//  - hydrateBundlesFromApi: cache-first; 429 → cache.
// ============================================================
import { useEffect, useState } from "react";
import { bundlesApi } from "../api/bundles.js";
import { guarded } from "./hydrateGuard.js";

const KEY = "sokomkononi_bundles_v1";
const HYDRATED_AT_KEY = "sokomkononi_bundles_at";
const EV = "sokomkononi:bundles-updated";

const BUNDLES_TTL_MS = 10 * 60 * 1000; // dakika 10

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

const TYPE_FROM_API = {
  LISTING: "listing",
  LEADING: "leading",
  BOOST: "boost",
  RESERVATION: "reservation",
  SUCCESS: "success",
  ADS: "ads",
  PREMIUM: "premium",
  PACKAGE: "package",
};

function norm(raw) {
  if (!raw) return null;
  return {
    id: raw.id,
    code: raw.code || "",
    type: TYPE_FROM_API[raw.type] || (raw.type || "package").toLowerCase(),
    name: raw.name || { sw: "", en: "" },
    description: raw.description || { sw: "", en: "" },
    price: Number(raw.price) || 0,
    credits: raw.credits || {},
    validityDays: raw.validityDays || raw.validity_days || 90,
    services: raw.services || [],
    discountPercent: raw.discountPercent || raw.discount_percent || 0,
    icon: raw.icon || "Package",
    color: raw.color || "night",
    active: raw.active !== false && raw.is_active !== false,
    featured: !!raw.featured,
    purchasesCount: Number(raw.purchasesCount ?? raw.purchases_count) || 0,
    creditsIssued: Number(raw.creditsIssued ?? raw.credits_issued) || 0,
    creditsIssuedByService:
      raw.creditsIssuedByService || raw.credits_issued_by_service || {},
  };
}

function toApi(form) {
  const credits =
    form.credits && typeof form.credits === "object"
      ? form.credits
      : { [form.type || "listing"]: Number(form.credits) || 1 };
  return {
    code: form.code,
    type: (form.type || "PACKAGE").toUpperCase(),
    name: form.name,
    description: form.description,
    price: Number(form.price) || 0,
    credits,
    validityDays: Number(form.validityDays) || 90,
    services: form.services || [],
    discountPercent: Number(form.discountPercent) || 0,
    icon: form.icon || "Package",
    color: form.color || "night",
    active: form.active !== false,
    featured: !!form.featured,
  };
}

// PATCH: tuma sehemu zilizobadilika tu, na kamwe usitume `code`.
function diffForApi(target, next) {
  const full = toApi({ ...target, ...next });
  const base = toApi(target);
  const out = {};
  for (const k of Object.keys(full)) {
    if (k === "code") continue;
    if (JSON.stringify(full[k]) !== JSON.stringify(base[k])) out[k] = full[k];
  }
  return out;
}

export function getBundles() {
  return read();
}

export function getActiveBundles() {
  return read().filter((b) => b.active !== false);
}

export function getBundle(id) {
  return read().find((b) => b.id === id) || null;
}

export function getBundlesByType(type) {
  return getActiveBundles().filter((b) => b.type === type);
}

export function resetBundles(list) {
  // Futa timestamp ili hydrate ijayo isitumie cache ya mtumiaji aliyetoka.
  try { window.localStorage.removeItem(HYDRATED_AT_KEY); } catch { /* noop */ }
  write(Array.isArray(list) ? list : []);
}

// ============================================================
// HYDRATE — cache-first + dedupe
// ============================================================
let _bundlesInFlight = null;

async function _hydrateBundlesFromApi_impl({ force = false } = {}) {
  if (!force) {
    const lastAt = readTimestamp(HYDRATED_AT_KEY);
    const existing = read();
    if (existing.length > 0 && Date.now() - lastAt < BUNDLES_TTL_MS) {
      return { ok: true, cached: true, count: existing.length };
    }
  }

  if (_bundlesInFlight) return _bundlesInFlight;

  _bundlesInFlight = (async () => {
    try {
      const d = await bundlesApi.list({ page_size: 200 });
      const list = Array.isArray(d) ? d : d?.results || [];
      const normalized = list.map(norm).filter(Boolean);
      write(normalized);
      writeTimestamp(HYDRATED_AT_KEY);
      return { ok: true, count: normalized.length };
    } catch (err) {
      if (err?.status === 429 && read().length > 0) {
        return { ok: true, cached: true, count: read().length };
      }
      return { ok: false, error: err };
    } finally {
      _bundlesInFlight = null;
    }
  })();

  return _bundlesInFlight;
}

export async function createBundleAsync(form) {
  if (!form?.code?.trim()) {
    return { ok: false, error: new Error("Bundle code/ID required") };
  }
  if (!form?.name?.sw?.trim() || !form?.name?.en?.trim()) {
    return {
      ok: false,
      error: new Error("Bilingual name (SW+EN) required"),
    };
  }
  try {
    const raw = await bundlesApi.create(toApi(form));
    const created = norm(raw);
    write([created, ...read()]);
    return { ok: true, bundle: created };
  } catch (err) {
    return { ok: false, error: err };
  }
}

export async function updateBundleAsync(id, patch) {
  const target = getBundle(id);
  if (!target) return { ok: false, error: new Error("Bundle not found") };
  try {
    const changes = diffForApi(target, patch);
    if (Object.keys(changes).length === 0) {
      return { ok: true, bundle: target };
    }
    const raw = await bundlesApi.update(id, changes);
    const updated = norm(raw);
    write(read().map((b) => (b.id === id ? updated : b)));
    return { ok: true, bundle: updated };
  } catch (err) {
    return { ok: false, error: err };
  }
}

export async function removeBundleAsync(id) {
  try {
    await bundlesApi.remove(id);
    write(read().filter((b) => b.id !== id));
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err };
  }
}

export async function toggleBundleActiveAsync(id) {
  const target = getBundle(id);
  if (!target) return { ok: false, error: new Error("Bundle not found") };
  try {
    const raw = await bundlesApi.toggleActive(id);
    const updated = norm(raw) || { ...target, active: !target.active };
    write(read().map((b) => (b.id === id ? updated : b)));
    return { ok: true, active: updated.active };
  } catch (err) {
    return { ok: false, error: err };
  }
}

function normPurchase(raw) {
  if (!raw) return null;
  const bundle = raw.bundle || {};
  const user = raw.user || {};
  return {
    id: raw.id,
    bundle: {
      id: bundle.id,
      code: bundle.code || "",
      type: bundle.type || "",
      name: bundle.name || { sw: "", en: "" },
    },
    user: {
      id: user.id,
      name: user.name || "",
      email: user.email || "",
      phone: user.phone || "",
    },
    amount: Number(raw.amount) || 0,
    status: raw.status || "PENDING",
    paymentReference: raw.paymentReference ?? raw.payment_reference ?? "",
    paidAt: raw.paidAt ?? raw.paid_at ?? null,
    expiresAt: raw.expiresAt ?? raw.expires_at ?? null,
    createdAt: raw.createdAt ?? raw.created_at ?? null,
    credits: raw.credits || {},
    creditsTotal: Number(raw.creditsTotal ?? raw.credits_total) || 0,
  };
}

export async function fetchBundlePurchasesAsync(params = {}) {
  try {
    const d = await bundlesApi.admin.purchases(params);
    const list = Array.isArray(d) ? d : d?.results || [];
    const s = d?.summary || {};
    return {
      ok: true,
      items: list.map(normPurchase).filter(Boolean),
      count: Number(d?.count ?? list.length) || 0,
      summary: {
        count: Number(s.count) || 0,
        paidCount: Number(s.paidCount) || 0,
        paidAmount: Number(s.paidAmount) || 0,
        creditsIssued: Number(s.creditsIssued) || 0,
      },
    };
  } catch (err) {
    return { ok: false, error: err };
  }
}

export function useBundles() {
  const [list, setList] = useState(() => read());

  useEffect(() => {
    hydrateBundlesFromApi();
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

export function useActiveBundles() {
  return useBundles().filter((b) => b.active !== false);
}

export function useBundlesByType(type) {
  return useBundles().filter((b) => b.active !== false && b.type === type);
}

export function initializeBundles() {
  return [];
}

export const hydrateBundlesFromApi = guarded(_hydrateBundlesFromApi_impl, {
  key: "hydrateBundlesFromApi",
});