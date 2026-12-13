// ============================================================
// notificationsStore.js — API-only via /api/notifications/
//
// Marekebisho (cache-first + merge + deletedSet guard):
//  - NOTIFICATIONS_TTL_MS = dakika 1.
//  - hydrateNotificationsFromApi: cache-first; 429 → cache.
//  - MERGE (sio replace): server ni chanzo cha ukweli kwa status,
//    lakini cache haifutwi isipokuwa zilizofutwa kwa kweli.
//  - ✅ MUHIMU: `newFromServer` INAHESHIMU `deletedSet` — notification
//    iliyofutwa HAIREJEI hata kama server bado inayo (pagination/filter).
//  - Generation counter: hydration ya zamani haiwezi kuandika
//    juu ya ile mpya.
//  - remove/clear: cache inafutwa TU baada ya server kuthibitisha.
// ============================================================
import { useEffect, useState } from "react";
import { notificationsApi } from "../api/notifications.js";
import { ADMIN_PATH } from "./adminPath.js";
import { URL_TO_STATE } from "./dashboardRoutes.js";

const KEY = "sokomkononi_notifications_v1";
const DELETED_KEY = "sokomkononi_notifications_deleted_v1";
const HYDRATED_AT_KEY = "sokomkononi_notifications_at";
const UNREAD_KEY = "sokomkononi_notifications_unread_v1";
const EV = "sokomkononi:notifications-updated";

const NOTIFICATIONS_TTL_MS = 60 * 1000; // dakika 1
const DELETED_MAX = 2000;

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
// DELETED SET
// ============================================================
function readDeletedSet() {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.localStorage.getItem(DELETED_KEY);
    if (!raw) return new Set();
    const p = JSON.parse(raw);
    return new Set(Array.isArray(p) ? p.map(String) : []);
  } catch { return new Set(); }
}

function writeDeletedSet(set) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      DELETED_KEY,
      JSON.stringify(Array.from(set).slice(-DELETED_MAX))
    );
  } catch { /* noop */ }
}

function markDeleted(id) {
  if (id == null) return;
  const s = readDeletedSet();
  s.add(String(id));
  writeDeletedSet(s);
}

function unmarkDeleted(id) {
  const s = readDeletedSet();
  s.delete(String(id));
  writeDeletedSet(s);
}

export function clearDeletedNotifications() {
  writeDeletedSet(new Set());
}

// ============================================================
// TYPE MAPPING
// ============================================================
function mapNotificationType(rawType) {
  const t = String(rawType || "").toUpperCase();
  if (!t) return "system";

  if (t.includes("MESSAGE")) return "message";

  if (
    t.includes("OFFER") ||
    t.includes("TRANSACTION") ||
    t.includes("RESERVATION") ||
    t.includes("INSPECTION") ||
    t.includes("BUYER_DECISION") ||
    t.includes("DEAL") ||
    t === "PAYMENT_CONFIRMED"
  )
    return "deal";

  if (t.includes("PAYMENT_PROOF")) return "payment";

  if (t === "BOOST_ACTIVATED" || t === "BOOST_PURCHASED") return "boost";
  if (t === "LEADING_PURCHASED") return "leading";
  if (t === "ADVERTISEMENT_PURCHASED") return "advertisement";

  if (t === "LISTING_FEE_PAID" || t === "SUCCESS_FEE_PAID") return "listing_fee";
  if (t === "LISTING_PAYMENT_REQUESTED") return "listing_fee";
  if (
    t.startsWith("LISTING_") ||
    t === "PRICE_DROP" ||
    t === "SEARCH_ALERT"
  )
    return "listing_released";

  if (
    t.includes("VERIFICATION") ||
    t.includes("ACCOUNT_") ||
    t === "ACCOUNT_VERIFIED" ||
    t === "ACCOUNT_DELETED" ||
    t === "ACCOUNT_RESTORED"
  )
    return "verified";

  if (t.includes("WAITING_LIST")) return "reminder";

  if (
    t.includes("DISPUTE") ||
    t.includes("REPORT") ||
    t.includes("TICKET") ||
    t.includes("SUPPORT")
  )
    return "dispute.resolved";

  if (t.includes("FEEDBACK")) return "feedback";

  return "system";
}

const TYPE_TO_TARGET = {
  LISTING_CREATED: "moderation",
  LISTING_APPROVED: "moderation",
  LISTING_REJECTED: "moderation",
  LISTING_DELETED: "trash",
  LISTING_RESTORED: "moderation",
  LISTING_RELEASED: "moderation",
  LISTING_EXPIRED: "moderation",
  LISTING_NEEDS_EDIT: "moderation",
  LISTING_PAYMENT_REQUESTED: "moderation",
  LISTING_FINAL_APPROVED: "moderation",
  LISTING_FEE_PAID: "revenue",
  ACCOUNT_DELETED: "users",
  ACCOUNT_RESTORED: "users",
  NEW_OFFER: "deals",
  OFFER_COUNTERED: "deals",
  OFFER_ACCEPTED: "deals",
  TRANSACTION_CREATED: "deals",
  RESERVATION_CREATED: "deals",
  RESERVATION_PAID: "deals",
  RESERVATION_EXPIRING: "deals",
  RESERVATION_EXPIRED: "deals",
  INSPECTION_STARTED: "deals",
  INSPECTION_COMPLETED: "deals",
  BUYER_DECISION: "deals",
  PAYMENT_PROOF_UPLOADED: "deals",
  PAYMENT_CONFIRMED: "deals",
  TRANSACTION_COMPLETED: "deals",
  TRANSACTION_CANCELLED: "deals",
  WAITING_LIST_JOINED: "deals",
  WAITING_LIST_AVAILABLE: "deals",
  BOOST_ACTIVATED: "promotions",
  BOOST_PURCHASED: "promotions",
  LEADING_PURCHASED: "promotions",
  ADVERTISEMENT_PURCHASED: "promotions",
  MESSAGE_RECEIVED: "support",
  BUNDLE_PURCHASED: "revenue",
  DISPUTE_RESOLVED: "deals",
  VERIFICATION_REQUEST: "verification",
  ACCOUNT_VERIFIED: "verification",
  PRICE_DROP: "listings",
  SEARCH_ALERT: "listings",
};

// ============================================================
// STORAGE
// ============================================================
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
  try {
    window.localStorage.setItem(KEY, JSON.stringify(list));
  } catch (e) {
    console.warn("[store] localStorage write failed (quota?):", e);
    if (Array.isArray(list) && list.length > 100) {
      try {
        window.localStorage.setItem(KEY, JSON.stringify(list.slice(0, 100)));
      } catch {
        return;
      }
    } else {
      return;
    }
  }
  window.dispatchEvent(new Event(EV));
}

function sortNewest(list) {
  return [...list].sort((a, b) => {
    const ta = new Date(a.at).getTime();
    const tb = new Date(b.at).getTime();
    if (tb !== ta) return tb - ta;
    const ia = Number(a.id) || 0;
    const ib = Number(b.id) || 0;
    return ib - ia;
  });
}

/**
 * Dedupe kwa `id` — kama kuna entries mbili zenye id moja,
 * chukua ile ya mwisho (yenye data mpya zaidi).
 */
function dedupeById(list) {
  const map = new Map();
  for (const n of list) {
    if (n && n.id != null) map.set(String(n.id), n);
  }
  return Array.from(map.values());
}

function norm(raw) {
  if (!raw) return null;
  return {
    id: raw.id,
    audience: String(raw.audience || "user").toLowerCase() === "admin" ? "admin" : "user",
    type: mapNotificationType(raw.notification_type),
    rawType: raw.notification_type,
    title: raw.title,
    body: raw.message,
    at: raw.created_at,
    read: !!raw.is_read,
    readAt: raw.read_at,
    link: raw.action_url,
    side: raw.side || null,
    effectiveSide: raw.effective_side || null,
    target: TYPE_TO_TARGET[raw.notification_type] || null,
    meta: {
      related_object_type: raw.related_object_type,
      related_object_id: raw.related_object_id,
    },
    priority: raw.priority,
  };
}

// ============================================================
// MERGE LOGIC
// ============================================================
/**
 * Unganisha cache na server.
 *
 * Kanuni:
 *   - Server ni chanzo cha ukweli KWA STATUS (read/readAt/body n.k.)
 *     kwa kila notification iliyopo kwenye server.
 *   - Cache entries ambazo HAZIPO kwenye server (mfano pagination
 *     imepunguza) ZINABAKI — hazifutwi.
 *   - Zilizofutwa (`deletedSet`) zinaondolewa KUTOKA CACHE NA SERVER.
 *     Hii ni muhimu: notification iliyofutwa hairejei hata kama
 *     server bado inayo (pagination, cache stale, n.k.).
 *   - Dedupe kwa id.
 */
function mergeCacheWithServer(cache, serverNorm, deletedSet) {
  const serverById = new Map(
    serverNorm.map((n) => [String(n.id), n])
  );

  // Cache entries: kama ipo kwenye server, tumia server (authoritative);
  // vinginevyo baki na cache. Heshimu deletedSet.
  const mergedFromCache = cache
    .filter((n) => n && n.id != null)
    .filter((n) => !deletedSet.has(String(n.id)))
    .map((n) => serverById.get(String(n.id)) || n);

  // ✅ MUHIMU: server entries ambazo hazipo kwenye cache — ongeza,
  // LAKINI heshimu deletedSet. Notification iliyofutwa HAIRUDI.
  const cacheIds = new Set(
    cache
      .filter((n) => n && n.id != null)
      .map((n) => String(n.id))
  );
  const newFromServer = serverNorm.filter(
    (n) =>
      !cacheIds.has(String(n.id)) &&
      !deletedSet.has(String(n.id))
  );

  return dedupeById([...mergedFromCache, ...newFromServer]);
}

// ============================================================
// HYDRATE — cache-first + merge + generation guard
// ============================================================
let _notificationsHydratePromise = null;
let _hydrateGeneration = 0;

export async function hydrateNotificationsFromApi({ force = false } = {}) {
  // Cache-first: kama tumeshahydrate dakika 1 zilizopita, usipige API.
  if (!force) {
    const lastAt = readTimestamp(HYDRATED_AT_KEY);
    const existing = read();
    if (existing.length > 0 && Date.now() - lastAt < NOTIFICATIONS_TTL_MS) {
      return { ok: true, count: existing.length, cached: true };
    }
  }

  if (_notificationsHydratePromise) return _notificationsHydratePromise;

  const myGen = ++_hydrateGeneration;

  _notificationsHydratePromise = (async () => {
    try {
      // Omba page_size kubwa ili kupunguza uwezekano wa pagination
      // kupunguza matokeo ya server.
      const data = await notificationsApi.list({ page_size: 500 });
      const rawList = Array.isArray(data) ? data : data?.results || [];

      // Kinga: hydration nyingine imeanza wakati tunasubiri API.
      if (myGen !== _hydrateGeneration) {
        return { ok: false, stale: true };
      }

      const deleted = readDeletedSet();
      const serverNorm = rawList
        .map(norm)
        .filter(Boolean)
        .filter((n) => !deleted.has(String(n.id)));

      // ✅ MERGE badala ya replace.
      const cache = read();
      const merged = mergeCacheWithServer(cache, serverNorm, deleted);

      write(sortNewest(merged));
      writeTimestamp(HYDRATED_AT_KEY);
      refreshUnreadCounts();
      return { ok: true, count: merged.length };
    } catch (err) {
      if (err?.status === 429 && read().length > 0) {
        return { ok: true, count: read().length, cached: true };
      }
      return { ok: false, error: err };
    } finally {
      if (myGen === _hydrateGeneration) {
        _notificationsHydratePromise = null;
      }
    }
  })();

  return _notificationsHydratePromise;
}

// ============================================================
// SERVER UNREAD COUNT (admin bell)
// ============================================================
let _adminSubs = 0;
let _unreadGeneration = 0;

function readServerUnread() {
  if (typeof window === "undefined") return {};
  try {
    const p = JSON.parse(window.localStorage.getItem(UNREAD_KEY) || "{}");
    return p && typeof p === "object" ? p : {};
  } catch {
    return {};
  }
}

export async function refreshUnreadCounts() {
  if (typeof window === "undefined" || _adminSubs <= 0) return;
  const myGen = ++_unreadGeneration;
  try {
    const res = await notificationsApi.unreadCount({ audience: "admin" });
    if (myGen !== _unreadGeneration) return;
    const n = Number(res?.unread_count);
    if (!Number.isFinite(n)) return;
    const cur = readServerUnread();
    if (cur.admin === n) return;
    window.localStorage.setItem(UNREAD_KEY, JSON.stringify({ ...cur, admin: n }));
    window.dispatchEvent(new Event(EV));
  } catch {
    /* noop */
  }
}

// ============================================================
// READS
// ============================================================
export function getNotifications(audience) {
  const all = sortNewest(read());
  if (audience === "admin") {
    return all.filter((n) => n.audience === "admin");
  }
  if (audience === "user") {
    return all.filter((n) => n.audience === "user" || !n.audience);
  }
  return all;
}

export function getUnreadCount(audience) {
  return getNotifications(audience).filter((n) => !n.read).length;
}

// ============================================================
// MUTATIONS
// ============================================================
export async function markNotificationReadAsync(id) {
  // Optimistic: sasisha UI mara moja, rudisha kama server imeshindwa.
  const before = read();
  const beforeMatch = before.find((n) => String(n.id) === String(id));
  const wasRead = beforeMatch?.read;
  const wasReadAt = beforeMatch?.readAt;

  write(
    before.map((n) =>
      String(n.id) === String(id)
        ? { ...n, read: true, readAt: new Date().toISOString() }
        : n
    )
  );

  try {
    await notificationsApi.markRead(id);
    refreshUnreadCounts();
    return { ok: true };
  } catch (err) {
    // Rudisha hali ya awali.
    if (beforeMatch) {
      write(
        read().map((n) =>
          String(n.id) === String(id)
            ? { ...n, read: wasRead, readAt: wasReadAt }
            : n
        )
      );
    }
    return { ok: false, error: err };
  }
}

export async function markAllNotificationsReadAsync(audience) {
  const target =
    audience === "admin" ? "admin" : audience === "user" ? "user" : null;

  // Optimistic
  const before = read();
  const now = new Date().toISOString();
  write(
    before.map((n) => {
      const match =
        target === "admin"
          ? n.audience === "admin"
          : target === "user"
            ? n.audience !== "admin"
            : true;
      return match ? { ...n, read: true, readAt: now } : n;
    })
  );

  try {
    await notificationsApi.markAllRead(target ? { audience: target } : undefined);
    refreshUnreadCounts();
    return { ok: true };
  } catch (err) {
    // Rudisha hali ya awali.
    write(before);
    return { ok: false, error: err };
  }
}

/**
 * Futa notification moja.
 *
 * Cache inafutwa TU baada ya server kuthibitisha — hii inazuia
 * "inarudi" baada ya hydration ijayo kama server ilishindwa.
 */
export async function removeNotificationAsync(id) {
  try {
    await notificationsApi.hardRemove(id);
    // Server imethibitisha — sasa futa cache na markDeleted.
    markDeleted(id);
    write(read().filter((n) => String(n.id) !== String(id)));
    refreshUnreadCounts();
    return { ok: true };
  } catch (err) {
    // Server imeshindwa — USIFUTE cache. Notification inabaki.
    return { ok: false, error: err };
  }
}

/**
 * Futa notifications zote za audience fulani.
 *
 * Cache inafutwa TU baada ya server kuthibitisha.
 * Baada ya kufanikiwa, `deletedSet` inasafishwa kwa zile zilizofutwa
 * (hazitakuja tena kutoka server kwa kuwa server imezifuta).
 */
export async function clearNotificationsAsync(audience) {
  const target = audience || "user";

  try {
    await notificationsApi.hardRemoveAll({ audience: target });
    // Server imethibitisha — sasa futa cache.
    const toDelete = read().filter((n) =>
      target === "user" ? n.audience !== "admin" : n.audience === target
    );
    toDelete.forEach((n) => markDeleted(n.id));

    const remaining = read().filter((n) => {
      if (target === "user") return n.audience === "admin";
      if (target === "admin") return n.audience !== "admin";
      return n.audience !== target;
    });
    write(remaining);
    refreshUnreadCounts();
    return { ok: true };
  } catch (err) {
    // Server imeshindwa — USIFUTE cache.
    return { ok: false, error: err };
  }
}

export async function notifyAdminAboutDeletion(listing) {
  try {
    const deleter =
      listing?.deleted_by?.name ||
      listing?.deleted_by?.username ||
      listing?.deleted_by?.email ||
      null;

    const baseMessage =
      listing?.title ||
      listing?.name ||
      `Listing #${listing?.id ?? "unknown"} has been deleted.`;

    const payload = {
      notification_type: "LISTING_DELETED",
      audience: "admin",
      title: "Listing deleted by seller",
      message: deleter
        ? `${baseMessage} — deleted by ${deleter}`
        : baseMessage,
      related_object_type: "listing",
      related_object_id: listing?.id ?? null,
      action_url: listing?.id
        ? `${ADMIN_PATH}/trash?listing=${listing.id}`
        : `${ADMIN_PATH}/trash`,
      priority: "normal",
    };

    const res = await notificationsApi.notifyAdmin(payload);
    await hydrateNotificationsFromApi({ force: true });
    return { ok: true, data: res };
  } catch (err) {
    console.error("[notifyAdminAboutDeletion] failed:", err);
    return { ok: false, error: err };
  }
}

// ============================================================
// POLLING (shared timer)
// ============================================================
const POLL_MS = 60000;
let _pollSubs = 0;
let _pollTimer = null;
const _onVisible = () => {
  if (document.visibilityState === "visible") {
    hydrateNotificationsFromApi({ force: true });
  }
};
function startPolling() {
  if (typeof window === "undefined") return;
  _pollSubs += 1;
  if (_pollSubs > 1) return;
  _pollTimer = setInterval(
    () => hydrateNotificationsFromApi({ force: true }),
    POLL_MS
  );
  document.addEventListener("visibilitychange", _onVisible);
}
function stopPolling() {
  _pollSubs = Math.max(0, _pollSubs - 1);
  if (_pollSubs > 0) return;
  clearInterval(_pollTimer);
  _pollTimer = null;
  document.removeEventListener("visibilitychange", _onVisible);
}

// ============================================================
// HOOKS
// ============================================================
export function useNotifications(audience, enabled = true) {
  const [all, setAll] = useState(() => read());
  const [serverUnread, setServerUnread] = useState(() => readServerUnread());

  useEffect(() => {
    if (!enabled) return undefined;
    if (audience === "admin") _adminSubs += 1;

    // Sasisha state mara moja mwanzoni (kama cache ilibadilika nje).
    setAll(read());
    setServerUnread(readServerUnread());

    hydrateNotificationsFromApi();
    refreshUnreadCounts();
    startPolling();

    // ✅ Kinga: usisasishe state kama hakuna mabadiliko halisi.
    let lastJson = JSON.stringify(read());
    const sync = () => {
      const current = read();
      const json = JSON.stringify(current);
      if (json === lastJson) return;
      lastJson = json;
      setAll(current);
      setServerUnread(readServerUnread());
    };
    window.addEventListener("storage", sync);
    window.addEventListener(EV, sync);

    return () => {
      if (audience === "admin") _adminSubs = Math.max(0, _adminSubs - 1);
      stopPolling();
      window.removeEventListener("storage", sync);
      window.removeEventListener(EV, sync);
    };
  }, [enabled, audience]);

  let notifications;
  if (audience === "admin") {
    notifications = sortNewest(
      dedupeById(all.filter((n) => n.audience === "admin"))
    );
  } else if (audience === "user") {
    notifications = sortNewest(
      dedupeById(all.filter((n) => n.audience === "user" || !n.audience))
    );
  } else {
    notifications = sortNewest(dedupeById(all));
  }

  let unreadCount = notifications.filter((n) => !n.read).length;
  if (audience === "admin" && typeof serverUnread.admin === "number") {
    unreadCount = serverUnread.admin;
  }

  return {
    notifications,
    unreadCount,
    markRead: markNotificationReadAsync,
    markAllRead: () => markAllNotificationsReadAsync(audience),
    remove: removeNotificationAsync,
    clearAll: () => clearNotificationsAsync(audience),
  };
}

export function getLocalizedField(field, lang = "sw") {
  if (!field) return "";
  if (typeof field === "string") return field;
  return field?.[lang] || field?.sw || field?.en || "";
}

// ============================================================
// RESOLVE NOTIFICATION SIDE
// ============================================================
const SELLER_ONLY_TYPES = new Set([
  "NEW_OFFER",
  "RESERVATION_CREATED",
  "PAYMENT_PROOF_UPLOADED",
  "BUYER_DECISION",
]);
const BUYER_ONLY_TYPES = new Set(["WAITING_LIST_JOINED"]);

export function resolveNotificationSide(notif) {
  if (!notif) return "both";

  // Backend inarudisha `effective_side` — ndiyo chanzo kimoja cha ukweli.
  const eff = notif.effectiveSide;
  if (eff === "buyer" || eff === "seller" || eff === "both") return eff;

  // Fallback kwa data ya zamani (cache isiyo na effective_side)
  if (notif.side === "buyer" || notif.side === "seller") return notif.side;

  const rawType = String(notif.rawType || notif.type || "").toUpperCase();
  const type = rawType.replace(/\./g, "_");
  const meta = notif.meta || {};
  const relatedType = String(meta.related_object_type || "").toLowerCase();

  if (SELLER_ONLY_TYPES.has(type)) return "seller";
  if (BUYER_ONLY_TYPES.has(type)) return "buyer";

  if (
    type.startsWith("LISTING_") ||
    type === "SUCCESS_FEE_PAID" ||
    type === "LISTING_FEE_PAID" ||
    type === "LISTING_PAYMENT_REQUESTED" ||
    type === "BOOST_PURCHASED" ||
    type === "BOOST_ACTIVATED" ||
    type === "LEADING_PURCHASED" ||
    type === "ADVERTISEMENT_PURCHASED"
  ) {
    return "seller";
  }

  if (
    type === "PRICE_DROP" ||
    type === "SEARCH_ALERT" ||
    type === "WAITING_LIST_AVAILABLE"
  ) {
    return "buyer";
  }

  if (
    type.includes("DEAL") ||
    type.includes("OFFER") ||
    type.includes("RESERVATION") ||
    type.includes("INSPECTION") ||
    type.includes("TRANSACTION") ||
    type.includes("PAYMENT") ||
    type.includes("MESSAGE") ||
    type.includes("DISPUTE") ||
    type.includes("REPORT") ||
    type.includes("TICKET") ||
    type.includes("SUPPORT") ||
    type === "BUYER_DECISION" ||
    type === "WAITING_LIST_JOINED"
  ) {
    return "both";
  }

  if (
    type.includes("VERIFICATION") ||
    type.includes("ACCOUNT_") ||
    type === "FEEDBACK_RECEIVED" ||
    type === "FEEDBACK_REPLIED" ||
    type === "FEEDBACK_RESOLVED"
  ) {
    return "both";
  }

  if (relatedType === "listing") return "seller";
  if (relatedType === "dealroom" || relatedType === "deal_room") return "both";
  if (relatedType === "conversation" || relatedType === "message") return "both";

  return "both";
}

// ============================================================
// RESOLVE NOTIFICATION ROUTE
// ============================================================
function isFrontendPath(url) {
  if (typeof url !== "string" || !url) return false;
  if (!url.startsWith("/") || url.startsWith("//")) return false;
  if (url.startsWith("/api/")) return false;
  if (url.startsWith("/dashboard/admin") || url.startsWith(ADMIN_PATH)) return false;
  return true;
}

function adaptLinkToSide(url, side) {
  if (
    side === "buyer" &&
    url.startsWith("/dashboard/") &&
    !url.startsWith("/dashboard/buyer")
  ) {
    return url.replace("/dashboard/", "/dashboard/buyer/");
  }
  return url;
}

function knownRoute(path) {
  const base = String(path).split("?")[0].split("#")[0].replace(/\/+$/, "") || "/";
  return (
    !!URL_TO_STATE[base] ||
    /^\/dashboard\/listings\/edit\/[^/]+$/.test(base) ||
    /^\/mali\/[^/]+$/.test(base)
  );
}

export function resolveNotificationRoute(notif, side = "seller") {
  const route = resolveRouteRaw(notif, side);
  if (side === "admin" || notif?.audience === "admin") return route;
  if (knownRoute(route)) return route;
  return side === "buyer" ? "/dashboard/buyer/notifications" : "/dashboard/notifications";
}

function resolveRouteRaw(notif, side) {
  if (!notif) return "/dashboard/notifications";

  if (side === "admin" || notif.audience === "admin") {
    if (notif.link) return notif.link;
    return `${ADMIN_PATH}/notifications`;
  }

  const prefix = side === "buyer" ? "/dashboard/buyer" : "/dashboard";

  const rawType = String(notif.rawType || notif.type || "").toUpperCase();
  const type = rawType.replace(/\./g, "_");
  const meta = notif.meta || {};
  const relatedId = meta.related_object_id;
  const relatedType = String(meta.related_object_type || "").toLowerCase();

  const idIsNotDeal =
    /transaction|reservation|inspection/.test(relatedType);
  const withQuery = (base, key) =>
    relatedId != null && relatedId !== "" && !(key === "deal" && idIsNotDeal)
      ? `${base}?${key}=${encodeURIComponent(relatedId)}`
      : base;

  if (isFrontendPath(notif.link)) {
    const adapted = adaptLinkToSide(notif.link, side);
    if (knownRoute(adapted)) return adapted;
  }

  if (relatedType === "ticket") return withQuery(`${prefix}/safety`, "ticket");
  if (relatedType === "feedback") return withQuery(`${prefix}/feedback`, "id");

  switch (type) {
    case "PRICE_DROP":
    case "SEARCH_ALERT":
      return relatedId != null
        ? `/mali/${relatedId}`
        : `${prefix}/notifications`;

    case "LISTING_CREATED":
    case "LISTING_APPROVED":
    case "LISTING_REJECTED":
    case "LISTING_RELEASED":
    case "LISTING_EXPIRED":
    case "LISTING_DELETED":
    case "LISTING_RESTORED":
    case "LISTING_SUBMITTED":
    case "LISTING_NEEDS_EDIT":
    case "LISTING_FINAL_APPROVED":
      if (side === "buyer") return `${prefix}/notifications`;
      return `${prefix}/listings`;

    case "LISTING_PAYMENT_REQUESTED":
      return withQuery(`${prefix}/pay-listing`, "id");

    case "LISTING_FEE_PAID":
    case "SUCCESS_FEE_PAID":
      return `${prefix}/listings`;

    case "MESSAGE_RECEIVED":
    case "MESSAGE":
    case "NEW_MESSAGE":
      return relatedType.includes("deal")
        ? withQuery(`${prefix}/deals`, "deal")
        : `${prefix}/deals`;

    case "DEAL_ROOM_CREATED":
    case "DEAL_ROOM":
    case "NEW_DEAL_ROOM":
    case "DEAL_CREATED":
    case "NEW_OFFER":
    case "OFFER_COUNTERED":
    case "OFFER_ACCEPTED":
    case "RESERVATION_CREATED":
    case "RESERVATION_PAID":
    case "RESERVATION_EXPIRING":
    case "RESERVATION_EXPIRED":
    case "INSPECTION_STARTED":
    case "INSPECTION_COMPLETED":
    case "INSPECTION_REMINDER":
    case "INSPECTION_EXPIRING":
    case "BUYER_DECISION":
    case "PAYMENT_PROOF_UPLOADED":
    case "PAYMENT_PROOF_SUBMITTED":
    case "PAYMENT_PROOF_READY":
    case "PAYMENT_CONFIRMED":
    case "TRANSACTION_CREATED":
    case "TRANSACTION_COMPLETED":
    case "TRANSACTION_CANCELLED":
    case "DISPUTE_RESOLVED":
    case "FINAL_PAYMENT_UPLOADED":
    case "FINAL_PAYMENT_READY":
    case "SELLER_CONFIRMED":
      return withQuery(`${prefix}/deals`, "deal");

    case "BUNDLE_PURCHASED":
      return `${prefix}/transactions`;

    case "BOOST_PURCHASED":
    case "BOOST_ACTIVATED":
      return side === "buyer" ? `${prefix}/notifications` : `${prefix}/boost`;

    case "LEADING_PURCHASED":
      return side === "buyer" ? `${prefix}/notifications` : `${prefix}/leading`;

    case "ADVERTISEMENT_PURCHASED":
      return side === "buyer" ? `${prefix}/notifications` : `${prefix}/advertise`;

    case "WAITING_LIST_JOINED":
    case "WAITING_LIST_AVAILABLE":
      return side === "buyer"
        ? "/dashboard/buyer/waiting"
        : `${prefix}/notifications`;

    case "VERIFICATION_REQUEST":
    case "ACCOUNT_VERIFIED":
    case "ACCOUNT_REJECTED":
    case "ACCOUNT_RESTORED":
      return `${prefix}/verification`;

    case "ACCOUNT_DELETED":
      return `${prefix}/notifications`;

    case "DEAL_REPORT":
    case "REPORT_CREATED":
    case "REPORT_RESOLVED":
    case "REPORT_REPLIED":
    case "TICKET_CREATED":
    case "TICKET_RESOLVED":
    case "TICKET_REPLIED":
    case "TICKET_CLOSED":
    case "TICKET_UPDATED":
    case "SUPPORT_REPLIED":
      return `${prefix}/safety`;

    case "FEEDBACK_RECEIVED":
    case "FEEDBACK_REPLIED":
    case "FEEDBACK_RESOLVED":
      return `${prefix}/feedback`;

    case "GENERAL":
      return `${prefix}/notifications`;

    default:
      if (
        type.includes("REPORT") ||
        type.includes("TICKET") ||
        type.includes("SUPPORT") ||
        type.includes("SAFETY")
      ) {
        return `${prefix}/safety`;
      }
      if (type.includes("FEEDBACK")) {
        return `${prefix}/feedback`;
      }
      if (
        type.includes("INSPECTION") ||
        type.includes("PAYMENT") ||
        type.includes("DEAL") ||
        type.includes("RESERVATION") ||
        type.includes("TRANSACTION")
      ) {
        return withQuery(`${prefix}/deals`, "deal");
      }
      if (type.includes("VERIFICATION") || type.includes("ACCOUNT")) {
        return `${prefix}/verification`;
      }
      if (type.includes("WAITING")) {
        return side === "buyer"
          ? "/dashboard/buyer/waiting"
          : `${prefix}/notifications`;
      }
      if (type.includes("LISTING")) {
        return side === "buyer"
          ? `${prefix}/notifications`
          : `${prefix}/listings`;
      }
      return `${prefix}/notifications`;
  }
}

// ============================================================
// CTA KEY
// ============================================================
export function notificationCtaKey(notif) {
  const rawType = String(notif?.rawType || notif?.type || "").toUpperCase();
  const type = rawType.replace(/\./g, "_");
  const meta = notif?.meta || {};
  const relatedId = meta.related_object_id;

  switch (type) {
    case "PRICE_DROP":
    case "SEARCH_ALERT":
      return "view";

    case "MESSAGE_RECEIVED":
    case "MESSAGE":
    case "NEW_MESSAGE":
      return "reply";

    case "DEAL_ROOM_CREATED":
    case "DEAL_ROOM":
    case "NEW_DEAL_ROOM":
    case "DEAL_CREATED":
      return "open";

    case "LISTING_APPROVED":
    case "LISTING_RELEASED":
      return "view_listing";

    case "DEAL_REPORT":
    case "REPORT_CREATED":
    case "REPORT_RESOLVED":
    case "TICKET_CREATED":
    case "TICKET_RESOLVED":
    case "TICKET_REPLIED":
    case "SUPPORT_REPLIED":
      return "view";

    case "FEEDBACK_RECEIVED":
    case "FEEDBACK_REPLIED":
      return "view";

    case "INSPECTION_REMINDER":
    case "FINAL_PAYMENT_UPLOADED":
    case "SELLER_CONFIRMED":
      return "open";

    default:
      return "view";
  }
}