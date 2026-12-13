// ============================================================
// RefundsSection.jsx
// ============================================================
import React, { useState, useMemo, useEffect } from "react";
import {
  Loader2,
  CheckCircle2,
  XCircle,
  RefreshCw,
  Search,
  X,
  Wallet,
  Phone,
  Mail,
  CreditCard,
  User as UserIcon,
  ChevronRight,
  Download,
} from "lucide-react";
import { COLORS, formatTZS, timeAgo } from "../shared/constants.js";
import SectionHeader from "../shared/SectionHeader.jsx";
import { useLanguage } from "../../../../context/LanguageContext.jsx";
import { useToast } from "../../../../components/Toast.jsx";
import {
  useRefunds,
  hydrateRefundsFromApi,
  completeRefundAsync,
  failRefundAsync,
} from "../../../../config/refundsStore.js";
import { api } from "../../../../api/client.js";
import UserDrawer from "../shared/UserDrawer.jsx";
import { downloadRefundReceipt } from "./refundReceipt.js";

// ============================================================
// STATUS FILTERS — Not Paid / Paid
// ============================================================
const STATUS_FILTERS = [
  { key: "all", label: { sw: "Zote", en: "All" } },
  { key: "not_paid", label: { sw: "Hazijalipwa", en: "Not Paid" } },
  { key: "paid", label: { sw: "Zimelipwa", en: "Paid" } },
  { key: "failed", label: { sw: "Zimeshindwa", en: "Failed" } },
];

const isListingFee = (r) =>
  String(r?.promotionType || "").toUpperCase() === "LISTING_FEE";

function matchesFilter(status, filterKey) {
  if (filterKey === "all") return true;
  if (filterKey === "not_paid") {
    return status === "PENDING" || status === "PROCESSING";
  }
  if (filterKey === "paid") return status === "COMPLETED";
  if (filterKey === "failed") return status === "FAILED";
  return true;
}

// ============================================================
// STATUS BADGE
// ============================================================
function StatusBadge({ status, lang }) {
  const t = (sw, en) => (lang === "sw" ? sw : en);

  const styles = {
    PENDING: {
      bg: "rgba(254,164,6,0.12)",
      fg: COLORS.goldText,
      label: t("Haijalipwa", "Not Paid"),
    },
    PROCESSING: {
      bg: "rgba(0,98,253,0.12)",
      fg: COLORS.royal,
      label: t("Inaendelea", "Processing"),
    },
    COMPLETED: {
      bg: "rgba(47,109,79,0.12)",
      fg: COLORS.green,
      label: t("Imelipwa", "Paid"),
    },
    FAILED: {
      bg: "rgba(193,80,46,0.12)",
      fg: COLORS.rust,
      label: t("Imeshindwa", "Failed"),
    },
  };

  const s = styles[status] || styles.PENDING;

  return (
    <span
      style={{ background: s.bg, color: s.fg }}
      className="inline-block text-xs font-bold px-2 py-0.5 rounded-full whitespace-nowrap"
    >
      {s.label}
    </span>
  );
}

// ============================================================
// REFUND CARD
// ============================================================
function RefundCard({ refund, lang, onComplete, onFail, onOpen, isBusy }) {
  const t = (sw, en) => (lang === "sw" ? sw : en);

  const isPending =
    refund.status === "PENDING" || refund.status === "PROCESSING";
  const isCompleted = refund.status === "COMPLETED";
  const isFailed = refund.status === "FAILED";

  return (
    <div
      style={{
        borderColor: isCompleted
          ? "rgba(47,109,79,0.3)"
          : isFailed
            ? "rgba(193,80,46,0.3)"
            : COLORS.sandLine,
        background: isCompleted
          ? "rgba(47,109,79,0.03)"
          : isFailed
            ? "rgba(193,80,46,0.03)"
            : "rgb(var(--c-card))",
      }}
      className="rounded-xl border p-3 sm:p-4 w-full min-w-0"
    >
      <button
        type="button"
        onClick={() => onOpen(refund)}
        className="w-full flex items-start gap-3 text-left min-w-0"
      >
        <div
          style={{ background: "rgba(0,98,253,0.1)" }}
          className="w-10 h-10 rounded-lg flex items-center justify-center shrink-0"
        >
          <Wallet size={16} color={COLORS.royal} />
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap mb-1">
            <span
              style={{ background: "rgba(1,25,87,0.08)", color: COLORS.night }}
              className="text-xs font-bold px-2 py-0.5 rounded-full uppercase"
            >
              {isListingFee(refund)
                ? `${t("Ada ya tangazo", "Listing fee")}${
                    refund.listingId ? ` #${refund.listingId}` : ""
                  }`
                : `${refund.promotionType} #${refund.promotionId}`}
            </span>
            <StatusBadge status={refund.status} lang={lang} />
          </div>

          <p className="text-sm font-semibold text-primary truncate">
            {refund.userName || `User #${refund.userId}`}
          </p>

          {refund.userPhone && (
            <p className="text-xs text-secondary mt-0.5 flex items-center gap-1">
              <Phone size={10} />
              {refund.userPhone}
            </p>
          )}

          <p className="text-base font-bold text-primary mt-1">
            {formatTZS(refund.amountPaid)}
          </p>

          {refund.reason && (
            <p className="text-xs text-secondary mt-1 line-clamp-2 break-words">
              {refund.reason}
            </p>
          )}

          <p className="text-xs text-muted mt-1">
            {refund.createdAt ? timeAgo(refund.createdAt, lang) : "—"}
          </p>
        </div>

        <ChevronRight
          size={16}
          className="shrink-0 text-muted mt-1"
        />
      </button>

      {/* Actions */}
      {isPending && (
        <div
          className="flex items-center gap-2 mt-3 pt-3 border-t"
          style={{ borderColor: COLORS.sandLine }}
        >
          <button
            onClick={() => onComplete(refund)}
            disabled={isBusy}
            style={{ background: COLORS.green, color: "white" }}
            className="flex-1 flex items-center justify-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg disabled:opacity-50"
          >
            {isBusy ? (
              <Loader2 size={12} className="animate-spin" />
            ) : (
              <CheckCircle2 size={12} />
            )}
            {t("Nimelipa", "I've Paid")}
          </button>
          <button
            onClick={() => onFail(refund)}
            disabled={isBusy}
            style={{ color: COLORS.rust, borderColor: COLORS.sandLine }}
            className="flex items-center justify-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg border disabled:opacity-50"
          >
            <XCircle size={12} />
            {t("Imeshindwa", "Fail")}
          </button>
        </div>
      )}

      {isCompleted && (
        <div
          className="mt-3 pt-3 border-t text-xs text-center font-semibold"
          style={{ borderColor: COLORS.sandLine, color: COLORS.green }}
        >
          <CheckCircle2 size={14} className="inline mr-1" />
          {t("Rejesho imelipwa", "Refund paid")}
          {refund.completedAt && (
            <span className="text-muted font-normal ml-1">
              · {timeAgo(refund.completedAt, lang)}
            </span>
          )}
          <div className="mt-2">
            <button
              type="button"
              onClick={() => downloadRefundReceipt(refund, lang, formatTZS)}
              style={{ color: COLORS.night, borderColor: COLORS.sandLine }}
              className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg border bg-card hover:bg-page"
            >
              <Download size={12} />
              {t("Pakua Risiti", "Download Receipt")}
            </button>
          </div>
        </div>
      )}

      {isFailed && (
        <div
          className="mt-3 pt-3 border-t text-xs text-center font-semibold"
          style={{ borderColor: COLORS.sandLine, color: COLORS.rust }}
        >
          <XCircle size={14} className="inline mr-1" />
          {t("Rejesho imeshindwa", "Refund failed")}
        </div>
      )}
    </div>
  );
}

// ============================================================
// MAIN
// ============================================================
export default function RefundsSection() {
  const { lang } = useLanguage();
  const toast = useToast();
  const refunds = useRefunds();

  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("not_paid");
  const [busy, setBusy] = useState({});
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [confirmComplete, setConfirmComplete] = useState(null);
  const [confirmFail, setConfirmFail] = useState(null);
  const [selectedRefund, setSelectedRefund] = useState(null);
  // null = fomu imefungwa
  const [feeForm, setFeeForm] = useState(null);
  const [creating, setCreating] = useState(false);

  const t = (sw, en) => (lang === "sw" ? sw : en);

  const loadErrorMessage = (res) =>
    res?.error?.message ||
    t("Imeshindwa kupakua marejesho.", "Failed to load refunds.");

  // Onyesha kosa la kupakua badala ya kunyamaza (ombi linashirikiwa na useRefunds)
  useEffect(() => {
    let alive = true;
    hydrateRefundsFromApi().then((res) => {
      if (alive && !res?.ok) setError(loadErrorMessage(res));
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Filtered ─────────────────────────────────────────────
  const filtered = useMemo(() => {
    let result = refunds;

    result = result.filter((r) => matchesFilter(r.status, statusFilter));

    if (query.trim()) {
      const q = query.toLowerCase();
      result = result.filter(
        (r) =>
          r.userName?.toLowerCase().includes(q) ||
          r.userPhone?.toLowerCase().includes(q) ||
          r.promotionType?.toLowerCase().includes(q) ||
          r.refundReference?.toLowerCase().includes(q) ||
          String(r.promotionId).includes(q) ||
          String(r.listingId ?? "").includes(q)
      );
    }

    return result;
  }, [refunds, statusFilter, query]);

  // ── Counts ───────────────────────────────────────────────
  const counts = useMemo(() => {
    const c = {
      all: refunds.length,
      not_paid: 0,
      paid: 0,
      failed: 0,
    };
    refunds.forEach((r) => {
      if (r.status === "PENDING" || r.status === "PROCESSING") c.not_paid += 1;
      else if (r.status === "COMPLETED") c.paid += 1;
      else if (r.status === "FAILED") c.failed += 1;
    });
    return c;
  }, [refunds]);

  // ── Handlers ─────────────────────────────────────────────
  const handleRefresh = async () => {
    setRefreshing(true);
    setError("");
    const res = await hydrateRefundsFromApi();
    if (!res?.ok) setError(loadErrorMessage(res));
    setRefreshing(false);
  };

  const handleCompleteConfirm = async () => {
    if (!confirmComplete) return;
    const id = confirmComplete.id;
    setBusy((b) => ({ ...b, [id]: "complete" }));
    const res = await completeRefundAsync(id, { adminNote: "" });
    setBusy((b) => {
      const n = { ...b };
      delete n[id];
      return n;
    });
    setConfirmComplete(null);
    setSelectedRefund(null);

    if (res.ok) {
      toast.success(t("Rejesho imelipwa.", "Refund marked as paid."));
    } else {
      setError(
        res.error?.message ||
          t("Imeshindwa kukamilisha rejesho.", "Failed to complete refund.")
      );
    }
  };

  const handleFailConfirm = async () => {
    if (!confirmFail) return;
    const id = confirmFail.id;
    setBusy((b) => ({ ...b, [id]: "fail" }));
    const res = await failRefundAsync(id, { adminNote: "" });
    setBusy((b) => {
      const n = { ...b };
      delete n[id];
      return n;
    });
    setConfirmFail(null);
    setSelectedRefund(null);

    if (res.ok) {
      toast.warning(t("Rejesho imewekwa kama imeshindwa.", "Refund marked as failed."));
    } else {
      setError(
        res.error?.message ||
          t("Imeshindwa kuweka rejesho kama imeshindwa.", "Failed to fail refund.")
      );
    }
  };

  const feeFormValid =
    Number(feeForm?.listingId) > 0 && (feeForm?.reason || "").trim().length >= 5;

  const handleCreateFeeRefund = async (e) => {
    e.preventDefault();
    if (!feeFormValid || creating) return;
    setCreating(true);
    setFeeForm((f) => ({ ...f, error: "" }));
    try {
      await api.post("/payments/refunds/listing-fee/", {
        listing_id: Number(feeForm.listingId),
        reason: feeForm.reason.trim(),
      });
    } catch (err) {
      const detail = err?.data?.error?.detail ?? err?.data?.detail;
      const fallback = t(
        "Imeshindwa kuunda rejesho.",
        "Failed to create the refund."
      );
      // Ujumbe wa backend ni wa Kiswahili
      const message =
        lang === "sw"
          ? (typeof detail === "string" && detail) || err?.message || fallback
          : fallback;
      setFeeForm((f) => ({ ...f, error: message }));
      setCreating(false);
      return;
    }
    setCreating(false);
    setFeeForm(null);
    setStatusFilter("not_paid");
    toast.success(
      t(
        "Rejesho limeundwa. Mlipe mteja, kisha bonyeza \"Nimelipa\".",
        "Refund created. Pay the customer, then click \"I've Paid\"."
      )
    );
    await handleRefresh();
  };

  // ── Render ──────────────────────────────────────────────
  return (
    <div className="w-full max-w-7xl mx-auto min-w-0">
      <SectionHeader
        title={t("Marejesho", "Refunds")}
        subtitle={t(
          "Watumiaji wanaosubiri kurejeshewa pesa. Bofya ili kuona taarifa za malipo.",
          "Users waiting for refunds. Click to view payment details."
        )}
      />

      {error && (
        <div
          style={{ background: "rgba(193,80,46,0.1)", color: COLORS.rust }}
          className="text-xs font-semibold px-3 py-2 rounded-lg mb-4"
        >
          {error}
        </div>
      )}

      {/* Summary + Refresh */}
      <div
        style={{ borderColor: COLORS.sandLine, background: "rgb(var(--c-card))" }}
        className="rounded-xl border p-3 sm:p-4 mb-5 flex items-start gap-3 flex-wrap w-full min-w-0"
      >
        <div
          style={{ background: `${COLORS.night}0D` }}
          className="w-9 h-9 sm:w-10 sm:h-10 rounded-lg flex items-center justify-center shrink-0"
        >
          <Wallet size={16} color={COLORS.night} />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-primary break-words">
            {counts.not_paid} {t("wanaosubiri kulipwa", "waiting to be paid")}
          </p>
          <p className="text-xs text-secondary mt-0.5">
            {t(
              "Bofya rejesho ili kuona taarifa za malipo za mtumiaji.",
              "Click a refund to view the user's payment details."
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setFeeForm({ listingId: "", reason: "", error: "" })}
          style={{ background: COLORS.night, color: COLORS.sand }}
          className="flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg shrink-0"
        >
          <CreditCard size={14} />
          {t("Rudisha Ada ya Tangazo", "Refund Listing Fee")}
        </button>
        <button
          onClick={handleRefresh}
          disabled={refreshing}
          style={{ borderColor: COLORS.sandLine, color: "var(--text-primary)" }}
          className="flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg border bg-card hover:bg-page disabled:opacity-50 shrink-0"
        >
          <RefreshCw size={14} className={refreshing ? "animate-spin" : ""} />
          <span className="hidden sm:inline">
            {refreshing ? t("Inasasisha...", "Refreshing...") : t("Sasisha", "Refresh")}
          </span>
        </button>
      </div>

      {/* Search + Filter */}
      <div className="flex flex-col sm:flex-row gap-2 mb-4">
        <div className="relative flex-1 min-w-0">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("Tafuta kwa jina, simu, au promotion...", "Search by name, phone, or promotion...")}
            className="smk-inline-search w-full rounded-lg border border-hairline bg-card pl-3 pr-16 py-2 text-xs outline-none focus:outline-none focus-visible:outline-none"
            style={{ WebkitAppearance: "none" }}
          />
          {query && (
            <button
              onClick={() => setQuery("")}
              className="absolute right-9 top-1/2 -translate-y-1/2 text-muted hover:text-secondary"
            >
              <X size={14} />
            </button>
          )}
          <Search size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted" />
        </div>
        <div className="flex gap-1.5 overflow-x-auto pb-1 sm:pb-0 shrink-0">
          {STATUS_FILTERS.map((tab) => {
            const isActive = statusFilter === tab.key;
            return (
              <button
                key={tab.key}
                onClick={() => setStatusFilter(tab.key)}
                style={{
                  background: isActive ? COLORS.night : "rgb(var(--c-card))",
                  color: isActive ? COLORS.sand : "var(--text-primary)",
                  borderColor: COLORS.sandLine,
                }}
                className="text-xs font-semibold px-3 py-2 rounded-full border whitespace-nowrap shrink-0"
              >
                {tab.label[lang] || tab.label.sw}
                {counts[tab.key] > 0 ? ` (${counts[tab.key]})` : ""}
              </button>
            );
          })}
        </div>
      </div>

      {/* List */}
      {filtered.length === 0 ? (
        <div
          style={{ borderColor: COLORS.sandLine, background: "rgb(var(--c-card))" }}
          className="rounded-2xl border-2 border-dashed p-8 sm:p-10 text-center w-full"
        >
          <Wallet size={40} className="mx-auto text-muted mb-3" />
          <h3 className="font-semibold text-primary mb-1">
            {query || statusFilter !== "all"
              ? t("Hakuna matokeo", "No results")
              : t("Hakuna Marejesho", "No refunds")}
          </h3>
          <p className="text-sm text-secondary">
            {query || statusFilter !== "all"
              ? t(
                  "Jaribu kubadilisha vichujio au utafutaji.",
                  "Try changing filters or search."
                )
              : t(
                  "Marejesho yataonekana hapa kama matangazo yakifutwa.",
                  "Refunds will appear here when promotions are cancelled."
                )}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {filtered.map((refund) => (
            <RefundCard
              key={refund.id}
              refund={refund}
              lang={lang}
              isBusy={!!busy[refund.id]}
              onComplete={(r) => setConfirmComplete(r)}
              onFail={(r) => setConfirmFail(r)}
              onOpen={(r) => setSelectedRefund(r)}
            />
          ))}
        </div>
      )}

      {/* ── UserDrawer (refund mode) ────────────────────── */}
      {selectedRefund && (
        <UserDrawer
          user={{ id: selectedRefund.userId, name: selectedRefund.userName }}
          lang={lang}
          refund={selectedRefund}
          onComplete={() => setConfirmComplete(selectedRefund)}
          onFail={() => setConfirmFail(selectedRefund)}
          onClose={() => setSelectedRefund(null)}
        />
      )}

      {/* Fomu ya rejesho la ada ya tangazo */}
      {feeForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <form
            onSubmit={handleCreateFeeRefund}
            className="bg-card rounded-2xl max-w-sm w-full p-6 flex flex-col gap-3"
          >
            <h3 className="text-lg font-bold text-primary text-center">
              {t("Rudisha Ada ya Tangazo", "Refund Listing Fee")}
            </h3>
            <p className="text-xs text-secondary text-center">
              {t(
                "Hii inaunda rekodi ya rejesho tu. Pesa unamtumia mteja mwenyewe.",
                "This only creates a refund record. You send the money yourself."
              )}
            </p>
            <label className="flex flex-col gap-1 text-xs font-semibold text-primary">
              {t("Namba ya tangazo (ID)", "Listing ID")}
              <input
                type="number"
                min="1"
                value={feeForm.listingId}
                onChange={(e) => setFeeForm((f) => ({ ...f, listingId: e.target.value }))}
                className="rounded-lg border border-hairline bg-card px-3 py-2 text-sm font-normal outline-none"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold text-primary">
              {t("Sababu (herufi 5+)", "Reason (5+ characters)")}
              <textarea
                rows={3}
                value={feeForm.reason}
                onChange={(e) => setFeeForm((f) => ({ ...f, reason: e.target.value }))}
                className="rounded-lg border border-hairline bg-card px-3 py-2 text-sm font-normal outline-none resize-none"
              />
            </label>
            {feeForm.error && (
              <p className="text-xs font-semibold" style={{ color: COLORS.rust }}>
                {feeForm.error}
              </p>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setFeeForm(null)}
                disabled={creating}
                className="flex-1 py-2.5 border border-hairline rounded-lg text-sm font-semibold text-secondary disabled:opacity-50"
              >
                {t("Ghairi", "Cancel")}
              </button>
              <button
                type="submit"
                disabled={!feeFormValid || creating}
                style={{ background: COLORS.night, color: COLORS.sand }}
                className="flex-1 py-2.5 rounded-lg text-sm font-semibold disabled:opacity-60 flex items-center justify-center gap-1.5"
              >
                {creating && <Loader2 size={14} className="animate-spin" />}
                {t("Unda Rejesho", "Create Refund")}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Complete Confirm Modal */}
      {confirmComplete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="bg-card rounded-2xl max-w-sm w-full p-6">
            <div className="text-center mb-5">
              <div
                style={{ background: `${COLORS.green}15` }}
                className="w-14 h-14 rounded-full flex items-center justify-center mx-auto mb-3"
              >
                <CheckCircle2 size={26} color={COLORS.green} />
              </div>
              <h3 className="text-lg font-bold text-primary">
                {t("Nimelipa Rejesho?", "I've Paid the Refund?")}
              </h3>
              <p className="text-sm text-secondary mt-2">
                {formatTZS(confirmComplete.amountPaid)} — {confirmComplete.userName}
              </p>
              <p className="text-xs text-muted mt-2">
                {t(
                  "Hii itaweka rejesho kama imelipwa. Mtumiaji atapata taarifa.",
                  "This will mark the refund as paid. The user will be notified."
                )}
              </p>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => setConfirmComplete(null)}
                disabled={!!busy[confirmComplete.id]}
                className="flex-1 py-2.5 border border-hairline rounded-lg text-sm font-semibold text-secondary disabled:opacity-50"
              >
                {t("Ghairi", "Cancel")}
              </button>
              <button
                onClick={handleCompleteConfirm}
                disabled={!!busy[confirmComplete.id]}
                style={{ background: COLORS.green, color: "white" }}
                className="flex-1 py-2.5 rounded-lg text-sm font-semibold disabled:opacity-60 flex items-center justify-center gap-1.5"
              >
                {busy[confirmComplete.id] ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <CheckCircle2 size={14} />
                )}
                {t("Ndio, Nimelipa", "Yes, I've Paid")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Fail Confirm Modal */}
      {confirmFail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="bg-card rounded-2xl max-w-sm w-full p-6">
            <div className="text-center mb-5">
              <div
                style={{ background: `${COLORS.rust}15` }}
                className="w-14 h-14 rounded-full flex items-center justify-center mx-auto mb-3"
              >
                <XCircle size={26} color={COLORS.rust} />
              </div>
              <h3 className="text-lg font-bold text-primary">
                {t("Weka Rejesho kama Imeshindwa?", "Mark Refund as Failed?")}
              </h3>
              <p className="text-sm text-secondary mt-2">
                {formatTZS(confirmFail.amountPaid)} — {confirmFail.userName}
              </p>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => setConfirmFail(null)}
                disabled={!!busy[confirmFail.id]}
                className="flex-1 py-2.5 border border-hairline rounded-lg text-sm font-semibold text-secondary disabled:opacity-50"
              >
                {t("Ghairi", "Cancel")}
              </button>
              <button
                onClick={handleFailConfirm}
                disabled={!!busy[confirmFail.id]}
                style={{ background: COLORS.rust, color: "white" }}
                className="flex-1 py-2.5 rounded-lg text-sm font-semibold disabled:opacity-60 flex items-center justify-center gap-1.5"
              >
                {busy[confirmFail.id] ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <XCircle size={14} />
                )}
                {t("Weka Imeshindwa", "Mark Failed")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}