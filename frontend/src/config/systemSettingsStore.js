// ============================================================
// systemSettingsStore.js — API-only via /api/system-settings/
//
// Marekebisho (cache-first):
//  - Kila slice (webhooks, app-store-links, contact-info,
//    platform-policy) ina TTL yake:
//      webhooks: dakika 30
//      app-store-links: dakika 60
//      contact-info: dakika 60
//      platform-policy: dakika 60
//  - Hydrate inaheshimu cache; force inaruka cache.
//  - 429: usifute cache.
//  - Sub-admins zimeondolewa. Webhooks: events 7.
// ============================================================
import { useEffect, useState } from "react";
import { api } from "../api/client";

export const WEBHOOK_EVENTS = [
  { id: "Payment Success", label: { sw: "Malipo Yamefanikiwa", en: "Payment Success" } },
  { id: "Payment Failed", label: { sw: "Malipo Yameshindikana", en: "Payment Failed" } },
  { id: "SMS Notification", label: { sw: "Taarifa ya SMS", en: "SMS Notification" } },
  { id: "New Listing", label: { sw: "Listing Mpya", en: "New Listing" } },
  { id: "User Registered", label: { sw: "Mtumiaji Mpya", en: "User Registered" } },
  { id: "Verification Approved", label: { sw: "Uthibitisho Umeidhinishwa", en: "Verification Approved" } },
  { id: "Dispute Opened", label: { sw: "Mgogoro Umefunguliwa", en: "Dispute Opened" } },
];

// ── Timestamps ──────────────────────────────────────────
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

// ============================================================
// SLICE BUILDER
// ============================================================
function makeSlice(key, event, initial, { ttlMs = 0, atKey = null } = {}) {
  const timestampKey = atKey || `${key}_at`;

  function read() {
    if (typeof window === "undefined") return initial;
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) return initial;
      const parsed = JSON.parse(raw);
      if (parsed == null) return initial;
      if (Array.isArray(initial) && !Array.isArray(parsed)) return initial;
      return parsed;
    } catch {
      return initial;
    }
  }
  function save(v) {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(key, JSON.stringify(v));
    window.dispatchEvent(new Event(event));
  }
  function isFresh() {
    if (!ttlMs) return false;
    return Date.now() - readTimestamp(timestampKey) < ttlMs;
  }
  function markFresh() {
    if (ttlMs) writeTimestamp(timestampKey);
  }
  function useSlice(onMount) {
    const [v, setV] = useState(() => read());
    useEffect(() => {
      onMount?.();
      const sync = () => setV(read());
      window.addEventListener("storage", sync);
      window.addEventListener(event, sync);
      return () => {
        window.removeEventListener("storage", sync);
        window.removeEventListener(event, sync);
      };
    }, []);
    return [v, save];
  }
  return { read, save, useSlice, isFresh, markFresh };
}

// ============================================================
// WEBHOOKS — TTL dakika 30
// ============================================================
const WEBHOOKS_TTL_MS = 30 * 60 * 1000;
const webhooks = makeSlice(
  "sokomkononi_webhooks_v1",
  "sokomkononi:webhooks-updated",
  [],
  { ttlMs: WEBHOOKS_TTL_MS }
);

function normWebhook(raw) {
  if (!raw) return null;
  return {
    id: raw.id,
    event: raw.event || "",
    url: raw.url || "",
    active: raw.active !== false,
    created_at: raw.created_at,
  };
}

export function getWebhooks() {
  return webhooks.read();
}

let _webhooksInFlight = null;

export async function hydrateWebhooksFromApi({ force = false } = {}) {
  if (!force && webhooks.isFresh()) {
    return { ok: true, cached: true, count: webhooks.read().length };
  }
  if (_webhooksInFlight) return _webhooksInFlight;
  _webhooksInFlight = (async () => {
    try {
      const d = await api.get("/system-settings/webhooks/?page_size=200");
      const list = Array.isArray(d) ? d : d?.results || [];
      webhooks.save(list.map(normWebhook).filter(Boolean));
      webhooks.markFresh();
      return { ok: true, count: list.length };
    } catch (err) {
      if (err?.status === 429 && webhooks.read().length > 0) {
        return { ok: true, cached: true, count: webhooks.read().length };
      }
      return { ok: false, error: err };
    } finally {
      _webhooksInFlight = null;
    }
  })();
  return _webhooksInFlight;
}

export async function addWebhookAsync({ event, url, active = true }) {
  if (!event || !url) {
    return { ok: false, error: new Error("event + url required") };
  }
  try {
    const raw = await api.post("/system-settings/webhooks/", {
      event,
      url,
      active,
    });
    const created = normWebhook(raw);
    webhooks.save([created, ...getWebhooks()]);
    return { ok: true, webhook: created };
  } catch (err) {
    return { ok: false, error: err };
  }
}

export async function removeWebhookAsync(id) {
  try {
    await api.delete(`/system-settings/webhooks/${id}/`);
    webhooks.save(getWebhooks().filter((w) => w.id !== id));
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err };
  }
}

export async function toggleWebhookAsync(id) {
  const cur = getWebhooks().find((w) => w.id === id);
  if (!cur) return { ok: false, error: new Error("Webhook not found") };
  const nextActive = !cur.active;
  try {
    const raw = await api.post(`/system-settings/webhooks/${id}/toggle/`, {});
    const updated = raw && raw.id ? normWebhook(raw) : { ...cur, active: nextActive };
    webhooks.save(getWebhooks().map((w) => (w.id === id ? updated : w)));
    return { ok: true, active: updated.active };
  } catch (err) {
    return { ok: false, error: err };
  }
}

export function useWebhooks() {
  return webhooks.useSlice(() => hydrateWebhooksFromApi());
}

// ============================================================
// APP STORE LINKS — TTL dakika 60
// ============================================================
const APP_STORE_TTL_MS = 60 * 60 * 1000;
const appStoreLinks = makeSlice(
  "sokomkononi_app_store_links_v1",
  "sokomkononi:app-store-links-updated",
  { play: "", appstore: "" },
  { ttlMs: APP_STORE_TTL_MS }
);

export function getAppStoreLinks() {
  return appStoreLinks.read();
}

let _appStoreInFlight = null;

export async function hydrateAppStoreLinksFromApi({ force = false } = {}) {
  if (!force && appStoreLinks.isFresh()) {
    return { ok: true, cached: true };
  }
  if (_appStoreInFlight) return _appStoreInFlight;
  _appStoreInFlight = (async () => {
    try {
      const d = await api.get("/system-settings/app-store-links/");
      appStoreLinks.save({ play: d?.play || "", appstore: d?.appstore || "" });
      appStoreLinks.markFresh();
      return { ok: true };
    } catch (err) {
      if (err?.status === 429 && appStoreLinks.read().play) {
        return { ok: true, cached: true };
      }
      return { ok: false, error: err };
    } finally {
      _appStoreInFlight = null;
    }
  })();
  return _appStoreInFlight;
}

export async function saveAppStoreLinksAsync(links) {
  const payload = { play: links.play || "", appstore: links.appstore || "" };
  try {
    await api.post("/system-settings/app-store-links/", payload);
    appStoreLinks.save(payload);
    appStoreLinks.markFresh();
    return { ok: true, links: payload };
  } catch (err) {
    return { ok: false, error: err };
  }
}

export function useAppStoreLinks() {
  return appStoreLinks.useSlice(() => hydrateAppStoreLinksFromApi());
}

// ============================================================
// CONTACT INFO — TTL dakika 60
// ============================================================
const DEFAULT_CONTACT = {
  email: "support@sokomkononi.co.tz",
  phone: "+255743895038",
  whatsapp: "255743895038",
  address: "Dar es Salaam, Tanzania",
  facebook: "",
  instagram: "",
  x: "",
  linkedin: "",
  tiktok: "",
  youtube: "",
};

const CONTACT_TTL_MS = 60 * 60 * 1000;
const contactInfo = makeSlice(
  "sokomkononi_contact_info_v1",
  "sokomkononi:contact-info-updated",
  DEFAULT_CONTACT,
  { ttlMs: CONTACT_TTL_MS }
);

export function getContactInfo() {
  return contactInfo.read();
}

let _contactInFlight = null;

export async function hydrateContactInfoFromApi({ force = false } = {}) {
  if (!force && contactInfo.isFresh()) {
    return { ok: true, cached: true };
  }
  if (_contactInFlight) return _contactInFlight;
  _contactInFlight = (async () => {
    try {
      const d = await api.get("/system-settings/contact-info/");
      contactInfo.save({
        email: d?.email || DEFAULT_CONTACT.email,
        phone: d?.phone || DEFAULT_CONTACT.phone,
        whatsapp: d?.whatsapp || DEFAULT_CONTACT.whatsapp,
        address: d?.address || DEFAULT_CONTACT.address,
        facebook: d?.facebook || "",
        instagram: d?.instagram || "",
        x: d?.x || "",
        linkedin: d?.linkedin || "",
        tiktok: d?.tiktok || "",
        youtube: d?.youtube || "",
      });
      contactInfo.markFresh();
      return { ok: true };
    } catch (err) {
      if (err?.status === 429 && contactInfo.read().email) {
        return { ok: true, cached: true };
      }
      return { ok: false, error: err };
    } finally {
      _contactInFlight = null;
    }
  })();
  return _contactInFlight;
}

export async function saveContactInfoAsync(info) {
  const payload = {
    email: info.email || "",
    phone: info.phone || "",
    whatsapp: info.whatsapp || "",
    address: info.address || "",
    facebook: info.facebook || "",
    instagram: info.instagram || "",
    x: info.x || "",
    linkedin: info.linkedin || "",
    tiktok: info.tiktok || "",
    youtube: info.youtube || "",
  };
  try {
    await api.post("/system-settings/contact-info/", payload);
    contactInfo.save(payload);
    contactInfo.markFresh();
    return { ok: true, info: payload };
  } catch (err) {
    return { ok: false, error: err };
  }
}

export function useContactInfo() {
  return contactInfo.useSlice(() => hydrateContactInfoFromApi());
}

// ============================================================
// PLATFORM POLICY — TTL dakika 60
// ============================================================
const POLICY_TTL_MS = 60 * 60 * 1000;
const platformPolicy = makeSlice(
  "sokomkononi_platform_policy_v1",
  "sokomkononi:platform-policy-updated",
  { listingLifetimeDays: 60 },
  { ttlMs: POLICY_TTL_MS }
);

export function getPlatformPolicy() {
  return platformPolicy.read();
}

let _policyInFlight = null;

export async function hydratePlatformPolicyFromApi({ force = false } = {}) {
  if (!force && platformPolicy.isFresh()) {
    return { ok: true, cached: true };
  }
  if (_policyInFlight) return _policyInFlight;
  _policyInFlight = (async () => {
    try {
      const d = await api.get("/system-settings/platform-policy/");
      platformPolicy.save({
        listingLifetimeDays: d?.listing_lifetime_days ?? 60,
      });
      platformPolicy.markFresh();
      return { ok: true };
    } catch (err) {
      if (err?.status === 429) {
        return { ok: true, cached: true };
      }
      return { ok: false, error: err };
    } finally {
      _policyInFlight = null;
    }
  })();
  return _policyInFlight;
}

export async function updatePlatformPolicyAsync({ listingLifetimeDays }) {
  const days = Number(listingLifetimeDays);
  if (!Number.isFinite(days) || days < 1 || days > 365) {
    return {
      ok: false,
      error: new Error("listingLifetimeDays must be 1..365"),
    };
  }
  try {
    await api.post("/system-settings/platform-policy/", {
      listing_lifetime_days: days,
    });
    platformPolicy.save({ listingLifetimeDays: days });
    platformPolicy.markFresh();
    return { ok: true, policy: { listingLifetimeDays: days } };
  } catch (err) {
    return { ok: false, error: err };
  }
}

export function usePlatformPolicy() {
  return platformPolicy.useSlice(() => hydratePlatformPolicyFromApi());
}

// ============================================================
// BULK HYDRATE
// ============================================================
export async function hydrateAllSystemSettings({ force = false } = {}) {
  const [w, a, c, p] = await Promise.all([
    hydrateWebhooksFromApi({ force }),
    hydrateAppStoreLinksFromApi({ force }),
    hydrateContactInfoFromApi({ force }),
    hydratePlatformPolicyFromApi({ force }),
  ]);
  return { webhooks: w, appStore: a, contactInfo: c, policy: p };
}