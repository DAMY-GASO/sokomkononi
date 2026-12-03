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

// Hali ambazo reservation inaruhusiwa
const RESERVABLE_STATUSES = [
  "accepted",
  "reserved",
  "awaiting_final_payment",
  "payment_proof_submitted",
  "completed",
];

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

    // ── Credits path ──
    if (method === "credits") {
      try {
        const payRes = await callApiOrFallback(() =>
          payReservationAsync(txId, { paymentReference: "credits" }),
        );
        if (!payRes.offline && !payRes.ok) {
          alert(
            payRes.error?.message ||
              t("Imeshindwa kutumia credit.", "Failed to use credit."),
          );
          return { ok: false };
        }
        const expiresAt =
          payRes.transaction?.reservationExpiresAt ||
          new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
        finalizeLocalReservation(id, deal, {
          hours,
          fee: 0,
          method: "credits",
          expiresAt,
        });
        return { ok: true };
      } catch (err) {
        alert(
          err?.message || t("Imeshindwa kutumia credit.", "Failed to use credit."),
        );
        return { ok: false };
      }
    }

    // ── Free mode / paid path ──
    const reserveRes = await callApiOrFallback(() =>
      createReservationAsync(txId, hours),
    );

    if (reserveRes.offline) {
      alert(
        t(
          "Backend haipatikani. Jaribu tena baadaye.",
          "Backend unavailable. Try again later.",
        ),
      );
      return { ok: false };
    }

    if (!reserveRes.ok) {
      const msg =
        reserveRes.error?.data?.detail ||
        reserveRes.error?.data?.error?.message ||
        reserveRes.error?.response?.data?.detail ||
        reserveRes.error?.message ||
        t(
          "Imeshindwa kuweka reservation. Jaribu tena.",
          "Failed to create reservation. Please try again.",
        );
      console.error("[reserve] createReservation failed:", reserveRes.error);
      alert(msg);
      return { ok: false };
    }

    const activatedStatus = reserveRes.transaction?.status;
    if (activatedStatus === TX_STATUS.RESERVED_PAID) {
      const expiresAt =
        reserveRes.transaction.reservationExpiresAt ||
        new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
      finalizeLocalReservation(id, deal, {
        hours,
        fee: 0,
        method: "free",
        expiresAt,
      });
      return { ok: true };
    }

    // ── Free mode fallback: kama method ni "free", jaribu payReservation ──
    if (method === "free" || fee === 0) {
      try {
        const payFreeRes = await callApiOrFallback(() =>
          payReservationAsync(txId, { paymentReference: "free" }),
        );
        if (!payFreeRes.offline && !payFreeRes.ok) {
          const msg =
            payFreeRes.error?.data?.detail ||
            payFreeRes.error?.data?.error?.message ||
            payFreeRes.error?.message ||
            t(
              "Imeshindwa kukamilisha reservation bure.",
              "Failed to complete free reservation.",
            );
          alert(msg);
          return { ok: false };
        }
        const activatedFree =
          payFreeRes.transaction?.status === TX_STATUS.RESERVED_PAID;
        if (activatedFree || payFreeRes.ok) {
          const expiresAt =
            payFreeRes.transaction?.reservationExpiresAt ||
            new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
          finalizeLocalReservation(id, deal, {
            hours,
            fee: 0,
            method: "free",
            expiresAt,
          });
          return { ok: true };
        }
      } catch (err) {
        console.warn("[reserve] free fallback failed:", err);
      }
    }

    // ── Paid mode (mobile/bank) ──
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

    if (!payRes.offline && !payRes.ok) {
      const msg =
        payRes.error?.data?.detail ||
        payRes.error?.data?.error?.message ||
        payRes.error?.message ||
        t(
          "Imeshindwa kulipa reservation.",
          "Failed to pay reservation.",
        );
      alert(msg);
      return { ok: false };
    }

    if (payRes.pending) {
      updateDeal(id, {
        status: "accepted",
        pendingPayment: {
          orderId: payRes.orderId,
          reference: payRes.reference,
          checkoutUrl: payRes.checkoutUrl,
          amount: fee,
          method,
        },
        messages: [
          ...deal.messages,
          {
            id: `m_${Date.now()}`,
            sender: "me",
            kind: "USER",
            isHidden: false,
            text: t(
              `Malipo ya Reservation yameanzishwa (${method}). Kumbukumbu: ${payRes.reference}. Tafadhali kamilisha malipo.`,
              `Reservation payment initiated (${method}). Reference: ${payRes.reference}. Please complete payment.`,
            ),
            at: new Date().toISOString(),
          },
        ],
      });

      if (payRes.checkoutUrl) {
        try {
          window.open(payRes.checkoutUrl, "_blank", "noopener,noreferrer");
        } catch {
          /* noop */
        }
      }

      const pollRes = await pollReservationStatusAsync(txId, {
        attempts: 15,
        intervalMs: 4000,
      });

      if (pollRes.ok) {
        const expiresAt = pollRes.transaction.reservationExpiresAt || null;
        finalizeLocalReservation(id, deal, {
          hours,
          fee,
          method,
          expiresAt,
        });
        return { ok: true };
      } else {
        alert(
          t(
            "Malipo bado hayajathibitishwa. Angalia 'My Transactions' baadaye.",
            "Payment is not yet confirmed. Please check 'My Transactions' shortly.",
          ),
        );
        return { ok: false };
      }
    }

    const expiresAt =
      payRes.transaction?.reservationExpiresAt ||
      new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
    finalizeLocalReservation(id, deal, {
      hours,
      fee,
      method,
      expiresAt,
    });
    return { ok: true };
  };

  return { handleReserveConfirm };
}