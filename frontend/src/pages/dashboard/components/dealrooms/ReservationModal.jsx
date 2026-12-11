// ============================================================
// ReservationModal.jsx
// FIX: wakati jukwaa lipo free mode (isFeeDisabled === true),
//      mtumiaji anaweza kureserve bure bila kutegemea tiers.
//      Tiers zinatumika tu wakati fees zimewashwa.
// ============================================================
import React, { useEffect, useState } from "react";
import { COLORS, formatTZS } from "../shared";
import { Loader2, ShieldCheck, X } from "lucide-react";
import { PAYMENT_METHODS, formatHours } from "./dealStatus.js";
import {
  calcReservationFee,
  hydrateReservationFromApi,
  useActiveReservationTiers,
  useReservationSettings,
} from "../../../../config/feePolicy.js";
import { checkCredit } from "../../../../config/userCreditsStore.js";
import {
  cleanPhoneInput,
  isBankMethod,
  isMobileMoneyMethod,
} from "./paymentInputHelpers.js";
import { FREE_RESERVATION_HOURS } from "./reservationHelpers.js";

// ============================================================
// RESERVATION MODAL
// ============================================================
export default function ReservationModal({
  open,
  onClose,
  deal,
  lang,
  user,
  onConfirm,
}) {
  const [step, setStep] = useState("choose");
  const [selectedHours, setSelectedHours] = useState(null);
  const [method, setMethod] = useState(PAYMENT_METHODS[0]);
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState("");
  const [paymentMode, setPaymentMode] = useState("flat");

  const [phone, setPhone] = useState(user?.phone || "");

  const settings = useReservationSettings();
  const tiers = useActiveReservationTiers();
  const isFeeDisabled = settings?.is_enabled === false;
  // FIX: is_enabled = null => haijulikani (bado inapakia au imeshindwa).
  // Awali ilichukuliwa kama "ada imewashwa" huku calcReservationFee ikirudisha 0.
  const feeUnknown = settings?.is_enabled == null;

  const t = (sw, en) => (lang === "sw" ? sw : en);

  useEffect(() => {
    if (open && feeUnknown) {
      Promise.resolve(hydrateReservationFromApi.forceRefresh?.()).catch(
        () => {}
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, feeUnknown]);

  useEffect(() => {
    if (!open) {
      setStep("choose");
      setError("");
      return;
    }
    // Wakati fees zimewashwa, chagua tier ya kwanza kama default
    if (!isFeeDisabled && selectedHours == null && tiers.length > 0) {
      setSelectedHours(tiers[0].hours);
    }
  }, [open, tiers, selectedHours, isFeeDisabled]);

  const selectedTier = tiers.find((t) => t.hours === selectedHours);
  // Free mode: tumia tier iliyochaguliwa au fallback hours
  // FIX: muda mmoja wa bure kwa njia zote (modal na banner).
  const hours = isFeeDisabled
    ? FREE_RESERVATION_HOURS
    : selectedTier?.hours ?? 0;
  const fee = isFeeDisabled ? 0 : calcReservationFee(hours);

  // FIX: validSelection inaruhusu free mode hata bila tiers
  const validSelection = feeUnknown ? false : isFeeDisabled ? true : !!selectedTier;

  const creditInfo = checkCredit(user?.id, "reservation");
  const hasCredit = creditInfo.hasCredit && !isFeeDisabled;
  const reservationCreditRemaining = creditInfo.remaining || 0;
  // FIX: credit ikiisha, usibaki kwenye "credit" mode (njia za malipo
  // zingefichwa na kitufe kingebaki "Tumia Credit").
  const mode = hasCredit ? paymentMode : "flat";

  const handlePay = async () => {
    if (!validSelection) return;

    if (isFeeDisabled && mode !== "credit") {
      setPaying(true);
      try {
        await onConfirm({
          hours,
          fee: 0,
          method: "free",
          phone: null,
          cardNumber: null,
        });
      } finally {
        setPaying(false);
      }
      return;
    }

    if (mode === "credit") {
      setPaying(true);
      setError("");
      try {
        await onConfirm({
          hours,
          fee: 0,
          method: "credits",
          phone: null,
          cardNumber: null,
        });
      } finally {
        setPaying(false);
      }
      return;
    }

    if (isMobileMoneyMethod(method)) {
      const cleanPhone = String(phone || "").replace(/\D/g, "");
      if (cleanPhone.length < 9) {
        setError(
          t(
            "Tafadhali ingiza namba ya simu sahihi (mfano 0712345678).",
            "Please enter a valid phone number (e.g. 0712345678)."
          )
        );
        return;
      }
    }

    setPaying(true);
    setError("");
    try {
      await onConfirm({
        hours,
        fee,
        method,
        phone: isMobileMoneyMethod(method) ? phone.trim() : null,
        cardNumber: null, // kadi inakusanywa kwenye ukurasa salama wa FimiPay
      });
    } finally {
      setPaying(false);
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60">
      <div className="bg-card rounded-2xl max-w-md w-full max-h-[90vh] overflow-y-auto shadow-2xl">
        <div
          className="flex items-center justify-between px-5 pt-5 pb-3 border-b"
          style={{ borderColor: COLORS.sandLine }}
        >
          <div className="flex items-center gap-2">
            <div
              className="w-9 h-9 rounded-full flex items-center justify-center"
              style={{ background: COLORS.green }}
            >
              <ShieldCheck size={16} color="white" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-primary">
                {t("Hifadhi Mali Hii", "Reserve This Property")}
              </h3>
              <p className="text-xs text-secondary">Reservation</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-muted hover:text-secondary p-1"
          >
            <X size={18} />
          </button>
        </div>

        <div
          className="px-5 py-3 border-b"
          style={{ borderColor: COLORS.sandLine, background: COLORS.sand }}
        >
          <p className="text-xs font-semibold text-secondary uppercase mb-1">
            {t("Mali", "Property")}
          </p>
          <p className="text-sm font-semibold text-primary line-clamp-2">
            {deal.listingTitle}
          </p>
          <p className="text-xs text-secondary mt-0.5">
            {deal.location || ""}
          </p>
          <p className="text-xs text-secondary mt-1">
            {t("Bei Mliyokubaliana:", "Agreed Price:")}{" "}
            <span className="font-semibold" style={{ color: COLORS.rust }}>
              {formatTZS(deal.currentOffer || deal.askingPrice)}
            </span>
          </p>
        </div>

        <div className="px-5 py-4">
          {feeUnknown ? (
            <div className="text-center py-4">
              <p className="text-sm text-muted mb-3">
                {t(
                  "Inapakia mipangilio ya reservation...",
                  "Loading reservation settings..."
                )}
              </p>
              <button
                onClick={() =>
                  Promise.resolve(
                    hydrateReservationFromApi.forceRefresh?.()
                  ).catch(() => {})
                }
                className="text-xs font-semibold underline text-secondary"
              >
                {t("Jaribu tena", "Try again")}
              </button>
            </div>
          ) : /* ── FREE MODE: onyesha tu ujumbe na hakuna form ya malipo ── */ isFeeDisabled ? (
            <>
              <div
                className="rounded-xl border p-3 mb-3 text-center"
                style={{
                  borderColor: COLORS.sandLine,
                  background: "rgba(47,109,79,0.06)",
                }}
              >
                <p className="text-xs text-secondary mb-1">
                  {t("Reservation ni BURE kwa sasa.", "Reservation is FREE right now.")}
                </p>
                <p
                  className="text-lg font-bold"
                  style={{ color: COLORS.green }}
                >
                  {lang === "sw" ? "BURE" : "FREE"}
                </p>
                <p className="text-xs text-muted mt-1">
                  {formatHours(hours, lang)}
                </p>
              </div>

              <p className="text-xs text-secondary text-center leading-relaxed">
                {t(
                  "Mali itahifadhiwa kwa ajili yako kwa muda ulioonyeshwa. Muuzaji hawezi kuuza kwa mtu mwingine hadi muda uishe.",
                  "The property will be held for you for the time shown. The seller can't sell to someone else until the time ends."
                )}
              </p>
            </>
          ) : tiers.length === 0 ? (
            // Fees zimewashwa lakini hakuna tiers — hii ni hali ya admin
            // (haipaswi kutokea kwa mtumiaji wa kawaida)
            <p className="text-sm text-muted text-center py-4">
              {t(
                "Huduma ya reservation haipatikani kwa sasa. Tafadhali jaribu baadaye.",
                "Reservation service is currently unavailable. Please try again later."
              )}
            </p>
          ) : (
            <>
              <label className="text-xs font-semibold text-secondary block mb-1.5">
                {t(
                  "Chagua muda wa Reservation",
                  "Choose Reservation Duration"
                )}
              </label>
              <select
                value={selectedHours ?? ""}
                onChange={(e) => setSelectedHours(Number(e.target.value))}
                style={{
                  background: COLORS.sand,
                  borderColor: COLORS.sandLine,
                  color: COLORS.night,
                }}
                className="w-full rounded-lg border px-3 py-2.5 text-sm outline-none font-medium mb-3"
              >
                {tiers.map((tier) => {
                  const days =
                    tier.hours % 24 === 0 ? tier.hours / 24 : null;
                  const label = days
                    ? lang === "sw"
                      ? `Siku ${days} (${tier.hours}h)`
                      : `${days} ${days === 1 ? "Day" : "Days"} (${tier.hours}h)`
                    : lang === "sw"
                      ? `Saa ${tier.hours}`
                      : `${tier.hours} hrs`;
                  return (
                    <option key={tier.id} value={tier.hours}>
                      {label} — {formatTZS(tier.fee)}
                    </option>
                  );
                })}
              </select>

              {selectedTier && (
                <div
                  className="rounded-xl border p-3 mb-3 text-center"
                  style={{
                    borderColor: COLORS.sandLine,
                    background: "rgba(47,109,79,0.06)",
                  }}
                >
                  <p className="text-xs text-secondary">
                    {formatHours(hours, lang)}
                  </p>
                  <p
                    className="text-lg font-bold"
                    style={{ color: COLORS.green }}
                  >
                    {formatTZS(fee)}
                  </p>
                </div>
              )}

              {hasCredit && (
                <div className="flex gap-2 mb-3">
                  <button
                    onClick={() => setPaymentMode("flat")}
                    className="flex-1 text-xs font-semibold px-3 py-2 rounded-full border"
                    style={{
                      background:
                        mode === "flat"
                          ? COLORS.night
                          : "rgb(var(--c-card))",
                      color:
                        mode === "flat" ? COLORS.sand : COLORS.night,
                      borderColor:
                        mode === "flat"
                          ? COLORS.night
                          : COLORS.sandLine,
                    }}
                  >
                    {t("Lipa Fedha", "Pay Cash")}
                  </button>
                  <button
                    onClick={() => setPaymentMode("credit")}
                    className="flex-1 text-xs font-semibold px-3 py-2 rounded-full border"
                    style={{
                      background:
                        mode === "credit"
                          ? COLORS.green
                          : "rgb(var(--c-card))",
                      color:
                        mode === "credit" ? "white" : COLORS.night,
                      borderColor:
                        mode === "credit"
                          ? COLORS.green
                          : COLORS.sandLine,
                    }}
                  >
                    {t(
                      `Tumia Credit (${reservationCreditRemaining})`,
                      `Use Credit (${reservationCreditRemaining})`
                    )}
                  </button>
                </div>
              )}

              {mode === "flat" && (
                <>
                  <label className="text-xs font-semibold text-secondary block mb-1.5">
                    {t("Njia ya Malipo", "Payment Method")}
                  </label>
                  <div className="grid grid-cols-2 gap-2 mb-3">
                    {PAYMENT_METHODS.map((m) => (
                      <button
                        key={m}
                        onClick={() => setMethod(m)}
                        style={{
                          borderColor:
                            method === m ? COLORS.green : COLORS.sandLine,
                          background:
                            method === m
                              ? "rgba(47,109,79,0.08)"
                              : "white",
                          color: COLORS.night,
                        }}
                        className="rounded-lg border px-2.5 py-2 text-xs font-medium text-center"
                      >
                        {m}
                      </button>
                    ))}
                  </div>

                  {isMobileMoneyMethod(method) && (
                    <div className="mb-3">
                      <label className="text-xs font-semibold text-secondary block mb-1">
                        {t(
                          `Namba ya Simu ya ${method}`,
                          `${method} Phone Number`
                        )}
                      </label>
                      <input
                        type="tel"
                        inputMode="tel"
                        value={phone}
                        onChange={(e) =>
                          setPhone(cleanPhoneInput(e.target.value))
                        }
                        placeholder={t(
                          "mfano 0712345678",
                          "e.g. 0712345678"
                        )}
                        style={{
                          background: COLORS.sand,
                          borderColor: COLORS.sandLine,
                          color: COLORS.night,
                        }}
                        className="w-full rounded-lg border px-3 py-2 text-sm outline-none text-center font-mono"
                      />
                    </div>
                  )}

                  {isBankMethod(method) && (
                    <p className="text-xs text-secondary text-center mb-3">
                      {t(
                        "Utaelekezwa kwenye ukurasa salama wa malipo kukamilisha malipo ya kadi.",
                        "You'll be redirected to a secure payment page to complete the card payment."
                      )}
                    </p>
                  )}
                </>
              )}
            </>
          )}

          {error && (
            <p
              style={{ color: COLORS.rust }}
              className="text-xs text-center mb-2"
            >
              {error}
            </p>
          )}
        </div>

        <div
          className="px-5 py-3 border-t flex gap-2"
          style={{ borderColor: COLORS.sandLine }}
        >
          <button
            onClick={onClose}
            disabled={paying}
            className="flex-1 py-2.5 border rounded-lg text-sm font-semibold text-secondary disabled:opacity-50"
            style={{ borderColor: COLORS.sandLine }}
          >
            {t("Ghairi", "Cancel")}
          </button>
          <button
            onClick={handlePay}
            disabled={!validSelection || paying}
            className="flex-1 py-2.5 rounded-lg text-sm font-semibold text-white disabled:opacity-50"
            style={{ background: COLORS.green }}
          >
            {paying ? (
              <span className="inline-flex items-center gap-2">
                <Loader2 size={14} className="animate-spin" />
                {t("Inathibitisha...", "Processing...")}
              </span>
            ) : isFeeDisabled ? (
              t("Weka Reservation Bure", "Place Free Reservation")
            ) : mode === "credit" ? (
              t("Tumia Credit", "Use Credit")
            ) : (
              t(`Lipa ${formatTZS(fee)}`, `Pay ${formatTZS(fee)}`)
            )}
          </button>
        </div>
      </div>
    </div>
  );
}