// ============================================================
// api/payments.js — FimiPay client utilities
// ============================================================
import { api } from "./client";

// ── Polling cadence ────────────────────────────────────────
// Mobile-money confirmations (M-Pesa, Airtel, Mixx, HaloPesa)
// often take 1–3 minutes. Allow up to ~4 minutes before giving up.
export const POLL_INTERVAL_MS = 4000;
export const MAX_POLL_ATTEMPTS = 60;       // ~4 minutes

// ── Terminal-status sets ───────────────────────────────────
export const TERMINAL_SUCCESS = new Set(["SUCCESS"]);
export const TERMINAL_FAILURE = new Set([
  "CANCELLED",
  "USERCANCELLED",
  "REJECTED",
  "FAILED",
]);
export const NON_TERMINAL = new Set(["PENDING", "INPROGRESS", "PROCESSING"]);

export function isTerminal(status) {
  const s = String(status || "").toUpperCase();
  return TERMINAL_SUCCESS.has(s) || TERMINAL_FAILURE.has(s);
}

export function isNonTerminal(status) {
  const s = String(status || "").toUpperCase();
  return NON_TERMINAL.has(s);
}

// ── Payment methods ────────────────────────────────────────
export const MOBILE_METHODS = [
  { key: "mpesa",    label: "M-Pesa",       icon: "smartphone" },
  { key: "airtel",   label: "Airtel Money", icon: "smartphone" },
  { key: "mixx",     label: "Mixx by Yas",  icon: "smartphone" },
  { key: "halopesa", label: "HaloPesa",     icon: "smartphone" },
];

export const CARD_METHODS = [
  { key: "card", label: "Kadi (Visa/Mastercard)",     icon: "card" },
  { key: "bank", label: "Benki (Instant Bank Transfer)", icon: "bank" },
];

export const ALL_METHODS = [...MOBILE_METHODS, ...CARD_METHODS];

export function getPaymentMethod(key) {
  return ALL_METHODS.find((m) => m.key === key) || null;
}

export function isMobileMethod(key) {
  return MOBILE_METHODS.some((m) => m.key === key);
}

export function isCardMethod(key) {
  return CARD_METHODS.some((m) => m.key === key);
}

// ── Phone normalization ────────────────────────────────────
export function normalizeTzPhone(raw) {
  const digits = String(raw || "").replace(/[^0-9]/g, "");
  if (!digits) return "";
  if (digits.startsWith("255") && digits.length === 12) return digits;
  if (digits.startsWith("0") && digits.length === 10) return "255" + digits.slice(1);
  if (digits.length === 9) return "255" + digits;
  return "";
}

export function isValidTzPhone(raw) {
  return normalizeTzPhone(raw).length === 12;
}

// Formats a raw phone input for display as "0712 345 678"
export function formatTzPhoneDisplay(value) {
  const digits = String(value).replace(/[^0-9]/g, "").slice(0, 10);
  if (!digits) return "";
  if (digits.length <= 4) return digits;
  if (digits.length <= 7) return `${digits.slice(0, 4)} ${digits.slice(4)}`;
  return `${digits.slice(0, 4)} ${digits.slice(4, 7)} ${digits.slice(7)}`;
}

// ── Polling helper ─────────────────────────────────────────
export async function pollOrderStatus(orderId, { onProgress, signal } = {}) {
  for (let i = 0; i < MAX_POLL_ATTEMPTS; i++) {
    if (signal?.aborted) {
      return { ok: false, status: "ABORTED", data: { detail: "Cancelled." } };
    }
    onProgress?.(i + 1);

    let data;
    try {
      data = await api.post("/payments/order-status/", { order_id: orderId }, { signal });
    } catch (err) {
      if (err?.status === 401) {
        return {
          ok: false,
          status: "UNAUTHORIZED",
          data: { detail: "Session expired. Please log in again." },
        };
      }
      // 400/403/404 — malformed order_id or forbidden. Do NOT retry.
      if (err?.status >= 400 && err.status < 500) {
        return {
          ok: false,
          status: "CLIENT_ERROR",
          data: { detail: err?.message || `Request failed (${err.status}).` },
        };
      }
      continue; // network blip — retry
    }

    const status = String(data?.payment_status || "").toUpperCase();
    if (TERMINAL_SUCCESS.has(status)) return { ok: true, data, status };
    if (TERMINAL_FAILURE.has(status)) return { ok: false, data, status };

    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
  }

  // Baada ya attempts zote, bado haijaconfirm. Hii haimaanishi
  // malipo yameshindwa — FimiPay inaweza kuwa bado inachakata.
  return {
    ok: false,
    status: "PROCESSING",
    data: {
      detail:
        "Malipo bado yanasubiri uthibitisho. Angalia historia ya miamala yako baada ya dakika chache.",
    },
  };
}

// ── Public API ─────────────────────────────────────────────
export const paymentsApi = {
  orderStatus: (orderId) =>
    api.post("/payments/order-status/", { order_id: orderId }),

  createOrder: () => {
    throw new Error(
      "paymentsApi.createOrder is deprecated — use the per-service /pay/ endpoints."
    );
  },

  transactions: (params = {}) => {
    const q = new URLSearchParams(
      Object.entries(params).filter(([, v]) => v != null && v !== "")
    ).toString();
    return api.get(`/payments/transactions/${q ? `?${q}` : ""}`);
  },

  payouts: {
    list: (params = {}) => {
      const q = new URLSearchParams(
        Object.entries(params).filter(([, v]) => v != null && v !== "")
      ).toString();
      return api.get(`/payments/payouts/${q ? `?${q}` : ""}`);
    },
    create: (payload) => api.post("/payments/payouts/create/", payload),
    detail: (id) => api.get(`/payments/payouts/${id}/`),
    sync: (id) => api.post(`/payments/payouts/${id}/sync/`, {}),
  },

  // Admin refunds — inatumiwa na refundsStore.js (RefundViewSet)
  refunds: {
    list: (params = {}) => {
      const q = new URLSearchParams(
        Object.entries(params).filter(([, v]) => v != null && v !== "")
      ).toString();
      return api.get(`/payments/refunds/${q ? `?${q}` : ""}`);
    },
    detail: (id) => api.get(`/payments/refunds/${id}/`),
    complete: (id, payload = {}) =>
      api.post(`/payments/refunds/${id}/complete/`, payload),
    fail: (id, payload = {}) =>
      api.post(`/payments/refunds/${id}/fail/`, payload),
  },
};

export default paymentsApi;