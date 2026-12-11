// dealStatus.js
import { COLORS } from "../shared";

// ============================================================
// DEAL STATUS
// ============================================================
export const DEAL_STATUS = (lang) => ({
  negotiating: {
    label: lang === "sw" ? "Inaendelea" : "Negotiating",
    bg: "rgba(47,109,79,0.12)",
    fg: COLORS.green,
  },
  offer_sent: {
    label: lang === "sw" ? "Ofa Imetumwa" : "Offer Sent",
    bg: "rgba(254,164,6,0.16)",
    fg: "#A35F00",
  },
  accepted: {
    label: lang === "sw" ? "Imekubaliwa" : "Accepted",
    bg: "rgba(47,109,79,0.12)",
    fg: COLORS.green,
  },
  declined: {
    label: lang === "sw" ? "Imekataliwa" : "Declined",
    bg: "rgba(193,80,46,0.12)",
    fg: COLORS.rust,
  },
  reserved: {
    label: lang === "sw" ? "Kipindi cha Ukaguzi" : "Inspection Period",
    bg: "rgba(1,25,87,0.08)",
    fg: COLORS.night,
  },
  // FIX (B12): DISPUTED haipo kwenye DealRoom.Status, lakini
  // Transaction.status inaweza kuwa DISPUTED na payment_state.stage
  // = "disputed". Chip ya mgogoro inahitaji label hii.
  disputed: {
    label: lang === "sw" ? "Mgogoro — Chini ya Ukaguzi" : "Dispute — Under Review",
    bg: "rgba(193,80,46,0.16)",
    fg: COLORS.rust,
  },
  inspecting: {
    label: lang === "sw" ? "Kipindi cha Ukaguzi" : "Inspection Period",
    bg: "rgba(1,25,87,0.08)",
    fg: COLORS.night,
  },
  awaiting_final_payment: {
    label:
      lang === "sw"
        ? "Tayari kwa Malipo ya Mwisho"
        : "Ready for Final Payment",
    bg: "rgba(0,98,253,0.12)",
    fg: COLORS.royal,
  },
  payment_proof_submitted: {
    label: lang === "sw" ? "Uthibitisho Umetumwa" : "Proof Submitted",
    bg: "rgba(254,164,6,0.16)",
    fg: "#A35F00",
  },
  completed: {
    label: lang === "sw" ? "Imekamilika" : "Completed",
    bg: "rgba(47,109,79,0.16)",
    fg: COLORS.green,
  },
  cancelled: {
    label: lang === "sw" ? "Imeghairiwa" : "Cancelled",
    bg: "rgba(1,25,87,0.08)",
    fg: COLORS.night,
  },
});

// ============================================================
// REVIVABLE
// ============================================================
export const REVIVABLE_STATUSES = ["cancelled", "declined"];

// ============================================================
// RESERVABLE
// ============================================================
export const RESERVABLE_STATUSES = [
  "accepted",
  "reserved",
  "inspecting",
  "awaiting_final_payment",
  "payment_proof_submitted",
  "completed",
];

// ============================================================
// FORMAT
// ============================================================
export function formatHours(hours, lang) {
  if (!hours) return "—";
  const h = Number(hours);
  if (Number.isNaN(h) || h <= 0) return "—";
  if (h % 24 === 0) {
    const d = h / 24;
    return lang === "sw" ? `Siku ${d}` : `${d} day${d > 1 ? "s" : ""}`;
  }
  return lang === "sw" ? `Saa ${h}` : `${h} hour${h > 1 ? "s" : ""}`;
}

export function getDealStatus(lang) {
  return DEAL_STATUS(lang);
}

export function FALLBACK_DEAL_STATUS(lang, status) {
  return {
    label: String(status || "—").replace(/_/g, " "),
    bg: "rgba(1,25,87,0.08)",
    fg: COLORS.night,
  };
}

// ============================================================
// RESERVATION STATUS (MyReservationsPage)
// ============================================================
export const RESERVATION_STATUS = {
  pending_payment: {
    label: { sw: "Inasubiri Malipo", en: "Awaiting Payment" },
    color: COLORS.flame,
    bg: "rgba(253,135,6,0.12)",
  },
  active: {
    label: { sw: "Inatumika", en: "Active" },
    color: COLORS.green,
    bg: "rgba(47,109,79,0.12)",
  },
  reserved: {
    label: { sw: "Kipindi cha Ukaguzi", en: "Inspection Period" },
    color: COLORS.night,
    bg: "rgba(1,25,87,0.08)",
  },
  awaiting_final_payment: {
    label: { sw: "Tayari kwa Malipo ya Mwisho", en: "Ready for Final Payment" },
    color: COLORS.royal,
    bg: "rgba(0,98,253,0.12)",
  },
  payment_proof_submitted: {
    label: { sw: "Uthibitisho Umetumwa", en: "Proof Submitted" },
    color: COLORS.goldText,
    bg: "rgba(254,164,6,0.16)",
  },
  completed: {
    label: { sw: "Imekamilika", en: "Completed" },
    color: COLORS.green,
    bg: "rgba(47,109,79,0.16)",
  },
  expired: {
    label: { sw: "Imeisha Muda", en: "Expired" },
    color: COLORS.rust,
    bg: "rgba(193,80,46,0.12)",
  },
  cancelled: {
    label: { sw: "Imeghairiwa", en: "Cancelled" },
    color: COLORS.night,
    bg: "rgba(1,25,87,0.08)",
  },
  disputed: {
    label: { sw: "Mgogoro — Chini ya Ukaguzi", en: "Dispute — Under Review" },
    color: COLORS.rust,
    bg: "rgba(193,80,46,0.16)",
  },
  // FIX: free mode — backend (MyReservationSerializer.get_status) inaweza
  // kurudisha "reserved" kwa INSPECTION, lakini pia tunaongeza keys hizi
  // kwa usalama wa status za zamani.
  reserved_active: {
    label: { sw: "Inatumika", en: "Active" },
    color: COLORS.green,
    bg: "rgba(47,109,79,0.12)",
  },
  reserved_paid: {
    label: { sw: "Kipindi cha Ukaguzi", en: "Inspection Period" },
    color: COLORS.night,
    bg: "rgba(1,25,87,0.08)",
  },
};

// ============================================================
// PAYMENT METHODS
// ============================================================
export const PAYMENT_METHODS = [
  { key: "mpesa", label: { sw: "M-Pesa", en: "M-Pesa" } },
  { key: "mixx", label: { sw: "Mixx by Yas", en: "Mixx by Yas" } },
  { key: "airtel", label: { sw: "Airtel Money", en: "Airtel Money" } },
  { key: "halopesa", label: { sw: "HaloPesa", en: "HaloPesa" } },
  { key: "bank", label: { sw: "Benki / Kadi", en: "Bank / Card" } },
];