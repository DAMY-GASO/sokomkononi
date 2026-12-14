import React, { useState } from "react";
import { Clock, Check, X, Loader2 } from "lucide-react";
import { COLORS, formatTZS } from "./shared";
import { cancelPendingPurchase } from "../../../api/purchaseStatus.js";
import { useLanguage } from "../../../context/LanguageContext.jsx";
import { useConfirm } from "../../../components/ConfirmDialog.jsx";

export default function PendingPurchasePanel({
  module,           // "boosting" | "banners" | "leading"
  pending,          // { id, package_name, amount, created_at, ... }
  onComplete,       // callback ya kukamilisha malipo
  onCancelled,      // callback baada ya kufuta
}) {
  const { lang } = useLanguage();
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const t = (sw, en) => (lang === "sw" ? sw : en);

  // Tarehe isiyo halali isionyeshe "Invalid Date"
  const startedAt = (() => {
    if (!pending?.created_at) return null;
    const d = new Date(pending.created_at);
    return Number.isNaN(d.getTime()) ? null : d;
  })();

  const labels = {
    boosting: t("Boost", "Boost"),
    banners: t("Tangazo", "Banner"),
    leading: t("Leading", "Leading"),
  };

  const handleCancel = async () => {
    const ok = await confirm({
      title: t("Futa ombi?", "Cancel request?"),
      description: t(
        `Una uhakika unataka kufuta ${labels[module]} iliyosubiri malipo?`,
        `Are you sure you want to cancel the pending ${labels[module]}?`
      ),
      confirmLabel: t("Futa ombi", "Cancel request"),
      cancelLabel: t("Rudi", "Back"),
      danger: true,
    });
    if (!ok) return;

    setBusy(true);
    setError("");
    try {
      await cancelPendingPurchase(module, pending.id);
      onCancelled?.();
    } catch (err) {
      // Makosa ya validation yanakuja kama { field: ["ujumbe"] }, si `detail`.
      // Onyesha ujumbe halisi wa seva badala ya ujumbe wa jumla.
      const d = err?.data;
      let serverMsg = d?.detail || "";
      if (!serverMsg && d && typeof d === "object") {
        for (const v of Object.values(d)) {
          const m = Array.isArray(v) ? v[0] : v;
          if (typeof m === "string" && m) {
            serverMsg = m;
            break;
          }
        }
      }
      setError(
        serverMsg ||
          err?.message ||
          t("Imeshindwa kufuta. Jaribu tena.", "Failed to cancel. Try again.")
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="rounded-xl border px-4 py-3 mb-4"
      style={{ background: "rgba(254,164,6,0.1)", borderColor: COLORS.gold }}
    >
      <div className="flex items-center gap-2 mb-2">
        <Clock size={16} color={COLORS.goldText} />
        <span className="font-semibold text-sm" style={{ color: COLORS.goldText }}>
          {t(
            `Una ${labels[module]} inayosubiri malipo`,
            `You have a pending ${labels[module]}`
          )}
        </span>
      </div>
      <p className="text-secondary text-sm mb-3">
        {startedAt &&
          t(
            `Ilianzishwa ${startedAt.toLocaleString("sw-TZ")}`,
            `Started ${startedAt.toLocaleString("en-US")}`
          )}
        {Number(pending.amount) > 0 &&
          `${startedAt ? " · " : ""}${formatTZS(pending.amount)}`}
      </p>

      {error && (
        <p style={{ color: COLORS.rust }} className="text-sm mb-2">{error}</p>
      )}

      <div className="flex gap-2">
        <button
          onClick={() => onComplete?.(pending)}
          disabled={busy}
          style={{ background: COLORS.gold, color: COLORS.night }}
          className="flex-1 flex items-center justify-center gap-1.5 text-sm font-semibold px-3 py-2 rounded-lg disabled:opacity-50"
        >
          <Check size={14} />
          {t("Kamilisha Malipo", "Complete Payment")}
        </button>
        <button
          onClick={handleCancel}
          disabled={busy}
          style={{ borderColor: COLORS.rust, color: COLORS.rust }}
          className="flex-1 flex items-center justify-center gap-1.5 text-sm font-semibold px-3 py-2 rounded-lg border disabled:opacity-50"
        >
          {busy ? <Loader2 size={14} className="animate-spin" /> : <X size={14} />}
          {t("Futa", "Cancel")}
        </button>
      </div>
    </div>
  );
}