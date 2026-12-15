// ============================================================
// leadsStore.js — API-only via /api/leads/
// ============================================================
import { useEffect, useState } from "react";
import { api } from "../api/client";
import { guarded } from "./hydrateGuard.js";

const KEY = "sokomkononi_leads_v1";
const EV = "sokomkononi:leads-updated";

function read() {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return [];
    const p = JSON.parse(raw);
    return Array.isArray(p) ? p : [];
  } catch { return []; }
}
function write(list) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(KEY, JSON.stringify(list));
  window.dispatchEvent(new Event(EV));
}
function norm(raw) {
  if (!raw) return null;
  return {
    id: String(raw.id),
    listingId: raw.listing?.id != null ? String(raw.listing.id) : null,
    listingTitle: raw.listing?.title || "",
    buyerName: raw.buyer_name || "",
    message: raw.message || "",
    source: (raw.source || "DEAL").toLowerCase(),
    status: (raw.status || "NEW").toLowerCase(),
    messageCount: raw.message_count || 1,
    dealRoomId: raw.deal_room,
    createdAt: raw.created_at,
    lastMessageAt: raw.updated_at,
    respondedAt: raw.responded_at,
    convertedAt: raw.converted_at,
  };
}

export function getLeads() { return read(); }
const sid = (v) => (v == null ? null : String(v));
export function getLead(id) { return read().find((l) => sid(l.id) === sid(id)) || null; }
export function getLeadsForListing(listingId) { return read().filter((l) => sid(l.listingId) === sid(listingId)); }

async function _hydrateLeadsFromApi_impl() {
  try {
    const d = await api.get("/leads/?page_size=200");
    const list = Array.isArray(d) ? d : d?.results || [];
    const normalized = list.map(norm).filter(Boolean);

    // Preserve any locally-advanced status (responded/converted) that the
    // server hasn't caught up with yet — otherwise a hydrate that fires
    // 500ms after a click reverts the UI.
    const current = read();
    // Hifadhi ids za zamani (number) kama string ili zisirudiwe mara mbili.
    const byId = new Map(current.map((l) => [sid(l.id), { ...l, id: sid(l.id) }]));
    // Jibu likiwa kamili (hakuna ukurasa unaofuata), lead isiyo kwenye seva
    // imefutwa huko — iondolewe. Jibu la kurasa nyingi: usiondoe chochote.
    const complete = Array.isArray(d) || !d?.next;
    if (complete) {
      const serverIds = new Set(normalized.map((l) => l.id));
      for (const k of Array.from(byId.keys())) if (!serverIds.has(k)) byId.delete(k);
    }
    for (const incoming of normalized) {
      const existing = byId.get(incoming.id);
      if (!existing) { byId.set(incoming.id, incoming); continue; }
      const rank = { new: 0, responded: 1, converted: 2, ignored: 1 };
      const exR = rank[existing.status] ?? -1;
      const inR = rank[incoming.status] ?? -1;
      if (exR > inR) {
        byId.set(incoming.id, {
          ...incoming,
          status: existing.status,
          respondedAt: existing.respondedAt || incoming.respondedAt,
          convertedAt: existing.convertedAt || incoming.convertedAt,
        });
      } else {
        byId.set(incoming.id, incoming);
      }
    }
    write(Array.from(byId.values()));
    return { ok: true, count: normalized.length };
  } catch (err) { return { ok: false, error: err }; }
}

export async function markLeadRespondedAsync(id) {
  try {
    const raw = await api.post(`/leads/${id}/respond/`, {});
    const updated = norm(raw) || { ...getLead(id), status: "responded", respondedAt: new Date().toISOString() };
    write(read().map((l) => (sid(l.id) === sid(id) ? updated : l)));
    return { ok: true };
  } catch (err) { return { ok: false, error: err }; }
}

export async function markLeadConvertedAsync(id) {
  try {
    const raw = await api.post(`/leads/${id}/convert/`, {});
    const updated = norm(raw) || { ...getLead(id), status: "converted", convertedAt: new Date().toISOString() };
    write(read().map((l) => (sid(l.id) === sid(id) ? updated : l)));
    return { ok: true };
  } catch (err) { return { ok: false, error: err }; }
}

export async function removeLeadAsync(id) {
  try {
    await api.delete(`/leads/${id}/`);
    write(read().filter((l) => sid(l.id) !== sid(id)));
    return { ok: true };
  } catch (err) { return { ok: false, error: err }; }
}

export function addLead() { /* no-op */ }

export function useLeads() {
  const [list, setList] = useState(() => read());
  useEffect(() => {
    hydrateLeadsFromApi();
    const sync = () => setList(read());
    window.addEventListener("storage", sync);
    window.addEventListener(EV, sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener(EV, sync);
    };
  }, []);
  return list;
}
export function useNewLeads() { return useLeads().filter((l) => l.status === "new"); }
export function useNewLeadsCount() { return useLeads().filter((l) => l.status === "new").length; }
export function useLeadsForListing(listingId) {
  const list = useLeads();
  return listingId ? list.filter((l) => sid(l.listingId) === sid(listingId)) : [];
}

const _guardedHydrateLeads = guarded(_hydrateLeadsFromApi_impl, { key: "hydrateLeadsFromApi" });
const LEADS_MIN_GAP_MS = 20 * 1000;
let _leadsLastAt = 0;
let _leadsInflight = null;

// Components nyingi zinaita useLeads() — bila throttle kila mount ilipiga API.
// `force: true` (mf. kitufe cha Sasisha) inapita throttle.
export function hydrateLeadsFromApi({ force = false } = {}) {
  if (_leadsInflight) return _leadsInflight;
  if (!force && Date.now() - _leadsLastAt < LEADS_MIN_GAP_MS) {
    return Promise.resolve({ ok: true, source: "throttled" });
  }
  _leadsLastAt = Date.now();
  _leadsInflight = Promise.resolve(_guardedHydrateLeads()).finally(() => { _leadsInflight = null; });
  return _leadsInflight;
}
