// ============================================================
// src/pages/dashboard/components/DealRooms.jsx
//
// Marekebisho:
//  MPYA: prop `openReserveModalOnMount` — inatumwa kwa DealDetail
//     wakati `?action=reserve` ipo kwenye URL (kutoka WaitingListPage).
//  MPYA: WebSocket client kwa updates za papo hapo (badala ya polling).
//  MPYA: typing indicator — inaonyesha "mtumiaji anaandika…".
//  MPYA: WebSocketStatusBadge — inaonyesha hali ya muunganisho.
//  MPYA: broadcast payload inatumiwa moja kwa moja kwa message/offer;
//     `deal_update` pekee inaita `fetchDealDetailAsync`.
//  MPYA: unread count kwa kila chumba + browser notification.
//  FIX: mergeServerDeal sasa inapokea user?.id ili kutafsiri sender.
//  FIX: handleIncomingWs inatumia normalizeSender.
//  FIX: filter deals kwa `side` (buyer/seller) kabla ya kutumia.
//  FIX: KILA wito wa fetchDealDetailAsync unapitisha user?.id.
//  FIX: handleIncomingWs ina kinga ya duplicate kwa senderId+text+at
//     (kuzuia ujumbe kuonekana mara mbili kabla ya refresh).
// ============================================================
import React, { useEffect, useRef, useState, useCallback, useMemo } from "react";
import { COLORS } from "./shared";
import DealDetail from "./dealrooms/DealDetail.jsx";
import DealListItem from "./dealrooms/DealListItem.jsx";
import ReservationSuccessModal from "./dealrooms/ReservationSuccessModal.jsx";
import WebSocketStatusBadge from "./dealrooms/WebSocketStatusBadge.jsx";
import { dealsApi } from "../../../api/deals.js";
import {
  fetchDealDetailAsync,
  hydrateDealsFromApi,
  msgKey,
  updateDeal as updateDealInStore,
  useDeals,
} from "../../../config/dealsStore.js";
import {
  mergeServerDeal,
  normalizeSender,
} from "./dealrooms/messageHelpers.js";
import { useAuth } from "../../../config/authStore.js";
import { useDealHelpers } from "./dealrooms/useDealHelpers.js";
import { useDealWebSocket } from "./dealrooms/useDealWebSocket.js";
import { useUserWebSocket } from "./dealrooms/useUserWebSocket.js";
import { useInspectionActions } from "./dealrooms/useInspectionActions.js";
import { useLanguage } from "../../../context/LanguageContext.jsx";
import { useMessageActions } from "./dealrooms/useMessageActions.js";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useOfferActions } from "./dealrooms/useOfferActions.js";
import { usePaymentProofActions } from "./dealrooms/usePaymentProofActions.js";
import { useReservationActions } from "./dealrooms/useReservationActions.js";

// ============================================================
// FIX: filter deals kwa side (buyer/seller) kwa userId
// ============================================================
function filterDealsBySide(rawDeals, side, userId) {
  if (!Array.isArray(rawDeals)) return [];
  if (userId == null) return rawDeals;

  const uid = String(userId);

  return rawDeals.filter((d) => {
    if (!d) return false;
    if (d.side === "buyer" || d.side === "seller") {
      return d.side === side;
    }
    const buyerId = d.buyerId ?? d.buyer_id ?? d.buyer?.id ?? null;
    const sellerId = d.sellerId ?? d.seller_id ?? d.seller?.id ?? null;
    if (side === "buyer") {
      return buyerId != null && String(buyerId) === uid;
    }
    if (side === "seller") {
      return sellerId != null && String(sellerId) === uid;
    }
    return true;
  });
}

export default function DealRooms({
  side = "seller",
  initialDealId = null,
  onReservationPaid,
  onFinalPaymentConfirmed,
}) {
  const { user } = useAuth();
  const rawDeals = useDeals(user?.id, side);
  const { lang } = useLanguage();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [selectedId, setSelectedId] = useState(initialDealId);
  const [mobileShowDetail, setMobileShowDetail] = useState(
    Boolean(initialDealId),
  );
  const [transactionIds, setTransactionIds] = useState({});
  const [offlineMode, setOfflineMode] = useState(false);
  const [successModalOpen, setSuccessModalOpen] = useState(false);
  const [openReserveOnMount, setOpenReserveOnMount] = useState(false);

  const deals = useMemo(
    () => filterDealsBySide(rawDeals, side, user?.id),
    [rawDeals, side, user?.id],
  );

  // ── WebSocket state ──
  const token = localStorage.getItem("sokomkononi_access");
  const [typingByRoom, setTypingByRoom] = useState({});
  const typingTimeoutRef = useRef({});

  // ── Unread + notifications ──
  const [unreadByRoom, setUnreadByRoom] = useState({});
  const notificationPermissionRef = useRef(
    typeof Notification !== "undefined" ? Notification.permission : "default",
  );

  const listingIdParam = searchParams.get("listing");
  const actionParam = searchParams.get("action");

  useEffect(() => {
    if (initialDealId) {
      setSelectedId(initialDealId);
      setMobileShowDetail(true);
    }
  }, [initialDealId]);

  useEffect(() => {
    // FIX: usifute uteuzi wakati orodha bado inapakia (deep link / push).
    // Simu haikwami: `showDetailPane` inarudisha orodha kama hakuna deal.
    if (!deals.length) return;
    const exists = deals.some((d) => String(d.id) === String(selectedId));
    if (!exists) {
      setSelectedId(deals[0].id);
      setMobileShowDetail(false);
    }
  }, [deals, selectedId]);

  useEffect(() => {
    if (actionParam !== "reserve" || !listingIdParam) return;
    const targetDeal = deals.find(
      (d) => String(d.listingId) === String(listingIdParam),
    );
    if (targetDeal) {
      setSelectedId(targetDeal.id);
      setMobileShowDetail(true);
      setOpenReserveOnMount(true);
    }
  }, [deals, actionParam, listingIdParam]);

  const selectedDeal =
    deals.find((d) => String(d.id) === String(selectedId)) || deals[0];
  const showDetailPane = mobileShowDetail && Boolean(selectedDeal);
  const updateDeal = (id, patchOrUpdater) => {
    updateDealInStore(id, patchOrUpdater);
  };
  const handleSelect = (id) => {
    setSelectedId(id);
    setMobileShowDetail(true);
    setOpenReserveOnMount(false);
    setUnreadByRoom((prev) => ({ ...prev, [id]: 0 }));
  };

  const [detailFetchedAt, setDetailFetchedAt] = useState({});
  const [detailError, setDetailError] = useState({});
  const sendingRef = useRef(0);

  useEffect(() => {
    if (!selectedDeal?.id) return;
    const lastFetch = detailFetchedAt[selectedDeal.id];
    if (lastFetch && Date.now() - lastFetch < 5000) return;
    if (detailError[selectedDeal.id] === "not_found") return;

    setDetailFetchedAt((prev) => ({
      ...prev,
      [selectedDeal.id]: Date.now(),
    }));

    fetchDealDetailAsync(selectedDeal.dealRoomId || selectedDeal.id, user?.id)
      .then((res) => {
        if (res?.ok && res.deal) {
          updateDealInStore(selectedDeal.id, (prev) =>
            mergeServerDeal(prev, res.deal, user?.id),
          );
        } else if (res?.error) {
          const status = res.error?.status;
          if (status === 404) {
            setDetailError((prev) => ({
              ...prev,
              [selectedDeal.id]: "not_found",
            }));
          }
        }
      })
      .catch(() => {
        /* noop */
      });
  }, [selectedDeal?.id]);

  // Kinga: kama room iliyochaguliwa haina ujumbe, pakia detail tena
  const emptyRetryRef = useRef({});
  useEffect(() => {
    const id = selectedDeal?.id;
    if (!id) return;
    if ((selectedDeal.messages || []).length > 0) {
      emptyRetryRef.current[id] = 0;
      return;
    }
    if (detailError[id] === "not_found") return;
    const tries = emptyRetryRef.current[id] || 0;
    if (tries >= 3) return;
    emptyRetryRef.current[id] = tries + 1;
    fetchDealDetailAsync(selectedDeal.dealRoomId || id, user?.id)
      .then((res) => {
        if (res?.ok && res.deal) {
          updateDealInStore(id, (prev) =>
            mergeServerDeal(prev, res.deal, user?.id),
          );
        }
      })
      .catch(() => {});
  }, [selectedDeal?.id, selectedDeal?.messages?.length]);

  // ── Ujumbe/ofa mpya: inatumiwa na WS ya room na WS ya mtumiaji ──
  const applyIncomingMessageEvent = (dealId, roomId, type, p) => {
    const normalized = normalizeSender(
      {
        id: p.id,
        text: p.text || "",
        imageUrl: p.attachment_url || null,
        offerAmount: p.offer_amount ? parseFloat(p.offer_amount) : null,
        kind: p.kind || "USER",
        at: p.created_at,
        sendStatus: "sent",
        system_code: p.system_code,
        system_data: p.system_data,
        // FIX: getSystemText inasoma systemCode/systemData (camelCase);
        // awali ujumbe wa SYSTEM kupitia WS ulikuwa tupu hadi refetch.
        systemCode: p.system_code || null,
        systemData: p.system_data || {},
        senderName: p.sender_name || "",
        status: p.status || null,
        sender_id: p.sender_id,
        senderId: p.sender_id,
      },
      user?.id,
    );

    updateDealInStore(dealId, (prev) => {
      const list = prev.messages || [];

      // Kinga 1: tayari upo? Tumia key ya pamoja (id za ofa na ujumbe
      // zinaweza kugongana).
      const isOfferEvent =
        type === "offer" || type === "offer_update";
      const newKey = isOfferEvent
        ? `offer:${normalized.id}`
        : msgKey(normalized);
      const existingIdx = list.findIndex((m) => msgKey(m) === newKey);
      if (existingIdx >= 0) {
        // FIX: offer_update inabadilisha hali ya ofa iliyopo
        // (accepted/declined) badala ya kupuuzwa.
        if (type === "offer_update") {
          return {
            ...prev,
            messages: list.map((m, i) =>
              i === existingIdx
                ? {
                    ...m,
                    status: normalized.status ?? m.status,
                    offerAmount: normalized.offerAmount ?? m.offerAmount,
                  }
                : m,
            ),
          };
        }
        return prev;
      }

      // offer_update bila ofa iliyopo — hakuna cha kusasisha.
      if (type === "offer_update") return prev;

      // FIX: Kinga 2 — kama kuna ujumbe wa "sending" wenye text sawa
      // na senderId sawa (WebSocket ilikuja kabla ya updateDeal
      // kubadilisha tempId → serverId). Badilisha ujumbe wa "sending"
      // na wa WebSocket badala ya kuongeza duplicate.
      const duplicateIndex = list.findIndex(
        (m) =>
          m.sendStatus === "sending" &&
          m.senderId != null &&
          normalized.senderId != null &&
          String(m.senderId) === String(normalized.senderId) &&
          String(m.text || "") === String(normalized.text || "") &&
          Math.abs(
            new Date(m.at || 0).getTime() -
              new Date(normalized.at || 0).getTime(),
          ) < 10000,
      );

      if (duplicateIndex >= 0) {
        return {
          ...prev,
          messages: list.map((m, i) =>
            i === duplicateIndex
              ? { ...normalized, sendStatus: "sent" }
              : m,
          ),
        };
      }

      return {
        ...prev,
        messages: [...list, normalized],
      };
    });

    if (
      normalized.sender !== "me" &&
      String(roomId) !== String(wsRoomId)
    ) {
      setUnreadByRoom((prev) => ({
        ...prev,
        [roomId]: (prev[roomId] || 0) + 1,
      }));
    }

    if (
      normalized.sender !== "me" &&
      notificationPermissionRef.current === "granted" &&
      String(roomId) !== String(wsRoomId)
    ) {
      try {
        new Notification(p.sender_name || "Ujumbe mpya", {
          body: p.text?.slice(0, 120) || "Picha",
          icon: "/logo.webp",
          tag: `deal-${roomId}`,
        });
      } catch (err) {
        console.warn("[notify] browser notification failed:", err);
      }
    }
  };
  const applyIncomingRef = useRef(null);
  applyIncomingRef.current = applyIncomingMessageEvent;

  // ── WebSocket incoming ──
  const handleIncomingWs = useCallback(
    (data) => {
      const roomId =
        data.room_id ?? selectedDeal?.dealRoomId ?? selectedDeal?.id;
      if (!roomId) return;

      // ── Typing ──
      if (data.type === "typing") {
        setTypingByRoom((prev) => ({ ...prev, [roomId]: data }));
        clearTimeout(typingTimeoutRef.current[roomId]);
        typingTimeoutRef.current[roomId] = setTimeout(() => {
          setTypingByRoom((prev) => ({ ...prev, [roomId]: null }));
        }, 3000);
        return;
      }

      const dealId = selectedDeal?.id;
      if (!dealId) return;

      // ── Message / Offer mpya — ongeza moja kwa moja kwenye store ──
      if (
        data.type === "message" ||
        data.type === "offer" ||
        data.type === "offer_update"
      ) {
        if (!data.payload) return;
        applyIncomingRef.current?.(
          dealId,
          roomId,
          data.type,
          data.payload,
        );
        return;
      }

      // ── deal_update — fetch kamili ──
      if (data.type === "deal_update") {
        fetchDealDetailAsync(roomId, user?.id)
          .then((res) => {
            if (res?.ok && res.deal && sendingRef.current === 0) {
              updateDealInStore(dealId, (prev) =>
                mergeServerDeal(prev, res.deal, user?.id),
              );
            }
          })
          .catch(() => {});
      }
    },
    [selectedDeal?.id, selectedDeal?.dealRoomId, user?.id],
  );

  const wsRoomId = selectedDeal?.dealRoomId || selectedDeal?.id || null;
  const { status: wsStatus, sendTyping } = useDealWebSocket({
    roomId: wsRoomId,
    token,
    onIncoming: handleIncomingWs,
  });

  // ── WebSocket ya mtumiaji: ujumbe/ofa/deal_update za rooms ZOTE ──
  // Room WS inaunganishwa kwa room iliyochaguliwa pekee; mpokeaji
  // aliye kwenye room nyingine hapati kitu bila hii.
  const dealsRef = useRef(deals);
  dealsRef.current = deals;
  const lastUnknownRoomFetchRef = useRef(0);

  const handleUserWsEvent = useCallback(
    (data) => {
      const p = data?.payload;
      if (!p || p.room_id == null) return;
      const roomId = p.room_id;
      const target = dealsRef.current.find(
        (d) => String(d.dealRoomId ?? d.id) === String(roomId),
      );

      if (!target) {
        // Room ambayo bado haipo kwenye orodha (mpya) — pakia orodha upya.
        if (
          ["message", "offer", "deal_update"].includes(data.type) &&
          Date.now() - lastUnknownRoomFetchRef.current > 5000
        ) {
          lastUnknownRoomFetchRef.current = Date.now();
          hydrateDealsFromApi(user?.id, side, { force: true });
        }
        return;
      }

      if (
        data.type === "message" ||
        data.type === "offer" ||
        data.type === "offer_update"
      ) {
        applyIncomingRef.current?.(target.id, roomId, data.type, p);
        return;
      }

      if (data.type === "deal_update") {
        fetchDealDetailAsync(roomId, user?.id)
          .then((res) => {
            if (res?.ok && res.deal && sendingRef.current === 0) {
              updateDealInStore(target.id, (prev) =>
                mergeServerDeal(prev, res.deal, user?.id),
              );
            }
          })
          .catch(() => {});
      }
    },
    [user?.id, side],
  );

  useUserWebSocket({
    token: user?.id ? token : null,
    onIncoming: handleUserWsEvent,
  });

  // ── Alama ya "imesomwa" ──
  const markedReadRef = useRef({});
  const selectedRoomId = selectedDeal?.dealRoomId || selectedDeal?.id;
  const latestUnreadIncomingId = (() => {
    const list = selectedDeal?.messages || [];
    for (let i = list.length - 1; i >= 0; i--) {
      const m = list[i];
      const senderId =
        m.sender_id ?? m.senderId ?? m.user_id ?? m.userId ?? null;
      const isMine =
        m.sender === "me" ||
        (user?.id != null &&
          senderId != null &&
          String(senderId) === String(user.id));
      if (
        !isMine &&
        m.sender !== "admin" &&
        m.sender !== "system" &&
        m.kind !== "ADMIN" &&
        m.kind !== "SYSTEM" &&
        !m.offerAmount &&
        !m.isRead &&
        !m.readAt &&
        !String(m.id).startsWith("m_")
      ) {
        return m.id;
      }
    }
    return null;
  })();

  useEffect(() => {
    if (!selectedRoomId || latestUnreadIncomingId == null) return;
    if (typeof dealsApi.markRead !== "function") return;

    const send = () => {
      const isMobileView =
        typeof window.matchMedia === "function" &&
        window.matchMedia("(max-width: 767px)").matches;
      const detailVisible = !isMobileView || mobileShowDetail;
      if (!detailVisible) return;
      if (document.visibilityState === "hidden") return;
      if (markedReadRef.current[selectedRoomId] === latestUnreadIncomingId) {
        return;
      }
      markedReadRef.current[selectedRoomId] = latestUnreadIncomingId;
      dealsApi.markRead(selectedRoomId).catch(() => {
        delete markedReadRef.current[selectedRoomId];
      });
      setUnreadByRoom((prev) => ({ ...prev, [selectedRoomId]: 0 }));
    };

    send();
    document.addEventListener("visibilitychange", send);
    return () => document.removeEventListener("visibilitychange", send);
  }, [selectedRoomId, latestUnreadIncomingId, mobileShowDetail]);

  const { resolveTxId, ensureTransactionId, refreshDeal } = useDealHelpers({
    deals,
    setOfflineMode,
    setTransactionIds,
    transactionIds,
    updateDeal,
    user,
  });

  const { handleSendMessage, handleRetryMessage } = useMessageActions({
    deals,
    lang,
    sendingRef,
    updateDeal,
    user,
  });

  const { handleSendOffer, handleRespond, handleReopen } = useOfferActions({
    deals,
    lang,
    updateDeal,
    user,
  });

  const { handleReserveConfirm } = useReservationActions({
    deals,
    detailError,
    ensureTransactionId,
    lang,
    onReservationPaid,
    refreshDeal,
    transactionIds,
    updateDeal,
  });

  const { handleInspectionResolve } = useInspectionActions({
    deals,
    lang,
    refreshDeal,
    setTransactionIds,
    transactionIds,
    updateDeal,
  });

  const { handleProofSubmit, handleProofConfirm, handleProofReject } =
    usePaymentProofActions({
      deals,
      lang,
      onFinalPaymentConfirmed,
      refreshDeal,
      resolveTxId,
      side,
      updateDeal,
    });

  return (
    <div
      style={{ background: COLORS.sand, minHeight: "600px" }}
      className="w-full"
    >
      <div className="p-4 sm:p-6 pb-0 text-center">
        <h1 className="h-title">
          {lang === "sw" ? "Vyumba vya Majadiliano" : "Deal Rooms"}
        </h1>
        <p className="text-secondary text-sm mt-2 max-w-xl mx-auto">
          {side === "seller"
            ? lang === "sw"
              ? "Negotiate moja kwa moja na wanunuzi wenye nia ya mali yako."
              : "Negotiate directly with buyers interested in your property."
            : lang === "sw"
              ? "Negotiate moja kwa moja na wauzaji wa mali unazovutiwa nazo."
              : "Negotiate directly with sellers of properties you're interested in."}
        </p>
        {selectedDeal && (
          <div className="flex items-center gap-2 justify-center mt-2">
            <WebSocketStatusBadge status={wsStatus} />
          </div>
        )}
        {offlineMode && (
          <p
            style={{ color: COLORS.rust }}
            className="text-body-sm mt-2 max-w-xl mx-auto"
          >
            {lang === "sw"
              ? "Backend haipatikani."
              : "Backend unavailable."}
          </p>
        )}
      </div>

      <div
        className="flex"
        style={{ height: "clamp(480px, calc(100dvh - 200px), 760px)" }}
      >
        <div
          style={{ borderColor: COLORS.sandLine }}
          className={`${
            showDetailPane ? "hidden" : "flex"
          } md:flex flex-col w-full md:w-80 shrink-0 border-r px-3 sm:px-4 pb-4 gap-2 overflow-y-auto`}
        >
          {deals.length === 0 ? (
            <div className="flex-1 flex items-center justify-center px-4 py-8 text-center">
              <p className="text-muted text-sm">
                {lang === "sw"
                  ? "Hakuna deal room bado kwa upande huu."
                  : "No deal rooms yet on this side."}
              </p>
            </div>
          ) : (
            deals.map((d) => (
              <DealListItem
                key={d.id}
                deal={d}
                active={d.id === selectedDeal?.id}
                onSelect={handleSelect}
                lang={lang}
                unreadCount={unreadByRoom[d.id] || 0}
              />
            ))
          )}
        </div>

        <div
          className={`${
            showDetailPane ? "flex" : "hidden"
          } md:flex flex-1 min-w-0 flex-col`}
        >
          {selectedDeal ? (
            <DealDetail
              deal={selectedDeal}
              side={side}
              lang={lang}
              user={user}
              onBack={() => setMobileShowDetail(false)}
              onRefreshDeal={() => refreshDeal(selectedDeal.id)}
              onSendMessage={handleSendMessage}
              onRetryMessage={handleRetryMessage}
              onSendOffer={handleSendOffer}
              onRespond={handleRespond}
              onReopen={handleReopen}
              onReserveConfirm={handleReserveConfirm}
              onInspectionResolve={handleInspectionResolve}
              onProofSubmit={handleProofSubmit}
              onProofConfirm={handleProofConfirm}
              onProofReject={handleProofReject}
              onShowSuccess={() => setSuccessModalOpen(true)}
              openReserveModal={openReserveOnMount}
              onReserveModalOpened={() => setOpenReserveOnMount(false)}
              typing={typingByRoom[wsRoomId]}
              onTyping={sendTyping}
            />
          ) : (
            <div className="flex-1 flex items-center justify-center">
              <p className="text-muted text-sm">
                {lang === "sw"
                  ? "Chagua deal room kuanza mazungumzo."
                  : "Select a deal room to start chatting."}
              </p>
            </div>
          )}
        </div>
      </div>

      <ReservationSuccessModal
        open={successModalOpen}
        onClose={() => setSuccessModalOpen(false)}
        onContinueDeal={() => setSuccessModalOpen(false)}
        onGoToReservations={() => {
          setSuccessModalOpen(false);
          navigate("/dashboard/buyer/reservations");
        }}
        lang={lang}
      />
    </div>
  );
}