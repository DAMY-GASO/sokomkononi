import { callApiOrFallback } from "./apiHelpers.js";
import {
  cancelTransactionAsync,
  submitDecisionAsync,
} from "../../../../config/transactionsStore.js";
import { dealsApi } from "../../../../api/deals.js";

export function useInspectionActions({
  deals,
  lang,
  refreshDeal,
  setTransactionIds,
  transactionIds,
  updateDeal,
}) {
  const handleInspectionResolve = async (id, outcome, note) => {
    const deal = deals.find((d) => d.id === id);
    if (!deal) return;

    if (deal.adminLocked) {
      alert(
        lang === "sw"
          ? "Room imesimamishwa — huwezi kuchukua hatua."
          : "Room is suspended — you cannot take action.",
      );
      return;
    }

    let txId = transactionIds[id] || deal.transactionId;

    if (!txId) {
      try {
        const detailRes = await dealsApi.detail(deal.dealRoomId || deal.id);
        txId = detailRes?.transaction_id ?? detailRes?.transaction?.id;
        if (txId) {
          setTransactionIds((prev) => ({ ...prev, [id]: txId }));
          updateDeal(id, { transactionId: txId });
        }
      } catch {
        /* noop */
      }
    }

    if (!txId) {
      alert(
        lang === "sw"
          ? "Transaction haipatikani kwa deal hii."
          : "Transaction not found for this deal.",
      );
      return;
    }

    let apiRes;
    if (outcome === "READY_FOR_FINAL_PAYMENT") {
      apiRes = await callApiOrFallback(() =>
        submitDecisionAsync(txId, {
          buyerDecision: "ACCEPT",
          buyerDecisionNote: note || "",
        }),
      );
    } else if (outcome === "REQUEST_NEGOTIATION") {
      apiRes = await callApiOrFallback(() =>
        submitDecisionAsync(txId, {
          buyerDecision: "REQUEST_NEGOTIATION",
          buyerDecisionNote: note || "",
        }),
      );
    } else if (outcome === "NOT_AS_DESCRIBED") {
      apiRes = await callApiOrFallback(() =>
        submitDecisionAsync(txId, {
          buyerDecision: "REJECT",
          buyerDecisionNote: note || "",
        }),
      );
    } else if (outcome === "CANCEL") {
      apiRes = await callApiOrFallback(() =>
        cancelTransactionAsync(txId, note || ""),
      );
    }

    if (!apiRes) return;
    // FIX: offline (404/501) si mafanikio — usibadilishe hali ya deal bila seva.
    if (!apiRes.ok) {
      alert(
        apiRes.offline
          ? lang === "sw"
            ? "Backend haipatikani. Jaribu tena baadaye."
            : "Backend unavailable. Try again later."
          : apiRes.error?.message ||
              (lang === "sw" ? "Imeshindwa kusasisha." : "Failed to update."),
      );
      return;
    }


    if (outcome === "READY_FOR_FINAL_PAYMENT") {
      updateDeal(id, {
        status: "awaiting_final_payment",
      });
    } else if (outcome === "REQUEST_NEGOTIATION") {
      updateDeal(id, {
        status: "disputed",
        disputeNote: note,
      });
    } else if (outcome === "NOT_AS_DESCRIBED") {
      updateDeal(id, {
        status: "disputed",
        disputeNote: note,
      });
    } else if (outcome === "CANCEL") {
      updateDeal(id, {
        status: "cancelled",
        cancelNote: note,
      });
    }
    await refreshDeal(id);
  };

  return { handleInspectionResolve };
}
