// ============================================================
// reservationHelpers.js
// Chanzo kimoja cha maamuzi ya reservation (web + mobile).
//
// Njia tatu: FREE (ada imezimwa au ada 0), CREDITS (credit ya
// reservation) na PAID (FimiPay: mobile money / benki).
// Seva ndiyo inaamua mwisho: createReservation inarudisha PAID papo
// hapo kama ada ni 0 — client isitegemee tu settings zilizohifadhiwa.
// ============================================================
// Reservation ya bure (ada imezimwa) = siku 3 moja kwa moja. Si tier.
export const FREE_RESERVATION_HOURS = 72;

// pendingPayment ya zamani isizuie kureserve tena milele.
export const PENDING_PAYMENT_TTL_MS = 15 * 60 * 1000;

export function isPendingPaymentActive(pendingPayment, now = Date.now()) {
  if (!pendingPayment) return false;
  const started = new Date(pendingPayment.startedAt || 0).getTime();
  return Number.isFinite(started) && now - started < PENDING_PAYMENT_TTL_MS;
}
