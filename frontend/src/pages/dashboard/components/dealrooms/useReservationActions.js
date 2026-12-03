// ============================================================
// useReservationActions.js
// FIX: kinga za ziada wakati wa kuunda transaction na kureserve
//      (hasa free mode) — epuka "Failed to create transaction"
//      bila maelezo ya kina.
// ============================================================
import {
  TX_STATUS,
  createReservationAsync,
  payReservationAsync,
  pollReservationStatusAsync,
} from "../../../../config/transactionsStore.js";
import { fetchDealDetailAsync } from "../../../../config/dealsStore.js";
import { dealsApi } from "../../../../api/deals.js";
import { callApiOrFallback } from "./apiHelpers.js";
import { isBankMethod, isMobileMoneyMethod } from "./paymentInputHelpers.js";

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

  // ── MPYA: jaribu kupata txId kwa njia kadhaa ──
  const resolveTxId = async (deal, id) => {
    // 1. Kutoka deal yenyewe
    if (deal?.transactionId) return deal.transactionId;
    // 2. Kutoka state ya transactionIds
    if (transactionIds?.[id]) return transactionIds[id];
    // 3. Unda mpya kwa ensureTransactionId
    try {
      const created = await ensureTransactionId(deal);
      if (created) return created;
    } catch (err) {
      console.warn("[reserve] ensureTransactionId failed:", err);
    }
    // 4. Jaribu fetch detail moja kwa moja kutoka API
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

    // ── FIX: tumia resolveTxId iliyoboreshwa ──
    const txId = await resolveTxId(deal, id);

    if (!txId) {
      alert(
        t(
          "Imeshindwa kuunda transaction. Tafadhali refresh ukurasa kisha jaribu tena.",
          "Failed to create transaction. Please refresh the page and try again.",
        ),
      );
      return { ok: false };
    }

    // ── Credits path (haibadiliki) ──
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
      // FIX: onyesha error halisi kutoka backend kama ipo
      const msg =
        reserveRes.error?.data?.detail ||
        reserveRes.error?.data?.error?.message ||
        reserveRes.error?.message ||
        t(
          "Imeshindwa kuweka reservation. Jaribu tena.",
          "Failed to create reservation. Please try again.",
        );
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
    // moja kwa moja kwa paymentReference "free" (baadhi ya backend
    // zinahitaji hivi ili kukamilisha reservation bure)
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
        // Endelea na flow ya kawaida chini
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