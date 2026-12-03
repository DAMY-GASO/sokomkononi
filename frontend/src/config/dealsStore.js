// ============================================================
// dealsStore.js — Backend: /api/deals/ + /api/admin/deals/
// FIX: normalizeDealFromApi inaongeza `side` kwa kila deal
//      (buyer/seller) kulingana na currentUserId. useDeals
//      inafilter kwa `role`/`side` ili mtumiaji asione deals
//      za upande wa pili.
// FIX: normalizeMessage inatumia _dealsUserId (global) kama
//      currentUserId haijapitishwa — ili ujumbe wako mwenyewe
//      uwekwe "me" hata kabla hydrate kukamilika.
// ============================================================
import { useEffect, useState, useMemo, useCallback } from "react";
import { dealsApi } from "../api/deals.js";
import { api } from "../api/client.js";
import { transactionsApi } from "../api/transactions.js";
import { getListings, useListings } from "./listingsStore.js";
import { getUser as getUserById } from "./usersStore.js";

const STORAGE_KEY = "sokomkononi_deals_v1";
const UPDATE_EVENT = "sokomkononi:deals-updated";

// FIX: _dealsUserId imehamishwa juu ili normalizeMessage/normalizeDealFromApi
// iweze kuitumia kama fallback wakati currentUserId haijapitishwa.
let _dealsUserId = null;

function readFromStorage() {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveDeals(deals) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(deals));
  window.dispatchEvent(new Event(UPDATE_EVENT));
}

const sameId = (a, b) => String(a) === String(b);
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
};

// Ujumbe ambao bado haujafika kwa seva (unatumwa / umeshindwa) usifutwe
// na refresh ya seva — la sivyo "Haikutumwa" ingepotea yenyewe.
function mergeMessages(serverMsgs = [], existingMsgs = []) {
  const isPending = (m) =>
    m.sendStatus === "failed" || m.sendStatus === "sending";
  const pending = existingMsgs.filter(
    (m) => isPending(m) && !serverMsgs.some((s) => sameId(s.id, m.id))
  );
  // Seva ndiyo chanzo cha ukweli: ujumbe wa ndani usio na sendStatus
  // (mf. bandia `m_...`) haufai kushinda wa seva.
  return [...serverMsgs, ...pending];
}

// ============================================================
// SYNC READS
// ============================================================
export function getDeals() {
  return readFromStorage();
}

export function updateDeal(id, patchOrUpdater) {
  const current = getDeals();
  const next = current.map((d) => {
    if (!sameId(d.id, id)) return d;
    if (typeof patchOrUpdater === "function") return patchOrUpdater(d);
    return { ...d, ...patchOrUpdater };
  });
  saveDeals(next);
  return next;
}

export function getDeal(id) {
  return getDeals().find((d) => sameId(d.id, id)) || null;
}

export function getDealByListing(listingId) {
  return getDeals().find((d) => sameId(d.listingId, listingId)) || null;
}

// ============================================================
// HELPERS
// ============================================================
function resolveAskingPrice(raw, listing, listingId) {
  const candidates = [
    listing?.price,
    raw?.listing?.price,
    raw?.asking_price,
    raw?.price,
  ];
  for (const c of candidates) {
    const n = Number(c);
    if (Number.isFinite(n) && n > 0) return n;
  }
  const id = listing?.id ?? raw?.listing_id ?? raw?.listing ?? listingId;
  if (id != null) {
    try {
      const cached = getListings().find((l) => String(l.id) === String(id));
      const n = Number(cached?.price);
      if (Number.isFinite(n) && n > 0) return n;
    } catch {
      /* noop */
    }
  }
  return 0;
}

function resolveCurrentOffer(raw, offers) {
  const all = Array.isArray(offers) ? offers : raw?.offers || [];
  const arr = all.filter((o) => {
    const s = String(o?.status || "").toUpperCase();
    return s !== "DECLINED" && s !== "REJECTED";
  });
  if (arr.length > 0) {
    const sorted = [...arr].sort(
      (a, b) =>
        new Date(b.created_at || b.createdAt || 0) -
        new Date(a.created_at || a.createdAt || 0)
    );
    const latest = sorted[0];
    const n = Number(latest?.amount ?? latest?.offer_amount ?? latest?.value);
    if (Number.isFinite(n) && n > 0) return n;
  }
  const candidates = [
    raw?.latest_offer?.amount,
    raw?.latest_offer_amount,
    raw?.best_offer?.amount,
    raw?.agreed_price,
    raw?.current_offer,
    raw?.offer_amount,
  ];
  for (const c of candidates) {
    const n = Number(c);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return 0;
}

function resolveMeta(raw, listing, listingId) {
  let category =
    listing?.category_name ||
    listing?.category?.name ||
    listing?.category?.slug ||
    (typeof listing?.category === "string" ? listing.category : null) ||
    raw?.category_name ||
    raw?.category?.slug ||
    raw?.category ||
    null;
  let location =
    listing?.location || listing?.region || listing?.address ||
    raw?.location || raw?.listing_location || "";
  let listingTitle =
    listing?.title || listing?.name ||
    raw?.listing_title || raw?.listing_name || "";
  if (!category || !location || !listingTitle) {
    const id =
      (listing && typeof listing === "object" && listing.id) ??
      raw?.listing_id ??
      (typeof raw?.listing === "object" ? raw.listing?.id : raw?.listing) ??
      listingId;
    if (id != null) {
      try {
        const cached = getListings().find((l) => String(l.id) === String(id));
        if (cached) {
          category = category || cached.category || null;
          location = location || cached.location || cached.region || "";
          listingTitle = listingTitle || cached.title || cached.name || "";
        }
      } catch { /* noop */ }
    }
  }
  return { category, location, listingTitle };
}

function _asObject(v) {
  return v && typeof v === "object" && !Array.isArray(v) ? v : {};
}
function _asId(v) {
  if (v == null) return null;
  if (typeof v === "object") return v.id ?? v.pk ?? null;
  return v;
}
function _nameOf(...objs) {
  for (const o of objs) {
    if (!o || typeof o !== "object") continue;
    const n = o.name || o.full_name || o.username || o.display_name;
    if (n) return n;
  }
  return "";
}

// ============================================================
// MPYA: tambua side ya deal kwa mtumiaji
// ============================================================
function resolveSide(buyerId, sellerId, currentUserId) {
  if (currentUserId == null) return null;
  const uid = String(currentUserId);
  if (buyerId != null && String(buyerId) === uid) return "buyer";
  if (sellerId != null && String(sellerId) === uid) return "seller";
  return null;
}

// ============================================================
// NORMALIZE MESSAGE — kutambua admin, user, na is_hidden
// FIX: inatumia currentUserId au _dealsUserId (global) ili ujumbe
//      wako mwenyewe uwekwe "me" hata kabla hydrate kukamilika.
// ============================================================
function normalizeMessage(raw, currentUserId, roomBuyerId, roomSellerId) {
  const senderId = raw.sender_id ?? raw.senderId ?? raw.sender ?? null;

  // FIX: effectiveUserId — tumia currentUserId au _dealsUserId
  const effectiveUserId = currentUserId ?? _dealsUserId ?? null;

  const rawKind = String(raw.kind || "").toUpperCase();
  const isAdminKind = rawKind === "ADMIN";
  const isSystemKind = rawKind === "SYSTEM";

  let sender = "them";
  if (isAdminKind) {
    sender = "admin";
  } else if (isSystemKind) {
    sender = "system";
  } else if (sameId(senderId, effectiveUserId)) {
    sender = "me";
  } else if (sameId(senderId, roomBuyerId)) {
    sender = "buyer";
  } else if (sameId(senderId, roomSellerId)) {
    sender = "seller";
  } else {
    sender = "them";
  }

  return {
    id: raw.id,
    sender,
    senderId,
    senderName: raw.sender_name || raw.senderName || "",
    text: raw.text || "",
    imageUrl: raw.attachment_url || raw.attachmentUrl || null,
    kind: isAdminKind ? "ADMIN" : isSystemKind ? "SYSTEM" : "USER",
    systemCode: raw.system_code || raw.systemCode || null,
    systemData: raw.system_data || raw.systemData || {},
    isHidden: !!raw.is_hidden || !!raw.isHidden,
    offerAmount: null,
    at: raw.created_at || raw.at || null,
    status: raw.status || null,
    readAt: raw.read_at || raw.readAt || raw.seen_at || raw.seenAt || null,
    isRead: raw.is_read === true || raw.isRead === true || raw.read === true,
    deliveredAt: raw.delivered_at || raw.deliveredAt || null,
  };
}

// ============================================================
// NORMALIZE — API → frontend shape
// FIX: inatumia effectiveUserId (currentUserId au _dealsUserId)
// ============================================================
function normalizeDealFromApi(raw, currentUserId) {
  if (!raw) return null;

  // FIX: effectiveUserId
  const effectiveUserId = currentUserId ?? _dealsUserId ?? null;

  const buyer = _asObject(raw.buyer);
  const seller = _asObject(raw.seller);
  const listing = _asObject(raw.listing);
  const dealRoom = _asObject(raw.deal_room);
  const transaction = _asObject(raw.transaction);

  const buyerId = buyer.id ?? raw.buyer_id ?? _asId(raw.buyer);
  const sellerId = seller.id ?? raw.seller_id ?? _asId(raw.seller);
  const listingId = listing.id ?? raw.listing_id ?? _asId(raw.listing);

  const isBuyer = sameId(buyerId, effectiveUserId);
  const counterparty = isBuyer ? seller : buyer;

  // MPYA: tambua side ya deal kwa mtumiaji huyu
  const side = resolveSide(buyerId, sellerId, effectiveUserId);

  let buyerName =
    _nameOf(buyer) || raw.buyer_name || raw.buyer_display_name || "";
  let sellerName =
    _nameOf(seller) || raw.seller_name || raw.seller_display_name || "";

  if (!buyerName && buyerId != null) {
    const u = getUserById(buyerId);
    if (u?.name) buyerName = u.name;
  }
  if (!sellerName && sellerId != null) {
    const u = getUserById(sellerId);
    if (u?.name) sellerName = u.name;
  }

  const statusRaw = String(raw.status || "OPEN").toUpperCase();
  const status =
    API_TO_FRONTEND_DEAL_STATUS[statusRaw] || statusRaw.toLowerCase();

  let buyerEmail = buyer.email || "";
  let sellerEmail = seller.email || "";
  let buyerPhone = buyer.phone ?? buyer.phone_number ?? null;
  let sellerPhone = seller.phone ?? seller.phone_number ?? null;

  const meta = resolveMeta(
    raw,
    listing,
    listingId ?? raw?.listing_id ?? raw?.listing
  );

  const listingCached =
    listingId != null
      ? getListings().find((l) => String(l.id) === String(listingId))
      : null;
  const listingPrice =
    Number(listing?.price) ||
    Number(raw?.listing_price) ||
    Number(listingCached?.price) ||
    0;
  const listingStatus =
    listing?.status ||
    raw?.listing_status ||
    listingCached?.status ||
    null;
  const listingImages =
    (Array.isArray(listing?.photos) && listing.photos) ||
    (Array.isArray(listing?.images) && listing.images) ||
    (Array.isArray(listingCached?.photos) && listingCached.photos) ||
    [];

  // ── admin moderation fields ──
  const adminLocked =
    raw.admin_locked === true ||
    raw.adminLocked === true;
  const lockedReason =
    raw.locked_reason || raw.lockedReason || "";
  const lockedAt =
    raw.locked_at || raw.lockedAt || null;
  const lockedByName =
    raw.locked_by_name || raw.lockedByName ||
    (raw.locked_by && typeof raw.locked_by === "object"
      ? raw.locked_by.name || ""
      : "") ||
    "";
  const cancelledByAdmin =
    raw.cancelled_by_admin === true ||
    raw.cancelledByAdmin === true;

  return {
    id: raw.id,
    dealRoomId: dealRoom.id ?? raw.deal_room ?? null,
    transactionId:
      transaction.id ?? raw.transaction_id ?? _asId(raw.transaction) ?? null,
    listingId,
    ...meta,
    listingPrice,
    listingStatus,
    listingImages,
    askingPrice: resolveAskingPrice(
      raw,
      listing,
      listingId ?? raw?.listing_id ?? raw?.listing
    ),
    currentOffer: resolveCurrentOffer(raw, raw?.offers),
    counterpartyName:
      counterparty?.name ||
      counterparty?.full_name ||
      (isBuyer ? sellerName : buyerName) ||
      "",
    buyerId,
    buyerName,
    buyerEmail,
    buyerPhone,
    sellerId,
    sellerName,
    sellerEmail,
    sellerPhone,
    // MPYA: side ya deal kwa mtumiaji huyu
    side,
    status,
    agreedPrice: raw.agreed_price != null ? Number(raw.agreed_price) : null,
    agreedAt: raw.agreed_at,

    // ── Reservation ────────────────────────────────────────
    reservationHours: raw.reservation_hours ?? null,
    reservationFee: Number(raw.reservation_fee) || 0,
    reservationMethod: raw.reservation_method || "",
    reservationPaidAt: raw.reservation_paid_at || null,
    reservationExpiresAt:
      raw.reservation_expires_at || raw.reserved_until || null,

    // ── Inspection / decision ──────────────────────────────
    inspectionHours: raw.inspection_hours ?? null,
    inspectionStartedAt: raw.inspection_started_at || null,
    inspectionExpiresAt: raw.inspection_expires_at || null,
    inspectionStatus: raw.inspection_status || null,
    // ── Admin: transaction / reservation / refund ──────────
    transactionStatus: raw.transaction_status || null,
    reservationId: raw.reservation_id ?? null,
    reservationStatus: raw.reservation_status || null,
    reservationPaymentStatus: raw.reservation_payment_status || null,
    refundableAmount: Number(raw.refundable_amount) || 0,
    refunds: Array.isArray(raw.refunds) ? raw.refunds : [],
    // ── Hali ya malipo ya nje ya mfumo ──
    paymentState: raw.payment_state
      ? {
          awaiting: raw.payment_state.awaiting || "none",
          awaitingMe:
            (raw.payment_state.awaiting === "buyer" && isBuyer) ||
            (raw.payment_state.awaiting === "seller" && !isBuyer),
          stage: raw.payment_state.stage || "",
          finalPaymentDueAt: raw.payment_state.final_payment_due_at || null,
          sellerResponseDueAt: raw.payment_state.seller_response_due_at || null,
          proofAttempts: raw.payment_state.proof_attempts ?? 0,
          proofAttemptsLeft: raw.payment_state.proof_attempts_left ?? 3,
          disputeReason: raw.payment_state.dispute_reason || "",
          disputeNote: raw.payment_state.dispute_note || "",
          disputeOpenedBy: raw.payment_state.dispute_opened_by || "",
          buyerDecision: raw.payment_state.buyer_decision || "",
          buyerDecisionNote: raw.payment_state.buyer_decision_note || "",
        }
      : null,
    buyerDecision: raw.buyer_decision || null,
    buyerDecisionNote: raw.buyer_decision_note || "",

    // ── Contact visibility ─────────────────────────────────
    canSeeContact: !!raw.can_see_contact,

    // ── Payment proof ──────────────────────────────────────
    paymentProof: raw.payment_proof
      ? {
          method: raw.payment_proof.method || "",
          reference: raw.payment_proof.reference || "",
          dataUrl:
            raw.payment_proof.data_url ||
            raw.payment_proof.proof ||
            raw.payment_proof.file ||
            null,
          submittedAt:
            raw.payment_proof.submitted_at ||
            raw.payment_proof.created_at ||
            null,
        }
      : null,
    finalPaymentReference: raw.final_payment_reference || "",

    // ── Cancel note ────────────────────────────────────────
    cancelNote: raw.cancellation_reason || raw.cancel_note || "",

    // ── Money ──────────────────────────────────────────────
    commission:
      raw.commission != null ? Number(raw.commission) : null,
    currency: raw.currency || "TZS",

    // ── admin moderation ─────────────────────────────────
    adminLocked,
    lockedReason,
    lockedAt,
    lockedByName,
    cancelledByAdmin,
    admin_locked: adminLocked,
    locked_reason: lockedReason,
    cancelled_by_admin: cancelledByAdmin,

    // ── Timestamps ─────────────────────────────────────────
    createdAt: raw.created_at || raw.createdAt || null,
    updatedAt: raw.updated_at || raw.updatedAt || null,
    completedAt: raw.completed_at || raw.confirmed_at || null,
    cancelledAt: raw.cancelled_at || null,
    lastMessageAt:
      raw.last_message_at || raw.updated_at || raw.created_at || null,

    _rawStatus: statusRaw,

    messages: [
      ...(raw.messages || []).map((m) =>
        normalizeMessage(m, effectiveUserId, buyerId, sellerId)
      ),
      ...(raw.offers || []).map((o) => {
        const offerSenderId = o.offered_by ?? o.sender_id ?? null;
        const isMine = sameId(offerSenderId, effectiveUserId);
        let offerSender;
        if (isMine) offerSender = "me";
        else if (sameId(offerSenderId, buyerId)) offerSender = "buyer";
        else if (sameId(offerSenderId, sellerId)) offerSender = "seller";
        else offerSender = "them";
        return {
          id: o.id,
          sender: offerSender,
          senderId: offerSenderId,
          senderName: o.offered_by_name || "",
          text: o.message || "",
          kind: "USER",
          isHidden: false,
          offerAmount: Number(o.amount) || null,
          at: o.created_at,
          status: o.status,
        };
      }),
    ].sort((a, b) => new Date(a.at || 0) - new Date(b.at || 0)),
  };
}

// ============================================================
// HYDRATE FROM API
// ============================================================
async function _hydrateDealsImpl(currentUserId, role = "") {
  // FIX: weka _dealsUserId kama currentUserId imetolewa
  if (currentUserId != null) _dealsUserId = currentUserId;
  // Mgeni (hajaingia): usiite /api/deals/ — ingerudisha 401 kila ukurasa.
  if (_dealsUserId == null) {
    return { source: "skipped", count: getDeals().length };
  }
  try {
    const params = { page_size: 200 };
    if (role) params.role = role;

    const data = await dealsApi.list(params);
    const rawList = Array.isArray(data) ? data : data?.results || [];
    const normalized = rawList
      .map((raw) => normalizeDealFromApi(raw, _dealsUserId))
      .filter(Boolean);
    // Orodha (list endpoint) haina `messages` — usifute ujumbe zilizopakiwa
    // na detail. Chukua metadata mpya kutoka orodha, weka messages zilizopo.
    const existingById = new Map(
      getDeals().map((d) => [String(d.id), d])
    );
    const merged = normalized.map((d) => {
      const old = existingById.get(String(d.id));
      if (!old) return d;
      const oldMsgs = Array.isArray(old.messages) ? old.messages : [];
      const newMsgs = Array.isArray(d.messages) ? d.messages : [];
      if (newMsgs.length >= oldMsgs.length) return d;
      const ids = new Set(oldMsgs.map((m) => String(m.id)));
      const extra = newMsgs.filter((m) => !ids.has(String(m.id)));
      return {
        ...d,
        messages: [...oldMsgs, ...extra].sort(
          (a, b) => new Date(a.at || 0) - new Date(b.at || 0)
        ),
      };
    });
    saveDeals(merged);
    return {
      source: "api",
      count: normalized.length,
      total: data?.count || normalized.length,
    };
  } catch (err) {
    const status = err?.response?.status ?? err?.status;
    if (status === 401 || status === 403) {
      return { source: "unauthorized", count: getDeals().length };
    }
    console.warn("[dealsStore] hydrate failed:", err);
    return { source: "error", count: getDeals().length };
  }
}

export function resetDealsUserCache() {
  _dealsUserId = null;
  _inflight_hydrateDealsFromApi = null;
}

let _inflight_hydrateDealsFromApi = null;
export function hydrateDealsFromApi(...args) {
  if (_inflight_hydrateDealsFromApi) return _inflight_hydrateDealsFromApi;
  _inflight_hydrateDealsFromApi = _hydrateDealsImpl(...args).finally(() => { _inflight_hydrateDealsFromApi = null; });
  return _inflight_hydrateDealsFromApi;
}

// ============================================================
// ADMIN — paginated list
// ============================================================
export async function fetchAdminDealsAsync({ page = 1, pageSize = 20, status = "", search = "" } = {}) {
  try {
    const params = { page, page_size: pageSize };
    if (status) params.status = status;
    if (search) params.search = search;
    const data = await dealsApi.admin.list(params);
    const rawList = Array.isArray(data) ? data : data?.results || [];
    const normalized = rawList
      .map((raw) => normalizeDealFromApi(raw, null))
      .filter(Boolean);
    return {
      ok: true,
      deals: normalized,
      total: data?.count || normalized.length,
      page,
      pageSize,
    };
  } catch (err) {
    console.warn("[dealsStore] fetchAdminDeals failed:", err);
    return { ok: false, error: err, deals: [], total: 0 };
  }
}


export async function fetchAdminDealDetailAsync(dealId) {
  if (!dealId) return { ok: false, error: new Error("dealId is required") };
  try {
    const raw = await dealsApi.admin.detail(dealId);
    const deal = normalizeDealFromApi(raw, null);
    if (!deal) return { ok: false, error: new Error("Invalid deal response") };

    const current = getDeals();
    const existing = current.find((d) => sameId(d.id, dealId));
    const merged = existing ? { ...existing, ...deal } : deal;
    saveDeals(existing ? current.map((d) => (sameId(d.id, dealId) ? merged : d)) : [deal, ...current]);

    return { ok: true, deal: merged };
  } catch (err) {
    return { ok: false, error: err };
  }
}

export async function fetchDealDetailAsync(dealId) {
  if (!dealId) return { ok: false, error: new Error("dealId is required") };
  try {
    const raw = await dealsApi.detail(dealId);
    const deal = normalizeDealFromApi(raw, _dealsUserId);
    if (!deal) return { ok: false, error: new Error("Invalid deal response") };

    if (deal.buyerId != null && !deal.buyerName) {
      const u = getUserById(deal.buyerId);
      if (u) deal.buyerName = u.name || "";
    }
    if (deal.sellerId != null && !deal.sellerName) {
      const u = getUserById(deal.sellerId);
      if (u) deal.sellerName = u.name || "";
    }
    if (deal.listingId != null && (!deal.listingTitle || !deal.listingPrice)) {
      const l = getListings().find(
        (x) => String(x.id) === String(deal.listingId)
      );
      if (l) {
        if (!deal.listingTitle) deal.listingTitle = l.title || "";
        if (!deal.listingPrice) deal.listingPrice = Number(l.price) || 0;
        if (!deal.location) deal.location = l.location || l.region || "";
        if (!deal.category) deal.category = l.category || null;
        if (!deal.listingStatus) deal.listingStatus = l.status || null;
      }
    }

    const current = getDeals();
    const existing = current.find((d) => sameId(d.id, dealId));
    const merged = existing
      ? {
          ...existing,
          ...deal,
          // Hifadhi side iliyopo kama mpya haipo
          side: deal.side || existing.side || null,
          buyerName:  deal.buyerName  || existing.buyerName  || "",
          sellerName: deal.sellerName || existing.sellerName || "",
          listingTitle: deal.listingTitle || existing.listingTitle || "",
          category:   deal.category   || existing.category   || null,
          location:   deal.location   || existing.location   || "",
          askingPrice: deal.askingPrice || existing.askingPrice || 0,
          currentOffer: deal.currentOffer || existing.currentOffer || 0,
          messages: mergeMessages(deal.messages, existing.messages),
        }
      : deal;
    saveDeals(
      existing
        ? current.map((d) => (sameId(d.id, dealId) ? merged : d))
        : [deal, ...current]
    );
    return { ok: true, deal: merged };
  } catch (err) {
    console.warn("[dealsStore] fetchDealDetail failed:", err);
    return { ok: false, error: err };
  }
}

// ============================================================
// CREATE / GET DEAL
// ============================================================
export async function getOrCreateDealAsync({
  listingId,
  currentUserId,
  sellerName,
  buyerName,
  initialMessage,
}) {
  try {
    const own = getListings().find((l) => sameId(l.id, listingId));
    if (
      own &&
      currentUserId != null &&
      own.sellerId != null &&
      sameId(own.sellerId, currentUserId)
    ) {
      return {
        ok: false,
        error: new Error("Huwezi kuanzisha deal kwenye tangazo lako mwenyewe."),
      };
    }
  } catch {
    /* noop */
  }

  try {
    const raw = await dealsApi.create(listingId);
    const deal = normalizeDealFromApi(raw, currentUserId);
    if (!deal) return { ok: false, error: new Error("Invalid deal response") };

    const current = getDeals();
    saveDeals([deal, ...current.filter((d) => !sameId(d.id, deal.id))]);

    if (initialMessage) {
      try {
        await dealsApi.sendDealMessage(deal.id, { text: initialMessage });
      } catch (msgErr) {
        console.warn("[dealsStore] initial message failed:", msgErr);
        return {
          ok: true,
          deal,
          warning: "initial_message_failed",
          warningError: msgErr,
        };
      }
    }
    return { ok: true, deal };
  } catch (err) {
    console.warn("[dealsStore] createDeal failed:", err);
    return { ok: false, error: err };
  }
}

// ============================================================
// SEND OFFER
// ============================================================
export async function sendOfferAsync(
  dealId,
  amount,
  message = "",
  respondedTo = null,
  currentUserId = null
) {
  const previous = getDeals();
  const deal = previous.find((d) => sameId(d.id, dealId));
  if (!deal) return { ok: false, error: new Error("Deal haipo") };

  if (deal.adminLocked) {
    return {
      ok: false,
      error: new Error(
        "Deal Room imesimamishwa na admin — haiwezi kupokea offers."
      ),
    };
  }

  if (currentUserId != null) {
    const isBuyer =
      deal.buyerId != null && sameId(deal.buyerId, currentUserId);
    const isSeller =
      deal.sellerId != null && sameId(deal.sellerId, currentUserId);
    if (!isBuyer && !isSeller) {
      return {
        ok: false,
        error: new Error("Huruhusiwi kutuma ofa kwenye Deal Room hii."),
      };
    }
  }

  const tempMsgId = `temp_${Date.now()}`;
  const optimisticDeal = {
    ...deal,
    currentOffer: amount,
    messages: [
      ...(deal.messages || []),
      {
        id: tempMsgId,
        sender: "me",
        senderId: currentUserId ?? _dealsUserId ?? null,
        text: message,
        kind: "USER",
        isHidden: false,
        offerAmount: amount,
        at: new Date().toISOString(),
        status: "pending",
        sendStatus: "sending",
      },
    ],
  };
  saveDeals(previous.map((d) => (sameId(d.id, dealId) ? optimisticDeal : d)));

  try {
    const raw = await dealsApi.sendOffer(dealId, {
      amount,
      message,
      responded_to: respondedTo,
    });
    const current = getDeals();
    const target = current.find((d) => sameId(d.id, dealId));
    if (target && raw) {
      const realMsg = {
        id: raw.id,
        sender: "me",
        senderId: currentUserId ?? _dealsUserId ?? null,
        text: raw.message || message,
        kind: "USER",
        isHidden: false,
        offerAmount: Number(raw.amount) || amount,
        at: raw.created_at || new Date().toISOString(),
        status: raw.status || "pending",
      };
      saveDeals(
        current.map((d) =>
          sameId(d.id, dealId)
            ? {
                ...d,
                messages: (d.messages || []).map((m) =>
                  m.id === tempMsgId ? realMsg : m
                ),
              }
            : d
        )
      );
    }
    return { ok: true, offer: raw };
  } catch (err) {
    saveDeals(previous);
    console.warn("[dealsStore] sendOffer failed:", err);
    return { ok: false, error: err };
  }
}

// ============================================================
// ACCEPT OFFER
// ============================================================
export async function acceptOfferAsync(dealId, offerId, currentUserId = null) {
  const previous = getDeals();
  const deal = previous.find((d) => sameId(d.id, dealId));
  if (!deal) return { ok: false, error: new Error("Deal haipo") };

  if (deal.adminLocked) {
    return {
      ok: false,
      error: new Error(
        "Deal Room imesimamishwa na admin — haiwezi kukubali offer."
      ),
    };
  }

  if (currentUserId != null) {
    const isBuyer =
      deal.buyerId != null && sameId(deal.buyerId, currentUserId);
    const isSeller =
      deal.sellerId != null && sameId(deal.sellerId, currentUserId);
    if (!isBuyer && !isSeller) {
      return {
        ok: false,
        error: new Error("Huruhusiwi kukubali ofa kwenye Deal Room hii."),
      };
    }

    const targetOffer = (deal.messages || []).find(
      (m) => m.offerAmount && sameId(m.id, offerId)
    );
    if (targetOffer && targetOffer.sender === "me") {
      return {
        ok: false,
        error: new Error("Huwezi kukubali ofa yako mwenyewe."),
      };
    }
  }

  saveDeals(
    previous.map((d) =>
      sameId(d.id, dealId)
        ? { ...d, status: "accepted", agreedAt: new Date().toISOString() }
        : d
    )
  );

  try {
    const raw = await dealsApi.acceptOffer(dealId, offerId);
    return { ok: true, offer: raw };
  } catch (err) {
    saveDeals(previous);
    return { ok: false, error: err };
  }
}

// ============================================================
// CANCEL DEAL
// ============================================================
export async function cancelDealAsync(dealId, reason = "") {
  const previous = getDeals();
  const deal = previous.find((d) => sameId(d.id, dealId));
  if (!deal) return { ok: false, error: new Error("Deal haipo") };

  saveDeals(
    previous.map((d) =>
      sameId(d.id, dealId)
        ? { ...d, status: "cancelled", cancelReason: reason }
        : d
    )
  );

  try {
    await dealsApi.cancel(dealId, reason);
    return { ok: true };
  } catch (err) {
    saveDeals(previous);
    return { ok: false, error: err };
  }
}

// ============================================================
// ADMIN ACTIONS
// ============================================================
export async function adminSendMessageAsync(dealId, text) {
  if (!text || !String(text).trim()) {
    return { ok: false, error: new Error("Ujumbe hauwezi kuwa tupu.") };
  }
  try {
    const raw = await dealsApi.admin.adminMessage(dealId, {
      text: String(text).trim(),
    });
    const msg = {
      id: raw?.id,
      sender: "admin",
      senderId: raw?.sender_id ?? null,
      senderName: raw?.sender_name || "Admin",
      text: raw?.text || text,
      kind: "ADMIN",
      isHidden: false,
      at: raw?.created_at || new Date().toISOString(),
    };
    updateDeal(dealId, (prev) => {
      const list = prev.messages || [];
      if (msg.id != null && list.some((m) => sameId(m.id, msg.id))) {
        return prev;
      }
      return { ...prev, messages: [...list, msg] };
    });
    return { ok: true, message: msg };
  } catch (err) {
    return { ok: false, error: err };
  }
}

export async function adminLockDealAsync(dealId, reason) {
  if (!reason || !String(reason).trim()) {
    return { ok: false, error: new Error("Sababu ni lazima.") };
  }
  try {
    const raw = await dealsApi.admin.lock(dealId, {
      reason: String(reason).trim(),
    });
    const patch = {
      adminLocked: raw?.admin_locked === true || raw?.adminLocked === true,
      admin_locked: raw?.admin_locked === true,
      lockedReason: raw?.locked_reason || raw?.lockedReason || "",
      locked_reason: raw?.locked_reason || "",
      lockedAt: raw?.locked_at || raw?.lockedAt || new Date().toISOString(),
      lockedByName:
        raw?.locked_by_name || raw?.lockedByName || "Admin",
    };
    updateDeal(dealId, patch);
    return { ok: true, deal: patch };
  } catch (err) {
    return { ok: false, error: err };
  }
}

export async function adminUnlockDealAsync(dealId, reason = "") {
  try {
    const raw = await dealsApi.admin.unlock(dealId, {
      reason: String(reason || "").trim(),
    });
    const patch = {
      adminLocked: false,
      admin_locked: false,
      lockedReason: "",
      locked_reason: "",
      lockedAt: null,
      lockedByName: "",
    };
    updateDeal(dealId, patch);
    return { ok: true, deal: patch };
  } catch (err) {
    return { ok: false, error: err };
  }
}

export async function adminCancelDealAsync(dealId, reason) {
  if (!reason || !String(reason).trim()) {
    return { ok: false, error: new Error("Sababu ni lazima.") };
  }
  try {
    const raw = await dealsApi.admin.cancel(dealId, {
      reason: String(reason).trim(),
    });
    const patch = {
      status: "cancelled",
      cancelledByAdmin:
        raw?.cancelled_by_admin === true || raw?.cancelledByAdmin === true,
      cancelled_by_admin:
        raw?.cancelled_by_admin === true,
    };
    updateDeal(dealId, patch);
    await fetchAdminDealDetailAsync(dealId);
    return { ok: true, deal: patch };
  } catch (err) {
    return { ok: false, error: err };
  }
}

export async function adminInterveneAsync(dealId, payload) {
  if (!dealId) return { ok: false, error: new Error("dealId is required") };
  try {
    const data = await api.post(`/admin/deals/${dealId}/intervene/`, payload);
    await fetchAdminDealDetailAsync(dealId);
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: err };
  }
}

const _needText = (v, msg) =>
  !v || !String(v).trim() ? { ok: false, error: new Error(msg) } : null;

export async function adminResolveDisputeAsync(dealId, { resolution, note }) {
  const bad = _needText(note, "Maelezo ya uamuzi ni lazima.");
  if (bad) return bad;
  return adminInterveneAsync(dealId, {
    action: "resolve_dispute",
    resolution,
    note: String(note).trim(),
  });
}

export async function adminRefundDealAsync(dealId, reason) {
  const bad = _needText(reason, "Sababu ya refund ni lazima.");
  if (bad) return bad;
  return adminInterveneAsync(dealId, {
    action: "refund",
    reason: String(reason).trim(),
  });
}

export function adminExpireReservationAsync(dealId) {
  return adminInterveneAsync(dealId, { action: "expire_reservation" });
}

export function adminExpireInspectionAsync(dealId) {
  return adminInterveneAsync(dealId, { action: "expire_inspection" });
}

// ============================================================
// TRANSCRIPT
// ============================================================
export function getDealTranscript(dealId, currentUserId = null, lang = "sw") {
  const deal = getDeal(dealId);
  if (!deal) return null;

  const t = (sw, en) => (lang === "sw" ? sw : en);
  const messages = Array.isArray(deal.messages) ? deal.messages : [];

  return {
    deal,
    meta: {
      dealRoomId: deal.id,
      listingId: deal.listingId,
      listingTitle: deal.listingTitle || "—",
      location: deal.location || "—",
      category: deal.category || "—",
      buyerName: deal.buyerName || "—",
      buyerId: deal.buyerId,
      sellerName: deal.sellerName || "—",
      sellerId: deal.sellerId,
      status: deal.status,
      askingPrice: deal.askingPrice || 0,
      currentOffer: deal.currentOffer || 0,
      agreedPrice: deal.agreedPrice || 0,
      agreedAt: deal.agreedAt || null,
      reservationFee: deal.reservationFee || 0,
      reservationHours: deal.reservationHours || null,
      reservationMethod: deal.reservationMethod || "",
      reservationExpiresAt: deal.reservationExpiresAt || null,
      createdAt: deal.createdAt || null,
      updatedAt: deal.updatedAt || null,
      exportedAt: new Date().toISOString(),
      exportedBy:
        currentUserId != null
          ? String(currentUserId) === String(deal.buyerId)
            ? "buyer"
            : String(currentUserId) === String(deal.sellerId)
              ? "seller"
              : "admin"
          : "guest",
      exportedByUserId: currentUserId,
      labels: {
        title: t("Ripoti ya Mazungumzo — Deal Room", "Deal Room Transcript"),
        dealInfo: t("Taarifa za Deal", "Deal Info"),
        participants: t("Washiriki", "Participants"),
        listing: t("Mali", "Listing"),
        timeline: t("Muda", "Timeline"),
        conversation: t("Mazungumzo", "Conversation"),
        offer: t("Ofa", "Offer"),
        message: t("Ujumbe", "Message"),
        from: t("Kutoka", "From"),
        to: t("Kwa", "To"),
        date: t("Tarehe", "Date"),
        you: t("Wewe", "You"),
        other: t("Mwingine", "Other"),
        admin: t("Admin", "Admin"),
      },
    },
    messages,
  };
}

// ============================================================
// HOOKS
// ============================================================
// FIX: filter deals kwa role (buyer/seller) ili mtumiaji asione
// deals za upande wa pili.
function filterDealsByRole(deals, role, currentUserId) {
  if (!role) return deals;
  if (currentUserId == null) return deals;

  const uid = String(currentUserId);

  return deals.filter((d) => {
    if (!d) return false;

    // Tumia `side` iliyohesabiwa tayari
    if (d.side === "buyer" || d.side === "seller") {
      return d.side === role;
    }

    // Fallback: angalia buyerId/sellerId moja kwa moja
    if (role === "buyer") {
      return d.buyerId != null && String(d.buyerId) === uid;
    }
    if (role === "seller") {
      return d.sellerId != null && String(d.sellerId) === uid;
    }
    return true;
  });
}

export function useDeals(currentUserId, role = "") {
  const [deals, setDeals] = useState(() => getDeals());
  const liveListings = useListings();

  useEffect(() => {
    hydrateDealsFromApi(currentUserId ?? null, role);
    const sync = () => setDeals(getDeals());
    window.addEventListener("storage", sync);
    window.addEventListener(UPDATE_EVENT, sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener(UPDATE_EVENT, sync);
    };
  }, [currentUserId, role]);

  return useMemo(() => {
    const listings = liveListings || getListings();

    // FIX: filter kwa role kabla ya kurekebisha listings
    const filtered = filterDealsByRole(deals, role, currentUserId);

    return filtered.map((d) => {
      const needsPrice = !d.askingPrice || d.askingPrice <= 0;
      const needsMeta = !d.category || !d.location || !d.listingTitle;
      if (!needsPrice && !needsMeta) return d;

      const cached = listings.find(
        (l) => String(l.id) === String(d.listingId)
      );
      if (!cached) return d;

      return {
        ...d,
        askingPrice: needsPrice ? Number(cached.price) || 0 : d.askingPrice,
        category: d.category || cached.category || null,
        location: d.location || cached.location || "",
        listingTitle: d.listingTitle || cached.title || "",
      };
    });
  }, [deals, liveListings, role, currentUserId]);
}

export function useDeal(id) {
  const deals = useDeals();
  if (!id) return null;
  return deals.find((d) => sameId(d.id, id)) || null;
}