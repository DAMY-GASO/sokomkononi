// ============================================================
// useDealHelpers.js
//
// FIX:
//  - ensureTransactionId ina kinga: haitaiti createTransactionAsync
//    kama deal.status haipo kwenye RESERVABLE_STATUSES. Hii inazuia
//    POST /api/transactions/ 400 ("Transaction inaweza kuundwa tu
//    baada ya Deal Room kukubaliana bei.").
//  - resolveTxId inajaribu dealsApi.detail kwanza kabla ya kuunda.
//  - Error halisi kutoka backend inaonyeshwa kwenye console.
// ============================================================
import { callApiOrFallback } from "./apiHelpers.js";
import { createTransactionAsync } from "../../../../config/transactionsStore.js";
import { dealsApi } from "../../../../api/deals.js";
import {
  fetchDealDetailAsync,
  updateDeal as updateDealInStore,
} from "../../../../config/dealsStore.js";
import { mergeServerDeal } from "./messageHelpers.js";

// Hali ambazo transaction inaweza kuundwa / reservation inaruhusiwa.
// Backend inakataa kuunda transaction kama deal bado haijakubaliana bei.
const RESERVABLE_STATUSES = [
  "accepted",
  "reserved",
  "awaiting_final_payment",
  "payment_proof_submitted",
  "completed",
];

export function useDealHelpers({
  deals,
  setOfflineMode,
  setTransactionIds,
  transactionIds,
  updateDeal,
}) {
  // Tafuta transaction id bila kuunda mpya. Seller mara nyingi hana
  // `transactionId` kwenye deal iliyohifadhiwa, kwa hiyo tunaiuliza seva.
  const resolveTxId = async (deal) => {
    let txId = transactionIds[deal.id] || deal.transactionId;
    if (txId) return txId;
    const roomId = deal.dealRoomId || deal.id;
    const remember = (v) => {
      if (!v) return null;
      setTransactionIds((prev) => ({ ...prev, [deal.id]: v }));
      updateDeal(deal.id, { transactionId: v });
      return v;
    };
    // 1. Jaribu dealsApi.detail kwanza (bila kuunda)
    try {
      const d = await dealsApi.detail(roomId);
      const t =
        d?.transaction_id ??
        d?.transaction?.id ??
        (typeof d?.transaction === "number" ||
        typeof d?.transaction === "string"
          ? d.transaction
          : null);
      if (remember(t)) return t;
    } catch {
      /* noop */
    }
    // 2. Jaribu paymentProof kama ina transaction id
    try {
      if (typeof dealsApi.paymentProof === "function") {
        const pp = await dealsApi.paymentProof(roomId);
        if (remember(pp?.id)) return pp.id;
      }
    } catch {
      /* noop */
    }
    return null;
  };

  const ensureTransactionId = async (deal) => {
    let txId = transactionIds[deal.id] || deal.transactionId;
    if (txId) return txId;

    // ── FIX: kinga — usiite createTransactionAsync kama deal bado
    // haijakubaliana bei. Backend inarudisha 400:
    // "Transaction inaweza kuundwa tu baada ya Deal Room kukubaliana bei."
    if (!RESERVABLE_STATUSES.includes(deal.status)) {
      console.warn(
        "[ensureTransactionId] deal.status =",
        deal.status,
        "— transaction haiwezi kuundwa bado. Kubaliana bei kwanza.",
      );
      return null;
    }

    const res = await callApiOrFallback(() =>
      createTransactionAsync(deal.dealRoomId || deal.id),
    );
    if (res.offline) {
      setOfflineMode(true);
      return null;
    }

    if (!res.ok) {
      const errMsg = String(
        res.error?.message || res.error?.data?.detail || "",
      );
      const isAlreadyCreated =
        errMsg.toLowerCase().includes("tayari imeundwa") ||
        errMsg.toLowerCase().includes("already") ||
        res.error?.status === 400;

      if (isAlreadyCreated) {
        try {
          const detailRes = await dealsApi.detail(deal.dealRoomId || deal.id);
          const existingTxId =
            detailRes?.transaction_id ?? detailRes?.transaction?.id;
          if (existingTxId) {
            setTransactionIds((prev) => ({
              ...prev,
              [deal.id]: existingTxId,
            }));
            updateDeal(deal.id, { transactionId: existingTxId });
            return existingTxId;
          }
        } catch {
          /* noop */
        }
      }
      // Onyesha error halisi kutoka backend kwa debugging
      console.error("[ensureTransactionId] createTransaction failed:", {
        status: res.error?.status,
        data: res.error?.data,
        message: res.error?.message,
      });
      return null;
    }

    txId = res.transaction?.id;
    if (txId) {
      setTransactionIds((prev) => ({ ...prev, [deal.id]: txId }));
    }
    return txId;
  };

  // Vuta ujumbe wa mfumo (SYSTEM) kutoka seva baada ya hatua kubadilika
  const refreshDeal = async (id) => {
    const d = deals.find((x) => String(x.id) === String(id));
    if (!d) return;
    try {
      const res = await fetchDealDetailAsync(d.dealRoomId || d.id);
      if (res?.ok && res.deal) {
        updateDealInStore(id, (prev) => mergeServerDeal(prev, res.deal));
      }
    } catch {
      /* noop */
    }
  };

  return { resolveTxId, ensureTransactionId, refreshDeal };
}