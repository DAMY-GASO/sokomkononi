// ============================================================
// authStore.js — API-backed via /api/auth/
// FIX: clears BOTH user and JWT tokens when login/me() fails.
// FIX: updateProfileAsync reads raw.profile (backend returns {message, profile})
// FIX: normalizeUserFromApi inasoma current_role
// FIX: auto-refresh kwenye event ya verifications
// FIX: adminLoginAsync inatuma captcha_token kwa backend
// FIX: admin 2FA — adminLoginAsync inarudisha requires2fa; verifyAdmin2faAsync inakamilisha login
// ============================================================
import { useEffect, useState } from "react";
import { authApi, setUnauthorizedHandler } from "../api/index.js";
import {
  clearTokens as clearJWT,
  setTokens,
  setRememberPref,
  isSessionOnly,
  api as apiClient,
} from "../api/client.js";
import { getSessionScope } from "./adminPath.js";
import { resetMyListingsUserCache } from "./listingsStore.js";
import { resetHydrateGuard } from "./hydrateGuard.js";
import { resetDealsUserCache } from "./dealsStore.js";

const USER_KEYS = {
  user: "sokomkononi_current_user_v1",
  admin: "sokomkononi_admin_user_v1",
};
const storageKey = () => USER_KEYS[getSessionScope()];

export const ADMIN_BLOCKED_MESSAGE =
  "Akaunti ya Admin haiwezi kuingia dashboard ya watumiaji. Tumia ukurasa wa admin, au ingia kwa akaunti yako ya kawaida ya mtumiaji.";
const UPDATE_EVENT = "sokomkononi:auth-updated";
const AVATAR_KEY_PREFIX = "user_avatar_";

// ============================================================
// /auth/me/ dedupe + short TTL cache
// ============================================================
let inflightHydrate = null;
let lastHydrateAt = 0;
const HYDRATE_TTL_MS = 30_000;
function resetHydrateCache() {
  inflightHydrate = null;
  lastHydrateAt = 0;
}

export const SEED_USER = null;

function attachStoredAvatar(user) {
  if (!user?.id) return user;
  try {
    const stored = localStorage.getItem(AVATAR_KEY_PREFIX + user.id);
    return stored ? { ...user, avatarUrl: stored } : user;
  } catch {
    return user;
  }
}

function readFromStorage() {
  if (typeof window === "undefined") return SEED_USER;
  try {
    const raw =
      window.sessionStorage.getItem(storageKey()) ??
      window.localStorage.getItem(storageKey());
    if (!raw) return SEED_USER;
    const parsed = JSON.parse(raw);
    return parsed ? attachStoredAvatar(parsed) : SEED_USER;
  } catch {
    return SEED_USER;
  }
}

function saveUser(user) {
  if (typeof window === "undefined") return;
  if (user === null) {
    window.sessionStorage.removeItem(storageKey());
    window.localStorage.removeItem(storageKey());
  } else {
    // Si "Nikumbuke": data ya mtumiaji isibaki kwenye kompyuta baada ya kufunga kivinjari.
    const [keep, drop] = isSessionOnly()
      ? [window.sessionStorage, window.localStorage]
      : [window.localStorage, window.sessionStorage];
    keep.setItem(storageKey(), JSON.stringify(user));
    drop.removeItem(storageKey());
  }
  window.dispatchEvent(new Event(UPDATE_EVENT));
}

export function invalidateAuthCache() {
  resetHydrateCache();
}

const CACHE_PREFIX = "sokomkononi_";
const PRESERVE_KEYS = new Set([
  "sokomkononi_admin_access",
  "sokomkononi_admin_refresh",
  "sokomkononi_admin_user_v1",
]);

function wipeUserScopedCaches() {
  if (typeof window === "undefined") return;
  try {
    const toRemove = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (!k || !k.startsWith(CACHE_PREFIX)) continue;
      if (PRESERVE_KEYS.has(k)) continue;
      toRemove.push(k);
    }
    toRemove.forEach((k) => { try { window.localStorage.removeItem(k); } catch {} });
  } catch { /* noop */ }
}

function wipeDataCachesOnLogin() {
  if (typeof window === "undefined") return;
  try {
    const toRemove = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (!k || !k.startsWith("sokomkononi_")) continue;
      if (k.includes("_access") || k.includes("_refresh")) continue;
      if (k === "sokomkononi_current_user_v1") continue;
      if (k === "sokomkononi_admin_user_v1") continue;
      if (k.startsWith("sokomkononi_admin_")) continue;
      toRemove.push(k);
    }
    toRemove.forEach((k) => {
      try { window.localStorage.removeItem(k); } catch {}
    });
  } catch { /* noop */ }
}

function hardReset() {
  saveUser(null);
  clearJWT();
  resetHydrateCache();
  wipeUserScopedCaches();
  resetMyListingsUserCache();
  resetDealsUserCache();
  resetHydrateGuard();
  if (typeof window === "undefined") return;
  const AUTH_KEYS =
    getSessionScope() === "admin"
      ? [
          "sokomkononi_admin_user_v1",
          "sokomkononi_admin_access",
          "sokomkononi_admin_refresh",
        ]
      : [
          "sokomkononi_current_user_v1",
          "sokomkononi_access",
          "sokomkononi_refresh",
        ];
  try {
    AUTH_KEYS.forEach((k) => {
      try {
        window.localStorage.removeItem(k);
      } catch {
        /* noop */
      }
    });
  } catch {
    /* noop */
  }
}

function computeIsAdmin(user) {
  if (!user) return false;
  return (
    user.role === "Admin" ||
    user.role === "admin" ||
    user.role === "ADMIN" ||
    user.isStaff === true ||
    user.is_staff === true ||
    user.isSuperuser === true ||
    user.is_superuser === true
  );
}

function normalizeUserFromApi(raw) {
  if (!raw) return null;
  return {
    id: raw.id,
    name: raw.name || raw.full_name || "",
    email: raw.email || "",
    phone: raw.phone || "",
    username: raw.username || "",
    isStaff: !!(raw.is_staff || raw.isStaff),
    isSuperuser: !!(raw.is_superuser || raw.isSuperuser),
    is_seller: !!(raw.is_seller || raw.account_type === "BUSINESS"),
    account_type: raw.account_type || "PERSONAL",
    accountType: raw.account_type || "PERSONAL",
    role: (() => {
      const rawRole = String(raw.role || "").toLowerCase();
      const isAdminByRole = rawRole === "admin" || rawRole === "super_admin";
      const isStaff = !!(raw.is_staff ?? raw.isStaff);
      const isSuper = !!(raw.is_superuser ?? raw.isSuperuser);
      if (isAdminByRole || isStaff || isSuper) return "Admin";
      if (raw.account_type === "BUSINESS" || raw.is_seller) return "Seller";
      return "Buyer";
    })(),
    isVerified: !!(raw.is_verified ?? raw.isVerified),
    emailVerified: !!(raw.email_verified ?? raw.emailVerified),
    // false kwa waliojisajili kwa Google/Apple (hawana nenosiri)
    hasPassword: (raw.has_password ?? raw.hasPassword) !== false,
    twoFactorEnabled: !!(raw.two_factor_enabled ?? raw.twoFactorEnabled),
    phoneVerified: !!(raw.phone_verified ?? raw.phoneVerified),
    verified: !!(raw.is_verified ?? raw.verified),
    currentRole: raw.current_role || raw.currentRole || "neither",
    isActive: raw.is_active !== false,
    isDeleted: !!raw.is_deleted,
    avatarUrl: raw.avatar || raw.avatar_url || raw.avatarUrl || raw.picture || null,
    bio: raw.bio || "",
    region: raw.region || "",
    location: raw.location || raw.region || "",
    district: raw.district || "",
    joinedAt: raw.date_joined || raw.created_at || null,
    memberSince: raw.date_joined || raw.created_at || null,
    lastLogin: raw.last_login || null,
    updatedAt: raw.updated_at || null,
  };
}

export function getCurrentUser() {
  return readFromStorage();
}
export function isAuthenticated() {
  return Boolean(getCurrentUser()?.id);
}
export function isAdmin() {
  return computeIsAdmin(getCurrentUser());
}
export function hasRole(role) {
  const user = getCurrentUser();
  if (!user) return false;
  if (Array.isArray(role)) return role.includes(user.role);
  return user.role === role;
}
export function isSeller() {
  return hasRole("Seller");
}

let lastScope = null;
export function hydrateCurrentUserFromApi() {
  const scope = getSessionScope();
  if (lastScope !== null && lastScope !== scope) resetHydrateCache();
  lastScope = scope;
  if (!authApi.isAuthenticated()) {
    if (getCurrentUser() !== null) hardReset();
    return Promise.resolve({ ok: false, source: "no-token" });
  }

  const now = Date.now();
  if (lastHydrateAt && now - lastHydrateAt < HYDRATE_TTL_MS) {
    return Promise.resolve({
      ok: true,
      source: "cache",
      user: getCurrentUser(),
    });
  }

  if (inflightHydrate) return inflightHydrate;

  inflightHydrate = (async () => {
    try {
      const raw = await authApi.me();
      if (getSessionScope() === "user" && computeIsAdmin(raw)) {
        hardReset();
        return { ok: false, source: "admin-blocked" };
      }
      const user = normalizeUserFromApi(raw);
      saveUser(user);
      lastHydrateAt = Date.now();
      return { ok: true, source: "api", user };
    } catch (err) {
      if (err?.status === 401) {
        hardReset();
        return { ok: false, source: "unauthorized", error: err };
      }
      console.warn("[authStore] hydrate failed:", err);
      return { ok: false, source: "error", error: err };
    } finally {
      inflightHydrate = null;
    }
  })();

  return inflightHydrate;
}

export async function loginAsync({
  identifier,
  password,
  captcha_token,
  remember = true,
}) {
  if (!identifier || !password) {
    return {
      ok: false,
      error: new Error("identifier na password zinahitajika"),
    };
  }
  setRememberPref(remember);
  try {
    const data = await authApi.login({ identifier, password, captcha_token });
    if (data?.requires_2fa) {
      return { ok: false, requires2fa: true, codeToken: data.code_token };
    }
    const me = data?.user ?? (await authApi.me());
    if (getSessionScope() === "user" && computeIsAdmin(me)) {
      hardReset();
      return {
        ok: false,
        code: "ADMIN_BLOCKED",
        error: new Error(ADMIN_BLOCKED_MESSAGE),
      };
    }
    wipeDataCachesOnLogin();
    const user = normalizeUserFromApi(me);
    saveUser(user);
    resetHydrateCache();
    lastHydrateAt = Date.now();
    return { ok: true, user };
  } catch (err) {
    hardReset();
    console.warn("[authStore] login failed:", err);
    return { ok: false, error: err };
  }
}

export async function verify2faLoginAsync({ codeToken, code, remember = true }) {
  if (!codeToken || !code) {
    return { ok: false, error: new Error("code inahitajika") };
  }
  setRememberPref(remember);
  try {
    const data = await apiClient.post("/auth/2fa/login/", {
      code_token: codeToken,
      code: String(code).trim(),
    });
    if (data?.access)
      setTokens({ access: data.access, refresh: data.refresh });
    const me = data?.user ?? (await authApi.me());
    if (getSessionScope() === "user" && computeIsAdmin(me)) {
      hardReset();
      return {
        ok: false,
        code: "ADMIN_BLOCKED",
        error: new Error(ADMIN_BLOCKED_MESSAGE),
      };
    }
    wipeDataCachesOnLogin();
    const user = normalizeUserFromApi(me);
    saveUser(user);
    resetHydrateCache();
    lastHydrateAt = Date.now();
    return { ok: true, user };
  } catch (err) {
    // Usifanye hardReset: mtumiaji anaweza kujaribu code tena
    console.warn("[authStore] 2fa login failed:", err);
    return { ok: false, error: err };
  }
}

// ============================================================
// ADMIN LOGIN — captcha_token + 2FA (hatua mbili)
// Hatua 1: adminLoginAsync → kama backend inarudisha requires_2fa,
//          tunarudisha { requires2fa, codeToken } (hakuna session bado).
// Hatua 2: verifyAdmin2faAsync({ codeToken, code }) → session ya admin.
// ============================================================

// Inakamilisha session ya admin baada ya tokens kuwekwa (hatua 1 bila 2FA, au hatua 2).
async function completeAdminSession() {
  const me = await authApi.me();
  if (!computeIsAdmin(me)) {
    await authApi.logout().catch(() => {});
    hardReset();
    return {
      ok: false,
      error: new Error("Huna ruhusa ya kuingia kama admin"),
    };
  }
  wipeDataCachesOnLogin();
  const user = normalizeUserFromApi(me);
  saveUser(user);
  resetHydrateCache();
  lastHydrateAt = Date.now();
  return { ok: true, user };
}

export async function adminLoginAsync({ identifier, password, captcha_token }) {
  if (!identifier || !password) {
    return {
      ok: false,
      error: new Error("identifier na password zinahitajika"),
    };
  }
  try {
    // Tuma captcha_token kwa backend (mfano: Cloudflare Turnstile token)
    const data = await authApi.login({ identifier, password, captcha_token });
    // 2FA imewashwa: hakuna tokens bado — UI iombe code kisha iite verifyAdmin2faAsync
    if (data?.requires_2fa) {
      return { ok: false, requires2fa: true, codeToken: data.code_token };
    }
    return await completeAdminSession();
  } catch (err) {
    hardReset();
    console.warn("[authStore] adminLogin failed:", err);
    return { ok: false, error: err };
  }
}

export async function verifyAdmin2faAsync({ codeToken, code }) {
  if (!codeToken || !code) {
    return { ok: false, error: new Error("code inahitajika") };
  }
  try {
    const data = await apiClient.post("/auth/2fa/login/", {
      code_token: codeToken,
      code: String(code).trim(),
    });
    if (data?.access) setTokens({ access: data.access, refresh: data.refresh });
    return await completeAdminSession();
  } catch (err) {
    // Usifanye hardReset: admin anaweza kujaribu code tena (code_token bado halali)
    console.warn("[authStore] admin 2fa failed:", err);
    return { ok: false, error: err };
  }
}

export async function registerAsync(payload) {
  if (!payload?.email || !payload?.password) {
    return {
      ok: false,
      error: new Error("email na password zinahitajika"),
    };
  }
  try {
    const account_type =
      payload.account_type ||
      (payload.intent === "sell" ? "BUSINESS" : "INDIVIDUAL");
    const data = await authApi.register({
      name: payload.name,
      email: payload.email,
      phone: payload.phone,
      password: payload.password,
      account_type,
      captcha_token: payload.captcha_token,
      terms_version: payload.terms_version || "v1.0",
      privacy_version: payload.privacy_version || "v1.0",
    });
    return { ok: true, data };
  } catch (err) {
    console.warn("[authStore] register failed:", err);
    return { ok: false, error: err };
  }
}

export async function resendRegistrationOtpAsync(identifier) {
  if (!identifier) {
    return { ok: false, error: new Error("identifier inahitajika") };
  }
  try {
    await authApi.resendOtp(identifier);
    return { ok: true };
  } catch (err) {
    console.warn("[authStore] resendRegistrationOtp failed:", err);
    return { ok: false, error: err };
  }
}

export async function verifyOtpAsync({
  identifier,
  otpCode,
  verificationType,
}) {
  if (!identifier || !otpCode) {
    return {
      ok: false,
      error: new Error("identifier na otpCode zinahitajika"),
    };
  }
  const type =
    verificationType || (identifier.includes("@") ? "EMAIL" : "PHONE");
  try {
    const data = await authApi.verifyOtp({
      identifier,
      otp_code: otpCode,
      verification_type: type,
    });
    const me = data?.user ?? (await authApi.me());
    wipeDataCachesOnLogin();
    const user = normalizeUserFromApi(me);
    saveUser(user);
    resetHydrateCache();
    lastHydrateAt = Date.now();
    return { ok: true, user };
  } catch (err) {
    if (err?.status === 401) hardReset();
    console.warn("[authStore] verifyOtp failed:", err);
    return { ok: false, error: err };
  }
}

export async function logoutAsync() {
  try {
    await authApi.logout();
  } catch (err) {
    console.warn("[authStore] logout API error:", err);
  } finally {
    hardReset();
  }
  return { ok: true };
}

export async function sendOtpAsync(_email) {
  return { ok: true, note: "OTP imetumwa na register" };
}

export async function updateProfileAsync(patch) {
  const previous = getCurrentUser();
  if (!previous) {
    return { ok: false, error: new Error("Hakuna mtumiaji aliyeingia") };
  }
  const optimistic = { ...previous, ...patch };
  saveUser(optimistic);
  try {
    const raw = await authApi.updateProfile(patch);
    // Jibu la PATCH linaweza kukosa fields (mfano phone) au kuwa na majina
    // tofauti, na kufuta data kwenye UI. Chanzo cha ukweli ni /auth/me/ —
    // kisha, kama /me/ pia haina, tunarudi kwenye jibu la PATCH / optimistic.
    resetHydrateCache();
    try {
      const me = await authApi.me();
      const fresh = normalizeUserFromApi(me);
      if (fresh?.id) {
        const merged = attachStoredAvatar(fresh);
        saveUser(merged);
        lastHydrateAt = Date.now();
        return { ok: true, user: merged };
      }
    } catch (meErr) {
      console.warn("[authStore] me() after updateProfile failed:", meErr);
    }
    const data = raw?.profile || raw;
    const updated = normalizeUserFromApi(data);
    if (updated?.id) {
      const next = { ...optimistic, ...updated };
      saveUser(next);
      return { ok: true, user: next };
    }
    return { ok: true, user: optimistic };
  } catch (err) {
    saveUser(previous);
    console.warn("[authStore] updateProfile failed:", err);
    return { ok: false, error: err };
  }
}

export async function refreshProfileAsync() {
  try {
    const raw = await authApi.me();
    const user = normalizeUserFromApi(raw);
    if (user) saveUser(user);
    return { ok: true, user };
  } catch (err) {
    console.warn("[authStore] refreshProfile failed:", err);
    return { ok: false, error: err };
  }
}
export async function refreshUserAsync() {
  return refreshProfileAsync();
}

export async function changePasswordAsync({
  currentPassword,
  newPassword,
  confirmPassword,
}) {
  if (!currentPassword || !newPassword || !confirmPassword) {
    return { ok: false, error: new Error("Sehemu zote zinahitajika") };
  }
  if (newPassword !== confirmPassword) {
    return { ok: false, error: new Error("Nywila mpya hazifanani") };
  }
  try {
    await authApi.changePassword({
      current_password: currentPassword,
      new_password: newPassword,
      confirm_password: confirmPassword,
    });
    return { ok: true };
  } catch (err) {
    console.warn("[authStore] changePassword failed:", err);
    return { ok: false, error: err };
  }
}

export async function updatePasswordAsync(args) {
  return changePasswordAsync({
    currentPassword: args.currentPassword,
    newPassword: args.newPassword,
    confirmPassword: args.confirmPassword || args.newPassword,
  });
}

export async function forgotPasswordAsync(identifier) {
  if (!identifier) {
    return { ok: false, error: new Error("identifier inahitajika") };
  }
  try {
    const data = await authApi.forgotPassword(identifier);
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: err };
  }
}

export async function verifyPasswordResetOtpAsync({
  identifier,
  otpCode,
  verificationType,
}) {
  if (!identifier || !otpCode) {
    return {
      ok: false,
      error: new Error("identifier na otpCode zinahitajika"),
    };
  }
  const type =
    verificationType || (identifier.includes("@") ? "EMAIL" : "PHONE");
  try {
    const data = await authApi.verifyPasswordResetOtp({
      identifier,
      otp_code: otpCode,
      verification_type: type,
    });
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: err };
  }
}

export async function resetPasswordAsync({
  resetToken,
  newPassword,
  confirmPassword,
}) {
  if (!resetToken || !newPassword || !confirmPassword) {
    return { ok: false, error: new Error("Sehemu zote zinahitajika") };
  }
  if (newPassword !== confirmPassword) {
    return { ok: false, error: new Error("Nywila mpya hazifanani") };
  }
  try {
    await authApi.resetPassword({
      reset_token: resetToken,
      new_password: newPassword,
      confirm_password: confirmPassword,
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err };
  }
}

async function resizeImageFile(file, maxDim = 512, quality = 0.85) {
  if (typeof document === "undefined") return file;
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not read image"));
      el.src = url;
    });
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const w = Math.round(img.width * scale);
    const h = Math.round(img.height * scale);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    canvas.getContext("2d").drawImage(img, 0, 0, w, h);
    const blob = await new Promise((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", quality)
    );
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], "avatar.jpg", { type: "image/jpeg" });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function updateAvatarAsync(file) {
  const user = getCurrentUser();
  if (!user) return { ok: false, error: new Error("Hakuna mtumiaji") };
  if (!file) return { ok: false, error: new Error("No file") };
  if (!file.type.startsWith("image/"))
    return { ok: false, error: new Error("Si picha") };
  try {
    const toUpload = await resizeImageFile(file);
    if (toUpload.size > 2 * 1024 * 1024) {
      return {
        ok: false,
        error: new Error("Picha ni kubwa mno — chagua nyingine (max 2MB)"),
      };
    }
    const fd = new FormData();
    fd.append("avatar", toUpload);
    await apiClient.upload("/auth/profile/avatar/", fd);
    const me = await authApi.me();
    const fresh = normalizeUserFromApi(me);
    if (fresh) saveUser(fresh);
    return { ok: true, avatarUrl: fresh?.avatarUrl || null };
  } catch (err) {
    return { ok: false, error: err };
  }
}

export async function removeAvatarAsync() {
  const user = getCurrentUser();
  if (!user) return { ok: false, error: new Error("Hakuna mtumiaji") };
  try {
    await apiClient.delete("/auth/profile/avatar/");
    saveUser({ ...user, avatarUrl: null });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err };
  }
}

// arg: string (reason) au { reason, password, otp, code }
export async function deleteAccountAsync(arg = "") {
  const previous = getCurrentUser();
  if (!previous) {
    return { ok: false, error: new Error("Hakuna mtumiaji aliyeingia") };
  }
  if (computeIsAdmin(previous)) {
    return {
      ok: false,
      error: new Error(
        "Akaunti za Admin haziwezi kufutwa kupitia UI. Wasiliana na Super Admin mwingine."
      ),
    };
  }
  try {
    await authApi.deleteAccount(arg);
    hardReset();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err };
  }
}

// Wasio na nenosiri (Google/Apple): omba msimbo wa kufuta akaunti kwa barua pepe.
export async function requestDeleteAccountOtpAsync() {
  try {
    const data = await authApi.requestDeleteAccountOtp();
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: err };
  }
}

export function installUnauthorizedHandler() {
  setUnauthorizedHandler(() => {
    console.warn("[authStore] 401 — kusafisha user + tokens");
    hardReset();
  });
}

export function useAuth() {
  const [user, setUser] = useState(() => getCurrentUser());
  const [isLoading, setIsLoading] = useState(() => !getCurrentUser());

  useEffect(() => {
    let cancelled = false;
    if (!getCurrentUser()) setIsLoading(true);
    hydrateCurrentUserFromApi().finally(() => {
      if (!cancelled) setIsLoading(false);
    });
    const sync = () => setUser(getCurrentUser());
    window.addEventListener("storage", sync);
    window.addEventListener(UPDATE_EVENT, sync);
    return () => {
      cancelled = true;
      window.removeEventListener("storage", sync);
      window.removeEventListener(UPDATE_EVENT, sync);
    };
  }, []);

  return {
    user,
    isLoading,
    loading: isLoading,
    isAuthenticated: !!user?.id,
    isAdmin: computeIsAdmin(user),
    setUser: saveUser,
  };
}

export function useCurrentUser() {
  return useAuth().user;
}
export function useIsAuthenticated() {
  const { isAuthenticated, isLoading } = useAuth();
  return { isAuthenticated, isLoading };
}
export function useHasRole(role) {
  const { user } = useAuth();
  if (!user) return false;
  if (Array.isArray(role)) return role.includes(user.role);
  return user.role === role;
}

export async function socialLoginAsync({
  provider,
  idToken,
  code,
  user: socialUser,
}) {
  if (!provider || !idToken) {
    return {
      ok: false,
      error: new Error("provider na idToken zinahitajika"),
    };
  }
  setRememberPref(true);
  try {
    const data = await apiClient.post("/auth/social/", {
      provider,
      id_token: idToken,
      code: code || null,
      ...(socialUser ? { user: socialUser } : {}),
    });
    if (data?.access)
      setTokens({ access: data.access, refresh: data.refresh });
    const me = data?.user ?? (await authApi.me());
    if (getSessionScope() === "user" && computeIsAdmin(me)) {
      hardReset();
      return {
        ok: false,
        code: "ADMIN_BLOCKED",
        error: new Error(ADMIN_BLOCKED_MESSAGE),
      };
    }
    wipeDataCachesOnLogin();
    const user = normalizeUserFromApi(me);
    saveUser(user);
    resetHydrateCache();
    lastHydrateAt = Date.now();
    return { ok: true, user };
  } catch (err) {
    hardReset();
    console.warn("[authStore] socialLogin failed:", err);
    return { ok: false, error: err };
  }
}

// ============================================================
// AUTO-REFRESH: sikiliza events ili is_verified iwe live
// ============================================================