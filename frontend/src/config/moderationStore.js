// ============================================================
// moderationStore.js — API-backed moderation queue + decisions
//
// Marekebisho (cache-first):
//  - MODERATION_TTL_MS = dakika 1 (queue).
//  - hydrateModerationQueueFromApi: cache-first; dedupe ya in-flight;
//    429 → cache.
//  - Kwa decisions (localStorage) hakuna cache-first — ni data ya ndani.
// ============================================================
import { useEffect, useState } from "react";
import { moderationApi } from "../api/moderation.js";
import { listingsApi } from "../api/listings.js";
import { api } from "../api/client.js";
import {
  normalizeListingFromApi,
  decideListing,
  removeListing,
} from "./listingsStore.js";

const KEY = "sokomkononi_moderation_queue_v1";
const DEC_KEY = "sokomkononi_moderation_decisions_v1";
const HYDRATED_AT_KEY = "sokomkononi_moderation_at";
const EV = "sokomkononi:moderation-updated";
const DEC_EV = "sokomkononi:moderation-decisions-updated";

const MODERATION_TTL_MS = 60 * 1000; // dakika 1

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

const sameId = (a, b) => String(a) === String(b);

function read(key, fb = []) {
  if (typeof window === "undefined") return fb;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fb;
    const p = JSON.parse(raw);
    return Array.isArray(p) ? p : fb;
  } catch {
    return fb;
  }
}

function write(key, event, list) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(list));
  } catch (err) {
    console.warn("[moderationStore] storage write failed:", err);
  }
  window.dispatchEvent(new Event(event));
}

export function getModerationQueue() {
  return read(KEY);
}
export function getModerationDecisions() {
  return read(DEC_KEY);
}
export function getDecisionForListing(id) {
  return getModerationDecisions().find((d) => sameId(d.listingId, id)) || null;
}

function findInQueue(id) {
  return getModerationQueue().find((l) => sameId(l.id, id)) || null;
}
function removeFromQueue(id) {
  write(KEY, EV, getModerationQueue().filter((l) => !sameId(l.id, id)));
}

// ============================================================
// HYDRATE — cache-first + dedupe
// ============================================================
let hydrateInflight = null;

async function runHydrate({ force = false } = {}) {
  // Cache-first: kama tumeshahydrate dakika 1 zilizopita, usipige API.
  if (!force) {
    const lastAt = readTimestamp(HYDRATED_AT_KEY);
    const existing = getModerationQueue();
    if (existing.length > 0 && Date.now() - lastAt < MODERATION_TTL_MS) {
      return { ok: true, count: existing.length, cached: true };
    }
  }

  try {
    const data = await moderationApi.pendingListings();
    const list = Array.isArray(data) ? data : data?.results || [];
    const normalized = list
      .map((r) => normalizeListingFromApi(r, "pending_approval"))
      .filter(Boolean);
    write(KEY, EV, normalized);
    writeTimestamp(HYDRATED_AT_KEY);
    return { ok: true, count: normalized.length };
  } catch (err) {
    // 429: usifute cache; rudisha cache iliyopo.
    if (err?.status === 429 && getModerationQueue().length > 0) {
      return { ok: true, count: getModerationQueue().length, cached: true };
    }
    return { ok: false, error: err };
  }
}

export function hydrateModerationQueueFromApi({ force = false } = {}) {
  if (hydrateInflight) return hydrateInflight;
  hydrateInflight = runHydrate({ force }).finally(() => {
    hydrateInflight = null;
  });
  return hydrateInflight;
}

// ============================================================
// STATUS COUNTS (tabs za Moderation)
// ============================================================
export async function fetchModerationStatusCountsAsync() {
  try {
    const data = await api.get("/admin/listings/status-counts/");
    return { ok: true, counts: data || {} };
  } catch (err) {
    return { ok: false, error: err };
  }
}

// ============================================================
// DECISIONS (local — history ya maamuzi)
// ============================================================
function recordDecision(entry) {
  const next = [
    { ...entry, id: `dec_${Date.now()}`, at: new Date().toISOString() },
    ...getModerationDecisions(),
  ].slice(0, 500);
  write(DEC_KEY, DEC_EV, next);
}

// ============================================================
// APPROVE
// ============================================================
export async function approveListingFromQueueAsync(
  listingId,
  { adminName = "Admin" } = {}
) {
  const target = findInQueue(listingId) || { id: listingId };
  try {
    await moderationApi.approve(listingId);
  } catch (err) {
    hydrateModerationQueueFromApi({ force: true });
    return { ok: false, error: err };
  }
  removeFromQueue(listingId);
  decideListing(target.id, "live");
  recordDecision({
    listingId: target.id,
    listingTitle: target.title,
    action: "approved",
    adminName,
  });
  return {
    ok: true,
    listing: {
      ...target,
      status: "live",
      approvedAt: new Date().toISOString(),
      rejectionReason: "",
    },
  };
}

// ============================================================
// REJECT
// ============================================================
export async function rejectListingFromQueueAsync(
  listingId,
  reason,
  { adminName = "Admin" } = {}
) {
  const cleanReason = (reason || "").trim();
  if (!cleanReason) return { ok: false, error: new Error("Reason required") };
  const target = findInQueue(listingId) || { id: listingId };
  try {
    await moderationApi.reject(listingId, cleanReason);
  } catch (err) {
    hydrateModerationQueueFromApi({ force: true });
    return { ok: false, error: err };
  }
  removeFromQueue(listingId);
  decideListing(target.id, "rejected", cleanReason);
  recordDecision({
    listingId: target.id,
    listingTitle: target.title,
    action: "rejected",
    reason: cleanReason,
    adminName,
  });
  return {
    ok: true,
    listing: {
      ...target,
      status: "rejected",
      rejectedAt: new Date().toISOString(),
      rejectionReason: cleanReason,
    },
  };
}

// ============================================================
// REQUEST EDIT
// ============================================================
export async function requestEditListingAsync(
  listingId,
  reason,
  { adminName = "Admin" } = {}
) {
  const cleanReason = (reason || "").trim();
  if (cleanReason.length < 5) {
    return {
      ok: false,
      error: new Error("Sababu inahitajika (herufi 5+)."),
    };
  }
  const target = findInQueue(listingId);
  try {
    await moderationApi.requestEdit(listingId, cleanReason);
  } catch (err) {
    return { ok: false, error: err };
  }
  removeFromQueue(listingId);
  decideListing(listingId, "needs_edit", cleanReason);
  recordDecision({
    listingId,
    listingTitle: target?.title,
    action: "requested_edit",
    reason: cleanReason,
    adminName,
  });
  return {
    ok: true,
    listing: {
      ...(target || {}),
      id: listingId,
      status: "needs_edit",
      rejectionReason: cleanReason,
    },
  };
}

// ============================================================
// REQUEST PAYMENT
// ============================================================
const KNOWN_LISTING_STATUSES = [
  "live",
  "approved_pending_payment",
  "paid_pending_approval",
  "pending_approval",
  "pending_payment",
];

export async function requestPaymentListingAsync(
  listingId,
  reason = "",
  { adminName = "Admin", isFree = false } = {}
) {
  const target = findInQueue(listingId);
  let resp;
  try {
    resp = await moderationApi.requestPayment(listingId, (reason || "").trim());
  } catch (err) {
    return { ok: false, error: err };
  }

  const apiStatus = String(
    resp?.status ?? resp?.listing?.status ?? resp?.data?.status ?? ""
  )
    .trim()
    .toLowerCase();
  const finalStatus = KNOWN_LISTING_STATUSES.includes(apiStatus)
    ? apiStatus
    : isFree
    ? "live"
    : "approved_pending_payment";

  removeFromQueue(listingId);
  decideListing(listingId, finalStatus);
  recordDecision({
    listingId,
    listingTitle: target?.title,
    action: finalStatus === "live" ? "approved" : "requested_payment",
    reason: (reason || "").trim(),
    adminName,
  });
  return {
    ok: true,
    listing: {
      ...(target || {}),
      id: listingId,
      status: finalStatus,
      ...(finalStatus === "live" ? { approvedAt: new Date().toISOString() } : {}),
    },
  };
}

// ============================================================
// FINALIZE APPROVAL
// ============================================================
export async function finalizeApprovalListingAsync(
  listingId,
  { adminName = "Admin" } = {}
) {
  const target = findInQueue(listingId);
  try {
    await moderationApi.finalizeApproval(listingId);
  } catch (err) {
    return { ok: false, error: err };
  }
  removeFromQueue(listingId);
  decideListing(listingId, "live");
  recordDecision({
    listingId,
    listingTitle: target?.title,
    action: "finalized",
    adminName,
  });
  return {
    ok: true,
    listing: {
      ...(target || {}),
      id: listingId,
      status: "live",
      approvedAt: new Date().toISOString(),
    },
  };
}

// ============================================================
// RELEASE RESERVATION
// ============================================================
export async function releaseReservationAsync(
  listingId,
  reason = "",
  { adminName = "Admin" } = {}
) {
  const cleanReason = (reason || "").trim();
  try {
    await moderationApi.releaseReservation(listingId, cleanReason);
  } catch (err) {
    return { ok: false, error: err };
  }

  decideListing(listingId, "live");
  recordDecision({
    listingId,
    action: "reservation_released",
    reason: cleanReason,
    adminName,
  });
  return { ok: true, listing: { id: listingId, status: "live" } };
}

// ============================================================
// DISAPPROVE
// ============================================================
export async function disapproveListingAsync(
  listingId,
  reason = "",
  { adminName = "Admin" } = {}
) {
  const cleanReason = (reason || "").trim() || "Disapproved by admin";

  try {
    await moderationApi.disapprove(listingId, cleanReason);
  } catch (err) {
    if (err?.status === 404 || err?.status === 405) {
      console.warn(
        "[moderationStore] /disapprove/ haipo — tumia PATCH /listings/{id}/"
      );
      try {
        await listingsApi.update(listingId, {
          status: "REJECTED",
          rejection_reason: cleanReason,
        });
      } catch (patchErr) {
        return { ok: false, error: patchErr };
      }
    } else {
      return { ok: false, error: err };
    }
  }

  decideListing(listingId, "rejected", cleanReason);
  setHistoryEntry(listingId, {
    status: "rejected",
    rejectionReason: cleanReason,
    rejectedAt: new Date().toISOString(),
  });

  recordDecision({
    listingId,
    action: "disapproved",
    reason: cleanReason,
    adminName,
  });

  return {
    ok: true,
    listing: {
      id: listingId,
      status: "rejected",
      rejectedAt: new Date().toISOString(),
      rejectionReason: cleanReason,
    },
  };
}

function setHistoryEntry(listingId, patch) {
  if (typeof window === "undefined") return;
  const HIST_KEY = "sokomkononi_moderation_history_v1";
  try {
    const raw = window.localStorage.getItem(HIST_KEY);
    const all = raw ? JSON.parse(raw) : {};
    all[String(listingId)] = {
      ...(all[String(listingId)] || {}),
      ...patch,
    };
    window.localStorage.setItem(HIST_KEY, JSON.stringify(all));
    window.dispatchEvent(new Event(EV));
  } catch (err) {
    console.warn("[moderationStore] setHistoryEntry failed:", err);
  }
}

// ============================================================
// DELETE
// ============================================================
export async function deleteListingFromModerationAsync(
  listingId,
  reason = "",
  { adminName = "Admin" } = {}
) {
  const cleanReason = (reason || "").trim();

  try {
    await moderationApi.delete(listingId, cleanReason);
  } catch (err) {
    if (err?.status === 404 || err?.status === 405) {
      console.warn(
        "[moderationStore] /delete/ haipo — tumia listingsApi.remove"
      );
      try {
        await listingsApi.remove(listingId, {
          hard: true,
          reason: cleanReason,
        });
      } catch (fallbackErr) {
        return { ok: false, error: fallbackErr };
      }
    } else {
      return { ok: false, error: err };
    }
  }

  removeFromQueue(listingId);
  try {
    removeListing(listingId);
  } catch {
    /* ignore */
  }

  recordDecision({
    listingId,
    action: "deleted",
    reason: cleanReason,
    adminName,
  });

  return { ok: true };
}

// ============================================================
// BULK
// ============================================================
function settle(results, ids) {
  const succeeded = [];
  const failed = [];
  results.forEach((r, i) => {
    if (r.status === "fulfilled" && r.value.ok) succeeded.push(ids[i]);
    else failed.push({ listingId: ids[i], error: r.value?.error || r.reason });
  });
  return { ok: failed.length === 0, succeeded, failed };
}

async function runPool(ids, worker, size = 5) {
  const results = new Array(ids.length);
  let next = 0;
  async function lane() {
    while (next < ids.length) {
      const i = next++;
      try {
        results[i] = { status: "fulfilled", value: await worker(ids[i]) };
      } catch (reason) {
        results[i] = { status: "rejected", reason };
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(size, ids.length) }, lane));
  return results;
}

export async function bulkRequestPaymentAsync(ids, reason = "", opts = {}) {
  const { freeIds = [], ...rest } = opts;
  const free = new Set(freeIds.map(String));
  const results = await runPool(ids, (id) =>
    free.has(String(id))
      ? approveListingFromQueueAsync(id, rest)
      : requestPaymentListingAsync(id, reason, rest)
  );
  const out = settle(results, ids);
  out.listings = results
    .map((r) => (r.status === "fulfilled" && r.value.ok ? r.value.listing : null))
    .filter(Boolean);
  return out;
}

export async function bulkRequestEditAsync(ids, reason, opts = {}) {
  if ((reason || "").trim().length < 5) {
    return {
      ok: false,
      error: new Error("Reason required (5+ chars)"),
      succeeded: [],
      failed: [],
      listings: [],
    };
  }
  const results = await runPool(ids, (id) =>
    requestEditListingAsync(id, reason, opts)
  );
  const out = settle(results, ids);
  out.listings = results
    .map((r) => (r.status === "fulfilled" && r.value.ok ? r.value.listing : null))
    .filter(Boolean);
  return out;
}

export async function bulkFinalizeAsync(ids, opts = {}) {
  const results = await runPool(ids, (id) =>
    finalizeApprovalListingAsync(id, opts)
  );
  const out = settle(results, ids);
  out.listings = results
    .map((r) => (r.status === "fulfilled" && r.value.ok ? r.value.listing : null))
    .filter(Boolean);
  return out;
}

export async function bulkApproveAsync(ids, opts) {
  const results = await Promise.allSettled(
    ids.map((id) => approveListingFromQueueAsync(id, opts))
  );
  return settle(results, ids);
}

export async function bulkRejectAsync(ids, reason, opts) {
  if (!(reason || "").trim()) {
    return {
      ok: false,
      error: new Error("Reason required"),
      succeeded: [],
      failed: [],
      listings: [],
    };
  }
  const results = await runPool(ids, (id) =>
    rejectListingFromQueueAsync(id, reason, opts)
  );
  const out = settle(results, ids);
  out.listings = results
    .map((r) => (r.status === "fulfilled" && r.value.ok ? r.value.listing : null))
    .filter(Boolean);
  return out;
}

export async function bulkDisapproveAsync(ids, reason, opts) {
  const results = await runPool(ids, (id) =>
    disapproveListingAsync(id, reason, opts)
  );
  const out = settle(results, ids);
  out.listings = results
    .map((r) => (r.status === "fulfilled" && r.value.ok ? r.value.listing : null))
    .filter(Boolean);
  return out;
}

export async function bulkDeleteAsync(ids, reason, opts) {
  const results = await runPool(ids, (id) =>
    deleteListingFromModerationAsync(id, reason, opts)
  );
  return settle(results, ids);
}

// ============================================================
// STATS
// ============================================================
const localDay = (iso) => new Date(iso).toLocaleDateString("en-CA");

export function getModerationStats() {
  const d = getModerationDecisions();
  const today = new Date().toLocaleDateString("en-CA");
  const td = d.filter((x) => localDay(x.at) === today);
  return {
    totalDecisions: d.length,
    approved: d.filter((x) => x.action === "approved").length,
    rejected: d.filter((x) => x.action === "rejected").length,
    disapproved: d.filter((x) => x.action === "disapproved").length,
    requestedEdit: d.filter((x) => x.action === "requested_edit").length,
    requestedPayment: d.filter((x) => x.action === "requested_payment").length,
    finalized: d.filter((x) => x.action === "finalized").length,
    deleted: d.filter((x) => x.action === "deleted").length,
    todayApproved: td.filter((x) => x.action === "approved").length,
    todayRejected: td.filter((x) => x.action === "rejected").length,
    queueSize: getModerationQueue().length,
  };
}

export function clearDecisions() {
  write(DEC_KEY, DEC_EV, []);
}

// ============================================================
// HOOKS
// ============================================================
export function useModerationQueue({ hydrate = true } = {}) {
  const [q, setQ] = useState(() => getModerationQueue());
  useEffect(() => {
    if (hydrate) hydrateModerationQueueFromApi();
    const sync = () => setQ(getModerationQueue());
    window.addEventListener("storage", sync);
    window.addEventListener(EV, sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener(EV, sync);
    };
  }, [hydrate]);
  return q;
}

export function useModerationDecisions() {
  const [d, setD] = useState(() => getModerationDecisions());
  useEffect(() => {
    const sync = () => setD(getModerationDecisions());
    window.addEventListener("storage", sync);
    window.addEventListener(DEC_EV, sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener(DEC_EV, sync);
    };
  }, []);
  return d;
}

export function usePendingModerationCount() {
  return useModerationQueue().length;
}