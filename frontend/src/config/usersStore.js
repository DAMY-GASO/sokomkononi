// ============================================================
// usersStore.js — API-only via /api/admin/users/
//
// Marekebisho (cache-first):
//  - USERS_TTL_MS = dakika 1 kwa page 1, bila filters.
//  - hydrateUsersFromApi: cache-first; dedupe ya in-flight; 429 → cache.
//  - Kwa filters/search (q, role, status, verified), inapiga API kila wakati.
//  - write() hai-dispatch kama data haijabadilika (zuia loop).
//  - permanentDeleteUserAsync: body moja kwa moja.
// ============================================================
import { useEffect, useState, useCallback } from "react";
import { api } from "../api/client";

const KEY = "sokomkononi_users_v1";
const HYDRATED_AT_KEY = "sokomkononi_users_at";
const EV = "sokomkononi:users-updated";

const BACKEND_MAX_PAGE_SIZE = 100;
const USERS_TTL_MS = 60 * 1000; // dakika 1 (page 1, bila filters)

function readTimestamp(key) {
  if (typeof window === "undefined") return 0;
  try { return Number(window.localStorage.getItem(key) || 0); }
  catch { return 0; }
}
function writeTimestamp(key) {
  if (typeof window === "undefined") return;
  try { window.localStorage.setItem(key, String(Date.now())); }
  catch { /* noop */ }
}

// ============================================================
// LOCAL STORAGE
// ============================================================
function read() {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return [];
    const p = JSON.parse(raw);
    return Array.isArray(p) ? p : [];
  } catch {
    return [];
  }
}

function write(list) {
  if (typeof window === "undefined") return;

  const json = JSON.stringify(list);
  const prev = window.localStorage.getItem(KEY);
  if (prev === json) return;

  window.localStorage.setItem(KEY, json);
  window.dispatchEvent(new Event(EV));
}

// ============================================================
// ROLE NORMALIZER
// ============================================================
const ROLE_MAP = {
  admin: "Admin",
  administrator: "Admin",
  super_admin: "Admin",
  staff: "Admin",
  seller: "Seller",
  muuzaji: "Seller",
  buyer: "Buyer",
  mnunuzi: "Buyer",
  both: "Both",
  both_roles: "Both",
  wote_wawili: "Both",
  neither: "Neither",
  wapya: "Neither",
  new: "Neither",
  none: "Neither",
};

function resolveRole(raw) {
  if (!raw) return "Neither";

  const backendRole =
    raw.role ||
    raw.user_role ||
    raw.roleKey ||
    raw.role_key ||
    null;
  if (backendRole) {
    const key = String(backendRole).toLowerCase().replace(/[\s-]/g, "_");
    if (ROLE_MAP[key]) return ROLE_MAP[key];
    const title = String(backendRole)
      .toLowerCase()
      .replace(/(^|_)(\w)/g, (_, __, c) => " " + c.toUpperCase())
      .trim();
    if (["Admin", "Seller", "Buyer", "Both", "Neither"].includes(title)) {
      return title;
    }
  }

  if (raw.is_staff || raw.is_superuser || raw.isStaff || raw.isSuperuser) {
    return "Admin";
  }

  const isSeller =
    raw.is_seller === true ||
    raw.isSeller === true ||
    raw.seller === true ||
    raw.has_listings === true ||
    raw.hasListings === true;
  const isBuyer =
    raw.is_buyer === true ||
    raw.isBuyer === true ||
    raw.buyer === true ||
    raw.has_deals === true ||
    raw.hasDeals === true ||
    raw.has_purchases === true ||
    raw.hasPurchases === true;

  if (isSeller && isBuyer) return "Both";
  if (isSeller) return "Seller";
  if (isBuyer) return "Buyer";

  const accType = String(raw.account_type || raw.accountType || "").toUpperCase();
  if (accType === "BUSINESS") return "Seller";

  return "Neither";
}

// ============================================================
// VERIFIED NORMALIZER
// ============================================================
function resolveVerified(raw) {
  if (!raw) return false;

  if (raw.is_verified === true) return true;
  if (raw.isVerified === true) return true;

  if (raw.is_verified === "true" || raw.is_verified === "True") return true;
  if (raw.isVerified === "true" || raw.isVerified === "True") return true;

  if (raw.verified === true) return true;
  if (raw.is_verified_seller === true && raw.is_verified_buyer === true) return true;
  if (raw.isVerifiedSeller === true && raw.isVerifiedBuyer === true) return true;

  if (raw.verification && typeof raw.verification === "object") {
    const v = raw.verification;
    if (v.is_verified === true || v.isVerified === true) return true;
    if (v.status && String(v.status).toLowerCase() === "approved") return true;
  }

  return false;
}

// ============================================================
// NORMALIZE
// ============================================================
function norm(raw) {
  if (!raw) return null;

  const role = resolveRole(raw);
  const isVerified = resolveVerified(raw);

  return {
    id: raw.id,
    name: raw.name || raw.full_name || raw.fullName || "",
    email: raw.email || "",
    phone: raw.phone || "",
    avatar: raw.avatar || raw.avatar_url || raw.avatarUrl || null,
    role,
    status: raw.is_active === false ? "suspended" : "active",
    joined: raw.date_joined || raw.dateJoined || raw.created_at || raw.createdAt,
    isStaff: !!(raw.is_staff || raw.isStaff || raw.is_superuser || raw.isSuperuser),
    isVerified,
  };
}

// ============================================================
// READS
// ============================================================
export function getUsers() {
  return read();
}
export function getUser(id) {
  return read().find((u) => u.id === id) || null;
}
export function getUserByEmail(email) {
  return email ? read().find((u) => u.email === email) || null : null;
}

// ============================================================
// HYDRATE — cache-first + dedupe
// ============================================================
let _usersHydratePromise = null;

export async function hydrateUsersFromApi(opts = {}, { signal, force = false } = {}) {
  const {
    page = 1,
    pageSize = 20,
    q = "",
    role = "all",
    status = "all",
    verified = "all",
  } = opts;

  const safePageSize = Math.min(pageSize, BACKEND_MAX_PAGE_SIZE);

  // ── Cache-first (page 1 pekee, bila filters) ──────────────
  const isPlainPage1 =
    page === 1 &&
    !q &&
    role === "all" &&
    status === "all" &&
    verified === "all";

  if (!force && isPlainPage1) {
    const lastAt = readTimestamp(HYDRATED_AT_KEY);
    const existing = read();
    if (existing.length > 0 && Date.now() - lastAt < USERS_TTL_MS) {
      return {
        ok: true,
        count: existing.length,
        page: 1,
        pageSize: safePageSize,
        totalPages: Math.max(1, Math.ceil(existing.length / safePageSize)),
        hasNext: false,
        hasPrev: false,
        cached: true,
      };
    }
  }

  // ── Dedupe ya in-flight ──────────────────────────────────
  if (_usersHydratePromise) return _usersHydratePromise;

  _usersHydratePromise = (async () => {
    const params = new URLSearchParams();
    params.set("page", String(page));
    params.set("page_size", String(safePageSize));
    if (q) params.set("q", q);
    if (role && role !== "all") params.set("role", role);
    if (status && status !== "all") params.set("status", status);
    if (verified && verified !== "all") params.set("verified", verified);

    try {
      const d = await api.get(`/admin/users/?${params.toString()}`, { signal });

      const rawList = Array.isArray(d) ? d : d?.results || [];
      let normalized = rawList.map(norm).filter(Boolean);

      // Client-side filter (safety net kama backend haitambui)
      if (verified === "verified") {
        normalized = normalized.filter((u) => u.isVerified === true);
      } else if (verified === "unverified") {
        normalized = normalized.filter((u) => u.isVerified !== true);
      }

      if (status === "active") {
        normalized = normalized.filter((u) => u.status === "active");
      } else if (status === "suspended") {
        normalized = normalized.filter((u) => u.status === "suspended");
      }

      if (role && role !== "all") {
        const target = String(role).toLowerCase();
        normalized = normalized.filter(
          (u) => String(u.role).toLowerCase() === target
        );
      }

      if (q) {
        const needle = q.toLowerCase();
        normalized = normalized.filter(
          (u) =>
            u.name?.toLowerCase().includes(needle) ||
            u.email?.toLowerCase().includes(needle)
        );
      }

      const count = Array.isArray(d)
        ? normalized.length
        : d?.count ?? normalized.length;
      const displayCount =
        Array.isArray(d) || verified !== "all" || status !== "all" || role !== "all" || q
          ? normalized.length
          : (d?.count ?? normalized.length);
      const totalPages = Math.max(1, Math.ceil(displayCount / safePageSize));

      write(normalized);

      // Weka timestamp kwa page 1 bila filters
      if (isPlainPage1) writeTimestamp(HYDRATED_AT_KEY);

      return {
        ok: true,
        count: displayCount,
        page,
        pageSize: safePageSize,
        totalPages,
        hasNext: !!d?.next,
        hasPrev: !!d?.previous,
      };
    } catch (err) {
      if (err?.name === "AbortError") throw err;
      // 429: usifute cache; rudisha cache iliyopo.
      if (err?.status === 429 && read().length > 0 && isPlainPage1) {
        const existing = read();
        return {
          ok: true,
          count: existing.length,
          page: 1,
          pageSize: safePageSize,
          totalPages: Math.max(1, Math.ceil(existing.length / safePageSize)),
          hasNext: false,
          hasPrev: false,
          cached: true,
        };
      }
      return { ok: false, error: err };
    } finally {
      _usersHydratePromise = null;
    }
  })();

  return _usersHydratePromise;
}

// ============================================================
// SUSPEND
// ============================================================
export async function suspendUserAsync(id, { reason } = {}) {
  const u = getUser(id);
  if (!u) return { ok: false, error: new Error("User not found") };
  if (u.status === "suspended")
    return { ok: true, warning: "already_suspended" };

  const cleanReason = (reason || "").trim();
  if (cleanReason.length < 5) {
    return {
      ok: false,
      error: new Error("Sababu inahitajika (herufi 5+)."),
    };
  }

  try {
    await api.post(`/admin/users/${id}/suspend/`, { reason: cleanReason });
    write(
      read().map((x) => (x.id === id ? { ...x, status: "suspended" } : x))
    );
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err };
  }
}

// ============================================================
// ACTIVATE
// ============================================================
export async function activateUserAsync(id) {
  const u = getUser(id);
  if (!u) return { ok: false, error: new Error("User not found") };
  if (u.status === "active") return { ok: true, warning: "already_active" };
  try {
    await api.post(`/admin/users/${id}/activate/`, {});
    write(
      read().map((x) => (x.id === id ? { ...x, status: "active" } : x))
    );
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err };
  }
}

// ============================================================
// TOGGLE
// ============================================================
export async function toggleUserStatusAsync(id, opts) {
  const u = getUser(id);
  if (!u) return { ok: false, error: new Error("User not found") };
  return u.status === "suspended"
    ? activateUserAsync(id)
    : suspendUserAsync(id, opts);
}

// ============================================================
// DELETE (soft)
// ============================================================
export async function deleteUserAsync(id) {
  try {
    await api.delete(`/admin/users/${id}/`);
    write(read().filter((x) => x.id !== id));
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err };
  }
}

// ============================================================
// PERMANENT DELETE
// ============================================================
export async function permanentDeleteUserAsync(id, { reason, confirmText } = {}) {
  const u = getUser(id);
  if (!u) return { ok: false, error: new Error("User not found") };

  if (u.isStaff) {
    return {
      ok: false,
      error: new Error(
        "Hauwezi kumfuta admin. Wasiliana na Super Admin."
      ),
    };
  }

  const cleanReason = (reason || "").trim();
  const cleanConfirm = (confirmText || "").trim();

  if (cleanReason.length < 5) {
    return {
      ok: false,
      error: new Error("Sababu inahitajika (herufi 5+)."),
    };
  }
  if (cleanConfirm !== "DELETE") {
    return {
      ok: false,
      error: new Error('Lazima uandike "DELETE" kuthibitisha.'),
    };
  }

  try {
    await api.delete(`/admin/users/${id}/permanent/`, {
      reason: cleanReason,
      confirm_text: cleanConfirm,
    });
    write(read().filter((x) => x.id !== id));
    return { ok: true, deleted: true };
  } catch (err) {
    if (err?.status === 404 || err?.status === 405) {
      return {
        ok: false,
        error: new Error(
          "Permanent delete is not enabled on this server. Contact backend admin."
        ),
      };
    }
    return { ok: false, error: err };
  }
}

// ============================================================
// HOOKS
// ============================================================
export function useUsers() {
  const [list, setList] = useState(() => read());
  useEffect(() => {
    hydrateUsersFromApi({ page: 1, pageSize: BACKEND_MAX_PAGE_SIZE });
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

export function useUser(id) {
  const list = useUsers();
  return id ? list.find((u) => u.id === id) || null : null;
}

export function useUsersPaged(initial = {}) {
  const [users, setUsers] = useState(() => read());
  const [page, setPage] = useState(initial.page || 1);
  const [pageSize] = useState(initial.pageSize || 20);
  const [totalPages, setTotalPages] = useState(1);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [filters, setFilters] = useState({
    role: initial.role || "all",
    status: initial.status || "all",
    verified: initial.verified || "all",
    q: initial.q || "",
  });

  const fetchPage = useCallback(
    async (p = page, f = filters) => {
      setLoading(true);
      setError(null);
      const res = await hydrateUsersFromApi({
        page: p,
        pageSize,
        q: f.q,
        role: f.role,
        status: f.status,
        verified: f.verified,
      });
      setLoading(false);
      if (res.ok) {
        setUsers(read());
        setPage(res.page);
        setTotalPages(res.totalPages);
        setCount(res.count);
      } else {
        setError(res.error);
      }
      return res;
    }, [pageSize]
  );

  useEffect(() => {
    const sync = () => setUsers(read());
    window.addEventListener("storage", sync);
    window.addEventListener(EV, sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener(EV, sync);
    };
  }, []);

  useEffect(() => {
    fetchPage(page, filters);
  }, [page, filters]);

  const goToPage = useCallback((p) => setPage(p), []);
  const refresh = useCallback(() => fetchPage(page, filters), [
    fetchPage,
    page,
    filters,
  ]);

  const updateFilters = useCallback((partial) => {
    setFilters((prev) => ({ ...prev, ...partial }));
    setPage(1);
  }, []);

  return {
    users,
    page,
    pageSize,
    totalPages,
    count,
    loading,
    error,
    filters,
    setFilters: updateFilters,
    goToPage,
    refresh,
  };
}