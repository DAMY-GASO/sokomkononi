// ============================================================
// userCreditsStore.js — API-only via /api/credits/
//
// Marekebisho (cache-first):
//  - CREDITS_TTL_MS = dakika 2.
//  - hydrateUserCreditsFromApi: cache-first; 429 → cache.
//  - useUserCredits: hydrate inaheshimu cache.
// ============================================================
import { useEffect, useState } from "react";
import { api } from "../api/client";

const KEY = "sokomkononi_user_credits_v1";
const HYDRATED_AT_KEY = "sokomkononi_user_credits_at";
const EV = "sokomkononi:user-credits-updated";

const CREDITS_TTL_MS = 2 * 60 * 1000; // dakika 2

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
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return {};
    const p = JSON.parse(raw);
    return p && typeof p === "object" ? p : {};
  } catch {
    return {};
  }
}
function write(map) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(KEY, JSON.stringify(map));
  window.dispatchEvent(new Event(EV));
}
function norm(list) {
  const out = { services: [] };
  for (const item of list || []) {
    const key = item.service_key || item.serviceKey;
    if (!key) continue;
    out[key] = {
      remaining: Number(item.remaining ?? 0) || 0,
      total: Number(item.total ?? 0) || 0,
      expiresAt: item.expires_at || item.expiresAt || null,
      lastBundleId: item.last_bundle_code || item.lastBundleCode || null,
      lastBundleName: item.last_bundle_name || item.lastBundleName || null,
    };
  }
  return out;
}

export function getUserCredits(userId) {
  if (!userId) return null;
  return read()[userId] || null;
}
export function getCreditBalance(userId, service) {
  const c = getUserCredits(userId);
  return c?.[service]?.remaining || 0;
}
export function checkCredit(userId, service, amount = 1) {
  const c = getUserCredits(userId);
  if (!c) return { hasCredit: false, remaining: 0 };
  const entry = c[service];
  if (!entry) return { hasCredit: false, remaining: 0 };
  if (entry.expiresAt && new Date(entry.expiresAt).getTime() < Date.now()) {
    return { hasCredit: false, remaining: 0, expired: true };
  }
  return {
    hasCredit: entry.remaining >= amount,
    remaining: entry.remaining,
  };
}

const CONSUME_PATH =
  (typeof import.meta !== "undefined" &&
    import.meta.env &&
    import.meta.env.VITE_CREDITS_CONSUME_PATH) ||
  "/credits/consume/";

export async function consumeCreditAsync(userId, service, amount = 1, reference = "") {
  try {
    const res = await api.post(CONSUME_PATH, {
      service_key: service,
      amount,
      ...(reference ? { reference } : {}),
    });
    await hydrateUserCreditsFromApi(userId, { force: true });
    const fresh = getCreditBalance(userId, service);
    return { success: true, remaining: fresh, data: res };
  } catch (err) {
    return {
      success: false,
      remaining: getCreditBalance(userId, service),
      error: err,
    };
  }
}

export function consumeCredit() {
  console.warn(
    "[userCredits] consumeCredit() is deprecated and now a NO-OP. " +
      "Use consumeCreditAsync(). Returning {success:false} so callers fall back to real payment."
  );
  return { success: false, remaining: 0, deprecated: true };
}

export function addBundleCredits() {}

export function hasService(userId, service) {
  const c = getUserCredits(userId);
  return Boolean(c?.services?.includes(service));
}

let _hydrateInFlight = null;

export async function hydrateUserCreditsFromApi(userId, { force = false } = {}) {
  if (!userId) return { ok: false };

  if (!force) {
    const lastAt = readTimestamp(HYDRATED_AT_KEY);
    const existing = getUserCredits(userId);
    if (existing && Date.now() - lastAt < CREDITS_TTL_MS) {
      return { ok: true, credits: existing, cached: true };
    }
  }

  if (_hydrateInFlight) return _hydrateInFlight;

  _hydrateInFlight = (async () => {
    try {
      const [creditsData, servicesData] = await Promise.all([
        api.get("/credits/"),
        api.get("/credits/services/").catch(() => []),
      ]);
      const list = Array.isArray(creditsData)
        ? creditsData
        : creditsData?.results || [];
      const credits = norm(list);
      credits.services = Array.isArray(servicesData)
        ? servicesData.map((s) => s.service_key || s)
        : [];
      const all = read();
      write({ ...all, [userId]: credits });
      writeTimestamp(HYDRATED_AT_KEY);
      return { ok: true, credits };
    } catch (err) {
      if (err?.status === 429 && getUserCredits(userId)) {
        return { ok: true, credits: getUserCredits(userId), cached: true };
      }
      return { ok: false, error: err };
    } finally {
      _hydrateInFlight = null;
    }
  })();

  return _hydrateInFlight;
}

export function useUserCredits(userId) {
  const [c, setC] = useState(() => getUserCredits(userId));

  useEffect(() => {
    setC(getUserCredits(userId));
    if (!userId) return;

    let cancelled = false;
    hydrateUserCreditsFromApi(userId).then(() => {
      if (!cancelled) setC(getUserCredits(userId));
    });

    const sync = () => setC(getUserCredits(userId));
    window.addEventListener("storage", sync);
    window.addEventListener(EV, sync);
    return () => {
      cancelled = true;
      window.removeEventListener("storage", sync);
      window.removeEventListener(EV, sync);
    };
  }, [userId]);

  return c;
}

export function removeExpiredCredits() {}

export async function waitForCredit(
  userId,
  service,
  { attempts = 10, intervalMs = 2000 } = {}
) {
  for (let i = 0; i < attempts; i++) {
    const info = checkCredit(userId, service);
    if (info.hasCredit) return { ok: true, remaining: info.remaining };
    await new Promise((r) => setTimeout(r, intervalMs));
    await hydrateUserCreditsFromApi(userId, { force: true }).catch(() => {});
  }
  const finalInfo = checkCredit(userId, service);
  return { ok: finalInfo.hasCredit, remaining: finalInfo.remaining };
}