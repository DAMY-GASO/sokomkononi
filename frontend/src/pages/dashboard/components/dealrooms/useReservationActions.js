// ============================================================
// useReservationActions.js
// FIX:
//  - Kinga: reservation inaruhusiwa tu kama deal.status ni
//    "accepted" au zaidi (reserved/awaiting_final_payment/...).
//  - Kama deal bado haijakubaliana bei, onyesha ujumbe wa
//    kuelekeza mtumiaji kukubaliana ofa kwanza.
//  - resolveTxId inajaribu dealsApi.detail kwanza kabla ya
//    ensureTransactionId (ili kuepuka POST /transactions/ 400).
//  - Free mode: jaribu payReservationAsync moja kwa moja kama
//    createReservationAsync inashindwa.
// ============================================================
import {
  TX_STATUS,
  createReservationAsync,
  payReservationAsync,
  pollReservationStatusAsync,
} from "../../../../config/transactionsStore.js";
import { dealsApi } from "../../../../api/deals.js";
import { callApiOrFallback } from "./apiHelpers.js";
import { isBankMethod, isMobileMoneyMethod } from "./paymentInputHelpers.js";
import { RESERVABLE_STATUSES } from "./dealStatus.js";
import { hydrateReservationFromApi } from "../../../../config/feePolicy.js";

// RESERVABLE_STATUSES sasa inatoka dealStatus.js (chanzo kimoja).

export function useReservationActions({
  deals,
  detailError,
  ensureTransactionId,
  lang,
  onReservationPaid,
  refreshDeal,
  transactionIds,
  updateDeal,
}) {
  const t = (sw, en) => (lang === "sw" ? sw : en);

  // ── FIX: resolveTxId inajaribu dealsApi.detail kwanza ──
  const resolveTxId = async (deal, id) => {
    // 1. Kutoka deal yenyewe
    if (deal?.transactionId) return deal.transactionId;
    // 2. Kutoka state ya transactionIds
    if (transactionIds?.[id]) return transactionIds[id];
    // 3. Jaribu dealsApi.detail kwanza (bila kuunda)
    try {
      const detailRes = await dealsApi.detail(deal.dealRoomId || deal.id);
      const fromDetail =
        detailRes?.transaction_id ?? detailRes?.transaction?.id ?? null;
      if (fromDetail) {
        updateDeal(id, { transactionId: fromDetail });
        return fromDetail;
      }
    } catch (err) {
      console.warn("[reserve] dealsApi.detail failed:", err);
    }
    // 4. Mwisho: unda mpya kwa ensureTransactionId
    //    (hii itafanikiwa tu kama backend inaruhusu — yaani deal
    //    imekubaliana bei tayari)
    try {
      const created = await ensureTransactionId(deal);
      if (created) return created;
    } catch (err) {
      console.warn("[reserve] ensureTransactionId failed:", err);
      const detail =
        err?.data?.detail ||
        err?.data?.error?.message ||
        err?.response?.data?.detail ||
        err?.message;
      if (detail) {
        console.error("[reserve] ensureTransactionId error detail:", detail);
      }
    }
    return null;
  };

  const finalizeLocalReservation = (
    id,
    deal,
    { hours, fee, method, expiresAt },
  ) => {
    const nowExpiresAt =
      expiresAt || new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
    updateDeal(id, {
      status: "reserved",
      transactionId: deal.transactionId || transactionIds[id] || null,
      reservationHours: hours,
      reservationFee: fee,
      reservationMethod: method,
      reservationExpiresAt: nowExpiresAt,
      reservationPaidAt: new Date().toISOString(),
      pendingPayment: null,
    });

    refreshDeal(id);

    onReservationPaid?.(deal, {
      hours,
      fee,
      method,
      expiresAt: nowExpiresAt,
    });
  };

  const handleReserveConfirm = async (
    id,
    { hours, fee, method, phone, cardNumber },
  ) => {
    const deal = deals.find((d) => d.id === id);
    if (!deal) return { ok: false, error: new Error("Deal haipo") };

    if (deal.adminLocked) {
      alert(
        t(
          "Room imesimamishwa — huwezi kureserve kwa sasa.",
          "Room is suspended — cannot reserve right now.",
        ),
      );
      return { ok: false };
    }

    if (detailError[id] === "not_found") {
      alert(
        t(
          "Deal hii haipo kwenye mfumo. Tafadhali refresh ukurasa.",
          "This deal no longer exists. Please refresh the page.",
        ),
      );
      return { ok: false };
    }

    // ── FIX: kinga — reservation inaruhusiwa tu baada ya kukubaliana bei ──
    if (!RESERVABLE_STATUSES.includes(deal.status)) {
      alert(
        t(
          "Huwezi kureserve kabla ya kukubaliana bei. Tafadhali kubaliana ofa kwanza kwenye Deal Room, kisha ureserve.",
          "You cannot reserve before agreeing on a price. Please accept an offer in the Deal Room first, then reserve.",
        ),
      );
      return { ok: false };
    }

    // ── FIX: tumia resolveTxId iliyoboreshwa ──
    const txId = await resolveTxId(deal, id);

    if (!txId) {
      // Kama bado hatuna txId baada ya kujaribu kila kitu, onyesha
      // ujumbe unaoelekeza mtumiaji kukubaliana bei kwanza
      alert(
        t(
          "Transaction haijaundwa bado. Tafadhali hakikisha mmekubaliana bei kwenye Deal Room, kisha jaribu tena.",
          "Transaction hasn't been created yet. Please make sure you've agreed on a price in the Deal Room, then try again.",
        ),
      );
      return { ok: false };
    }

    // ── FIX: ANZA KILA MARA na createReservation ──
    // Seva ndiyo inaamua kama malipo yanahitajika. Ada ikiwa 0 (free mode),
    // seva inaiwasha papo hapo (PAID): hakuna credit wala malipo yanayotumika.
    // Awali njia ya credits iliruka hatua hii (haikutuma `hours`) na offline
    // (404/501) ilichukuliwa kama mafanikio.
    const errMsg = (res, fallback) =>
      res.error?.data?.detail ||
      res.error?.data?.error?.message ||
      res.error?.message ||
      fallback;
    const failed = (res, fallback) => {
      if (res.ok) return false;
      alert(
        res.offline
          ? t(
              "Backend haipatikani. Jaribu tena baadaye.",
              "Backend unavailable. Try again later.",
            )
          : errMsg(res, fallback),
      );
      return true;
    };
    const expiryOf = (tx) =>
      tx?.reservationExpiresAt ||
      new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();

    const reserveRes = await callApiOrFallback(() =>
      createReservationAsync(txId, hours),
    );
    if (
      failed(
        reserveRes,
        t(
          "Imeshindwa kuweka reservation. Jaribu tena.",
          "Failed to create reservation. Please try again.",
        ),
      )
    ) {
      console.error("[reserve] createReservation failed:", reserveRes.error);
      return { ok: false };
    }

    // 1) FREE kwa seva: imewaka tayari — usitumie credit wala kulipa.
    if (reserveRes.transaction?.status === TX_STATUS.RESERVED_PAID) {
      finalizeLocalReservation(id, deal, {
        hours,
        fee: 0,
        method: "free",
        expiresAt: expiryOf(reserveRes.transaction),
      });
      return { ok: true };
    }

    // 2) CREDITS
    if (method === "credits") {
      const payRes = await callApiOrFallback(() =>
        payReservationAsync(txId, { paymentReference: "credits" }),
      );
      if (
        failed(
          payRes,
          t("Imeshindwa kutumia credit.", "Failed to use credit."),
        )
      ) {
        return { ok: false };
      }
      finalizeLocalReservation(id, deal, {
        hours,
        fee: 0,
        method: "credits",
        expiresAt: expiryOf(payRes.transaction),
      });
      return { ok: true };
    }

    // 3) Client iliamini ni bure lakini seva haikuiwasha: settings zimepitwa.
    // Bure = seva inaiwasha yenyewe (hatua 1). HATUPIGI `reservation/pay`
    // na "free" — mtumiaji asilazimishwe, na hakuna kitu cha kulipa.
    if (method === "free" || fee === 0) {
      try {
        await hydrateReservationFromApi.forceRefresh?.();
      } catch {
        /* noop */
      }
      alert(
        t(
          "Mipangilio ya reservation imebadilika: sasa kuna ada. Fungua tena dirisha la reserve kuona ada na njia za malipo.",
          "Reservation settings changed: a fee now applies. Reopen the reserve window to see the fee and payment methods.",
        ),
      );
      return { ok: false };
    }

    // 4) PAID (mobile money / benki) — FimiPay
    const isMobile = isMobileMoneyMethod(method);
    const isBank = isBankMethod(method);
    const paymentMethodKey = isBank ? "card" : isMobile ? "mobile" : "";

    const payRes = await callApiOrFallback(() =>
      payReservationAsync(txId, {
        paymentReference: null,
        paymentMethod: paymentMethodKey,
        phone: isMobile ? phone || "" : "",
      }),
    );
    if (
      failed(
        payRes,
        t("Imeshindwa kulipa reservation.", "Failed to pay reservation."),
      )
    ) {
      return { ok: false };
    }

    if (payRes.pending) {
      const pendingMsg = {
        id: `m_${Date.now()}`,
        sender: "me",
        kind: "USER",
        isHidden: false,
        text: t(
          `Malipo ya Reservation yameanzishwa (${method}). Kumbukumbu: ${payRes.reference}. Tafadhali kamilisha malipo.`,
          `Reservation payment initiated (${method}). Reference: ${payRes.reference}. Please complete payment.`,
        ),
        at: new Date().toISOString(),
      };
      updateDeal(id, (prev) => ({
        ...prev,
        status: "accepted",
        pendingPayment: {
          orderId: payRes.orderId,
          reference: payRes.reference,
          checkoutUrl: payRes.checkoutUrl,
          amount: fee,
          method,
          startedAt: new Date().toISOString(),
        },
        messages: [...(prev.messages || []), pendingMsg],
      }));

      if (payRes.checkoutUrl) {
        // FIX: popup blocker ikizuia (window.open baada ya await), fungua
        // checkout kwenye dirisha hili hili badala ya kuacha malipo yakwame.
        let opened = null;
        try {
          opened = window.open(payRes.checkoutUrl, "_blank", "noopener,noreferrer");
        } catch {
          /* noop */
        }
        if (!opened) {
          window.location.assign(payRes.checkoutUrl);
          return { ok: false };
        }
      }

      const pollRes = await pollReservationStatusAsync(txId, {
        attempts: 15,
        intervalMs: 4000,
      });

      if (pollRes.ok) {
        finalizeLocalReservation(id, deal, {
          hours,
          fee,
          method,
          expiresAt: pollRes.transaction.reservationExpiresAt || null,
        });
        return { ok: true };
      }
      alert(
        t(
          "Malipo bado hayajathibitishwa. Angalia 'My Transactions' baadaye.",
          "Payment is not yet confirmed. Please check 'My Transactions' shortly.",
        ),
      );
      return { ok: false };
    }

    finalizeLocalReservation(id, deal, {
      hours,
      fee,
      method,
      expiresAt: expiryOf(payRes.transaction),
    });
    return { ok: true };
  };

  return { handleReserveConfirm };
}