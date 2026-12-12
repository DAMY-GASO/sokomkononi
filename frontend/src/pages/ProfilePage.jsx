// ============================================================
// ProfilePage.jsx
// Wasifu — bilingual kamili + PageLoader.
// ============================================================

import { COLORS } from "./dashboard/components/shared.js";
import React, { useState, useEffect, useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  useAuth,
  logoutAsync,
  updateProfileAsync,
  changePasswordAsync,
  deleteAccountAsync,
  requestDeleteAccountOtpAsync,
  updateAvatarAsync,
  refreshUserAsync,
} from "../config/authStore.js";
import { useLanguage } from "../context/LanguageContext.jsx";
import Navbar from "../components/Navbar.jsx";
import Footer from "../components/Footer.jsx";
import BottomNav from "../components/BottomNav.jsx";
import { useDashboardSide } from "../config/dashboardSideStore.js";
import {
  User, Mail, Phone, MapPin, Camera, Pencil, Check, Shield, Lock,
  Bell, Globe, Eye, EyeOff, LogOut, Trash2, Calendar, Settings,
  AlertTriangle, Tag, ShoppingBag, Loader2, ChevronLeft,
} from "lucide-react";

import PageLoader from "../components/PageLoader.jsx";
import { securityApi } from "../api/security.js";
import { getRefreshToken } from "../api/client.js";
import TwoFactorCard from "../components/TwoFactorCard.jsx";
import RevealPasswordInput from "../components/RevealPasswordInput.jsx";
import {
  fetchNotificationPrefs,
  saveNotificationPrefs,
  fetchPreferences,
  savePreferences,
} from "../config/profileApi.js";


// ── WhatsApp Icon halisi (SVG) ─────────────────────────────
function WhatsAppIcon({ size = 16, className = "" }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className}
      aria-hidden="true"
    >
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
    </svg>
  );
}


const REGIONS = [
  "Arusha", "Dar es Salaam", "Dodoma", "Geita", "Iringa", "Kagera", "Katavi",
  "Kigoma", "Kilimanjaro", "Lindi", "Manyara", "Mara", "Mbeya", "Morogoro",
  "Mtwara", "Mwanza", "Njombe", "Pwani", "Rukwa", "Ruvuma", "Shinyanga",
  "Simiyu", "Singida", "Songwe", "Tabora", "Tanga",
  "Kaskazini Pemba", "Kusini Pemba", "Kaskazini Unguja", "Kusini Unguja",
  "Mjini Magharibi",
];

const MAX_AVATAR_BYTES = 5 * 1024 * 1024; // 5 MB

const TABS = [
  { id: "overview", label: { sw: "Muhtasari", en: "Overview" }, icon: User },
  { id: "edit", label: { sw: "Hariri Wasifu", en: "Edit Profile" }, icon: Pencil },
  { id: "security", label: { sw: "Usalama", en: "Security" }, icon: Shield },
  { id: "notifications", label: { sw: "Taarifa", en: "Notifications" }, icon: Bell },
  { id: "preferences", label: { sw: "Mapendeleo", en: "Preferences" }, icon: Settings },
];

// ============================================================
// DELETE ACCOUNT MODAL
// ============================================================
function DeleteAccountModal({
  onClose, onConfirm, onRequestOtp, lang, deleting,
  hasPassword = true, twoFactorEnabled = false,
}) {
  const [reason, setReason] = useState("");
  const [confirmText, setConfirmText] = useState("");
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [code, setCode] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otpBusy, setOtpBusy] = useState(false);
  const [otpEmail, setOtpEmail] = useState("");
  const [error, setError] = useState("");

  const t = (sw, en) => (lang === "sw" ? sw : en);
  const requiredText = "DELETE";

  const errText = (err, fallbackSw, fallbackEn) =>
    err?.data?.detail || err?.message || t(fallbackSw, fallbackEn);

  const handleSendOtp = async () => {
    if (otpBusy) return;
    setOtpBusy(true);
    setError("");
    const res = await onRequestOtp();
    setOtpBusy(false);
    if (res?.ok) {
      setOtpSent(true);
      setOtpEmail(res.data?.email || "");
    } else {
      setError(errText(res?.error, "Imeshindwa kutuma msimbo", "Failed to send code"));
    }
  };

  const handleConfirm = async () => {
    setError("");
    if (confirmText !== requiredText) {
      setError(
        t(
          `Andika "${requiredText}" ili kuthibitisha`,
          `Type "${requiredText}" to confirm`
        )
      );
      return;
    }
    if (hasPassword && !password) {
      setError(t("Weka nenosiri lako", "Enter your password"));
      return;
    }
    if (!hasPassword && otp.length !== 6) {
      setError(
        t("Weka msimbo wa tarakimu 6 kutoka barua pepe yako",
          "Enter the 6-digit code from your email")
      );
      return;
    }
    if (twoFactorEnabled && !code.trim()) {
      setError(t("Weka msimbo wa 2FA", "Enter your 2FA code"));
      return;
    }
    const res = await onConfirm({
      reason,
      ...(hasPassword ? { password } : { otp }),
      ...(twoFactorEnabled ? { code: code.trim() } : {}),
    });
    if (res && !res.ok) {
      setError(errText(res.error, "Imeshindwa kufuta akaunti", "Failed to delete account"));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
      <div className="bg-card rounded-2xl max-w-md w-full p-6">
        <div className="text-center mb-5">
          <div className="w-14 h-14 rounded-full bg-rust/20 flex items-center justify-center mx-auto mb-3">
            <Trash2 size={26} className="text-rust" />
          </div>
          <h3 className="text-primary">
            {t("Futa Akaunti?", "Delete Account?")}
          </h3>
          <p className="text-sm text-secondary mt-2">
            {t(
              "Hatua hii haiwezi kurudishwa. Data yote itafutwa kabisa.",
              "This action cannot be undone. All data will be permanently deleted."
            )}
          </p>
        </div>

        <label className="block mb-3">
          <span className="text-body-sm font-semibold text-secondary">
            {t("Sababu (hiari)", "Reason (optional)")}
          </span>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            disabled={deleting}
            placeholder={t("Kwa nini unaondoka?", "Why are you leaving?")}
            className="w-full mt-1 border border-hairline rounded-lg px-3 py-2 text-sm outline-none focus:border-gold resize-none disabled:opacity-50"
          />
        </label>

        {hasPassword ? (
          <label className="block mb-3">
            <span className="text-body-sm font-semibold text-secondary">
              {t("Nenosiri lako", "Your password")}
            </span>
            <RevealPasswordInput
              lang={lang}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={deleting}
              placeholder={t("Nenosiri", "Password")}
              className="w-full mt-1 border border-hairline rounded-lg px-3 py-2 text-sm outline-none focus:border-rust disabled:opacity-50"
            />
          </label>
        ) : (
          <div className="mb-3">
            <p className="text-xs text-secondary mb-2">
              {t(
                "Uliingia kwa Google/Apple, kwa hiyo hatuna nenosiri lako. Tutatuma msimbo kwenye barua pepe yako kuthibitisha.",
                "You signed in with Google/Apple, so there's no password. We'll email you a code to confirm."
              )}
            </p>
            <button
              type="button"
              onClick={handleSendOtp}
              disabled={otpBusy || deleting}
              className="w-full py-2 border border-hairline rounded-lg text-sm font-semibold text-secondary disabled:opacity-50 flex items-center justify-center gap-1.5"
            >
              {otpBusy && <Loader2 size={14} className="animate-spin" />}
              {otpSent
                ? t("Tuma msimbo tena", "Resend code")
                : t("Tuma msimbo kwa barua pepe", "Email me a code")}
            </button>
            {otpSent && (
              <>
                <p className="text-xs text-secondary mt-2">
                  {t("Msimbo umetumwa", "Code sent")}
                  {otpEmail ? ` (${otpEmail})` : ""}
                </p>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                  disabled={deleting}
                  placeholder="______"
                  className="w-full mt-2 border border-hairline rounded-lg px-3 py-2 text-sm outline-none focus:border-rust text-center font-mono tracking-widest disabled:opacity-50"
                />
              </>
            )}
          </div>
        )}

        {twoFactorEnabled && (
          <label className="block mb-3">
            <span className="text-body-sm font-semibold text-secondary">
              {t("Msimbo wa 2FA (au recovery code)", "2FA code (or recovery code)")}
            </span>
            <input
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              disabled={deleting}
              autoComplete="one-time-code"
              className="w-full mt-1 border border-hairline rounded-lg px-3 py-2 text-sm outline-none focus:border-rust text-center font-mono disabled:opacity-50"
            />
          </label>
        )}

        <label className="block mb-4">
          <span className="text-body-sm font-semibold text-secondary">
            {t(
              `Andika "${requiredText}" kuthibitisha`,
              `Type "${requiredText}" to confirm`
            )}
          </span>
          <input
            type="text"
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value.toUpperCase())}
            disabled={deleting}
            placeholder={requiredText}
            className="w-full mt-1 border border-hairline rounded-lg px-3 py-2 text-sm outline-none focus:border-rust text-center font-mono disabled:opacity-50"
          />
        </label>

        {error && (
          <p className="text-sm text-rust text-center mb-3">{error}</p>
        )}

        <div className="flex gap-2">
          <button
            onClick={onClose}
            disabled={deleting}
            className="flex-1 py-2.5 border border-hairline rounded-lg text-sm font-semibold text-secondary disabled:opacity-50"
          >
            {t("Ghairi", "Cancel")}
          </button>
          <button
            onClick={handleConfirm}
            disabled={deleting}
            className="flex-1 py-2.5 bg-rust text-white rounded-lg text-sm font-semibold disabled:opacity-60 flex items-center justify-center gap-1.5"
          >
            {deleting ? (
              <>
                <Loader2 size={14} className="animate-spin" />
                {t("Inafuta...", "Deleting...")}
              </>
            ) : (
              <>
                <Trash2 size={14} />
                {t("Futa Akaunti", "Delete Account")}
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

// ============================================================
// OVERVIEW TAB
// ============================================================
function OverviewTab({ user, lang }) {
  const bioText =
    typeof user.bio === "object" ? user.bio?.[lang] || user.bio?.sw : user.bio;
  const locationText =
    typeof user.location === "object"
      ? user.location?.[lang] || user.location?.sw
      : user.location;

  return (
    <div className="space-y-6">
      <div className="bg-card rounded-xl border border-hairline p-5">
        <h3 className="font-semibold text-primary mb-3">
          {lang === "sw" ? "Kuhusu Mimi" : "About Me"}
        </h3>
        <p className="text-sm text-secondary leading-relaxed">
          {bioText || (lang === "sw" ? "Hakuna maelezo bado" : "No bio yet")}
        </p>
      </div>

      <div className="bg-card rounded-xl border border-hairline p-5">
        <h3 className="font-semibold text-primary mb-4">
          {lang === "sw" ? "Taarifa za Akaunti" : "Account Information"}
        </h3>
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-page flex items-center justify-center flex-shrink-0">
              <Mail size={16} className="text-secondary" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-body-sm text-secondary">
                {lang === "sw" ? "Barua Pepe" : "Email"}
              </p>
              <p className="text-sm text-primary truncate">{user.email || "—"}</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-page flex items-center justify-center flex-shrink-0">
              <Phone size={16} className="text-secondary" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-body-sm text-secondary">
                {lang === "sw" ? "Simu" : "Phone"}
              </p>
              <p className="text-sm text-primary">{user.phone || "—"}</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-page flex items-center justify-center flex-shrink-0">
              <MapPin size={16} className="text-secondary" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-body-sm text-secondary">
                {lang === "sw" ? "Mahali" : "Location"}
              </p>
              <p className="text-sm text-primary">{locationText || "—"}</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-page flex items-center justify-center flex-shrink-0">
              <Calendar size={16} className="text-secondary" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-body-sm text-secondary">
                {lang === "sw" ? "Mwanachama Tangu" : "Member Since"}
              </p>
              <p className="text-sm text-primary">
                {(user.memberSince || user.joinedAt)
                  ? new Date(user.memberSince || user.joinedAt).toLocaleDateString(
                      lang === "sw" ? "sw-TZ" : "en-US",
                      { month: "long", year: "numeric" }
                    )
                  : "—"}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ============================================================
// EDIT PROFILE TAB
// ============================================================
function EditProfileTab({ user, lang }) {
  const initialBio =
    typeof user.bio === "object"
      ? user.bio?.[lang] || ""
      : user.bio || "";
  const initialLocation =
    typeof user.location === "object"
      ? user.location?.[lang] || ""
      : user.location || "";

  const [form, setForm] = useState({
    name: user.name || "",
    email: user.email || "",
    phone: user.phone || "",
    location: initialLocation,
    bio: initialBio,
  });
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const [avatar, setAvatar] = useState(
    user.avatar || user.avatarUrl || user.avatar_url || null
  );

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSaving(true);

    const res = await updateProfileAsync({
      name: form.name,
      phone: form.phone,
      bio: form.bio,
      location: form.location,
    });

    setSaving(false);

    if (!res.ok) {
      const err = res.error;
      const firstFieldError =
        err?.data && typeof err.data === "object" && !err.data.detail
          ? Object.values(err.data).flat().find((v) => typeof v === "string")
          : null;
      setError(
        err?.data?.detail ||
          firstFieldError ||
          err?.message ||
          (lang === "sw" ? "Imeshindwa kuhifadhi" : "Failed to save")
      );
      return;
    }

    setSaved(true);
    setTimeout(() => setSaved(false), 3000);
  };

  const handleAvatarChange = async (e) => {
    const input = e.target;
    const file = input.files?.[0];
    // Ruhusu kuchagua faili lile lile tena baada ya kosa
    input.value = "";
    if (!file) return;
    setError("");

    if (!file.type.startsWith("image/")) {
      setError(
        lang === "sw" ? "Chagua faili la picha tu." : "Please choose an image file."
      );
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      setError(
        lang === "sw"
          ? "Picha ni kubwa mno (kikomo MB 5)."
          : "Image is too large (limit 5 MB)."
      );
      return;
    }

    const prev = avatar;
    const preview = URL.createObjectURL(file);
    setAvatar(preview);
    const res = await updateAvatarAsync(file);
    URL.revokeObjectURL(preview);
    if (!res.ok) {
      setAvatar(prev);
      setError(
        res.error?.message ||
          (lang === "sw"
            ? "Imeshindwa kupakia picha. Jaribu tena."
            : "Failed to upload photo. Try again.")
      );
    } else {
      setAvatar(res.avatarUrl || null);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <div className="bg-card rounded-xl border border-hairline p-5">
        <h3 className="font-semibold text-primary mb-4 text-center">
          {lang === "sw" ? "Picha ya Wasifu" : "Profile Picture"}
        </h3>
        <div className="flex flex-col items-center gap-4">
          <div className="relative">
            <div className="w-20 h-20 rounded-full bg-gold/10 flex items-center justify-center text-gold-ink font-bold text-3xl overflow-hidden">
              {avatar ? (
                <img src={avatar} alt="" className="w-full h-full object-cover" />
              ) : (
                user.name?.charAt(0) || "U"
              )}
            </div>
            <label className="absolute bottom-0 right-0 w-7 h-7 rounded-full bg-gold text-night flex items-center justify-center cursor-pointer hover:bg-flame transition-colors">
              <Camera size={14} />
              <input
                type="file"
                accept="image/*"
                hidden
                onChange={handleAvatarChange}
              />
            </label>
          </div>
          <div className="text-center">
            <p className="text-sm font-medium text-primary">
              {lang === "sw" ? "Badilisha Picha" : "Change Picture"}
            </p>
            <p className="text-body-sm text-secondary mt-1">
              {lang === "sw"
                ? "JPG, PNG au GIF. Kiwango cha juu 2MB."
                : "JPG, PNG or GIF. Max 2MB."}
            </p>
          </div>
        </div>
      </div>

      <div className="bg-card rounded-xl border border-hairline p-5">
        <h3 className="font-semibold text-primary mb-4 text-center">
          {lang === "sw" ? "Taarifa za Kibinafsi" : "Personal Information"}
        </h3>
        <div className="space-y-4 max-w-md mx-auto">
          <div>
            <label className="block text-body-sm font-semibold text-secondary mb-1.5 text-center">
              {lang === "sw" ? "Jina Kamili" : "Full Name"}
            </label>
            <div className="relative">
              <User
                size={16}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-muted"
              />
              <input
                type="text"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full border border-hairline rounded-lg pl-10 pr-3 py-2.5 text-sm focus:outline-none focus:border-gold focus:ring-2 focus:ring-gold/20 transition-colors text-center"
              />
            </div>
          </div>

          <div>
            <label className="block text-body-sm font-semibold text-secondary mb-1.5 text-center">
              {lang === "sw" ? "Barua Pepe" : "Email"}
            </label>
            <div className="relative">
              <Mail
                size={16}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-muted"
              />
              <input
                type="email"
                value={form.email}
                readOnly
                className="w-full border border-hairline rounded-lg pl-10 pr-3 py-2.5 text-sm bg-page text-secondary focus:outline-none cursor-not-allowed text-center"
              />
            </div>
            <p className="text-body-sm text-muted mt-1 text-center">
              {lang === "sw"
                ? "Barua pepe haiwezi kubadilishwa"
                : "Email cannot be changed"}
            </p>
          </div>

          <div>
            <label className="block text-body-sm font-semibold text-secondary mb-1.5 text-center">
              {lang === "sw" ? "Namba ya Simu" : "Phone Number"}
            </label>
            <div className="relative">
              <Phone
                size={16}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-muted"
              />
              <input
                type="tel"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="w-full border border-hairline rounded-lg pl-10 pr-3 py-2.5 text-sm focus:outline-none focus:border-gold focus:ring-2 focus:ring-gold/20 transition-colors text-center"
              />
            </div>
          </div>

          <div>
            <label className="block text-body-sm font-semibold text-secondary mb-1.5 text-center">
              {lang === "sw" ? "Mahali" : "Location"}
            </label>
            <div className="relative">
              <MapPin
                size={16}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-muted"
              />
              <input
                type="text"
                value={form.location}
                onChange={(e) => setForm({ ...form, location: e.target.value })}
                className="w-full border border-hairline rounded-lg pl-10 pr-3 py-2.5 text-sm focus:outline-none focus:border-gold focus:ring-2 focus:ring-gold/20 transition-colors text-center"
              />
            </div>
          </div>

          <div>
            <label className="block text-body-sm font-semibold text-secondary mb-1.5 text-center">
              {lang === "sw" ? "Kuhusu Mimi" : "About Me"}
            </label>
            <textarea
              rows={4}
              value={form.bio}
              onChange={(e) => setForm({ ...form, bio: e.target.value })}
              className="w-full border border-hairline rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:border-gold focus:ring-2 focus:ring-gold/20 transition-colors resize-none text-center"
              placeholder={
                lang === "sw"
                  ? "Andika kuhusu wewe mwenyewe..."
                  : "Write about yourself..."
              }
            />
          </div>
        </div>
      </div>

      <div className="flex flex-col items-center gap-2">
        {error && (
          <p className="flex items-center gap-1.5 text-sm text-rust">
            <AlertTriangle size={14} />
            {error}
          </p>
        )}
        {saved && (
          <span className="flex items-center gap-1.5 text-sm text-green font-medium">
            <Check size={16} />
            {lang === "sw" ? "Imehifadhiwa!" : "Saved!"}
          </span>
        )}
        <button
          type="submit"
          disabled={saving}
          className="px-6 py-2.5 bg-gold hover:bg-flame text-night rounded-lg font-semibold text-sm transition-colors disabled:opacity-60"
        >
          {saving
            ? lang === "sw"
              ? "Inahifadhi..."
              : "Saving..."
            : lang === "sw"
              ? "Hifadhi Mabadiliko"
              : "Save Changes"}
        </button>
      </div>
    </form>
  );
}

// ============================================================
// SESSIONS CARD
// ============================================================
function SessionsCard({ lang, user }) {
  const t = (sw, en) => (lang === "sw" ? sw : en);
  const [sessions, setSessions] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoadFailed(false);
    (async () => {
      try {
        const data = await securityApi.sessions();
        if (!cancelled) setSessions(Array.isArray(data) ? data : data?.results || []);
      } catch {
        // Usionyeshe "Hakuna vifaa" ikiwa ni kosa la mtandao/backend — ni uongo
        if (!cancelled) { setSessions([]); setLoadFailed(true); }
      }
    })();
    return () => { cancelled = true; };
  }, [user?.id, reloadKey]);

  const revoke = async (id) => {
    if (busy) return;
    setBusy(true); setError("");
    try {
      await securityApi.revokeSession(id);
      setSessions((s) => (s || []).filter((x) => x.id !== id));
    } catch (err) {
      setError(err?.message || t("Imeshindwa kuondoa.", "Failed to revoke."));
    } finally { setBusy(false); }
  };

  const revokeOthers = async () => {
    if (busy) return;
    setBusy(true); setError("");
    try {
      await securityApi.revokeAllOtherSessions({ refresh: getRefreshToken() });
      const data = await securityApi.sessions();
      setSessions(Array.isArray(data) ? data : data?.results || []);
    } catch (err) {
      setError(err?.message || t("Imeshindwa.", "Failed."));
    } finally { setBusy(false); }
  };

  return (
    <div className="bg-card rounded-xl border border-hairline p-5">
      <div className="flex items-center justify-between mb-4 gap-2 flex-wrap">
        <h3 className="font-semibold text-primary">
          {t("Vifaa Vilivyoingia", "Active Sessions")}
        </h3>
        {sessions && sessions.length > 1 && (
          <button onClick={revokeOthers} disabled={busy}
            className="text-xs font-semibold hover:underline disabled:opacity-50"
            style={{ color: COLORS.rust }}>
            {t("Ondoa vingine", "Revoke others")}
          </button>
        )}
      </div>

      {error && (
        <div className="text-xs px-3 py-2 rounded-lg mb-3"
             style={{ background: "rgba(193,80,46,0.1)", color: COLORS.rust }}>
          {error}
        </div>
      )}

      {sessions === null ? (
        <div className="text-center py-4">
          <Loader2 size={18} className="animate-spin inline text-muted" />
        </div>
      ) : loadFailed ? (
        <div className="text-center py-2">
          <p className="text-sm mb-2" style={{ color: COLORS.rust }}>
            {t("Imeshindwa kupakia vifaa vilivyoingia.", "Couldn't load your active sessions.")}
          </p>
          <button
            type="button"
            onClick={() => { setSessions(null); setReloadKey((k) => k + 1); }}
            className="text-xs font-semibold underline text-secondary"
          >
            {t("Jaribu tena", "Try again")}
          </button>
        </div>
      ) : sessions.length === 0 ? (
        <p className="text-sm text-secondary text-center py-2">
          {t("Hakuna vifaa vingine", "No other sessions")}
        </p>
      ) : (
        <div className="flex flex-col gap-2">
          {sessions.map((s) => (
            <div key={s.id}
              className="flex items-center justify-between gap-3 py-2 border-b border-hairline last:border-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-page flex items-center justify-center shrink-0">
                  <Globe size={14} className="text-secondary" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm text-primary truncate">
                    {s.device_name || s.user_agent || t("Kifaa", "Device")}
                  </p>
                  <p className="text-xs text-muted truncate">
                    {s.ip_address || ""}
                    {s.last_seen ? ` · ${new Date(s.last_seen).toLocaleString()}` : ""}
                  </p>
                </div>
              </div>
              {s.is_current ? (
                <span className="text-xs font-medium px-2 py-1 rounded-full shrink-0"
                      style={{ background: `${COLORS.green}15`, color: COLORS.green }}>
                  {t("Kifaa hiki", "This device")}
                </span>
              ) : (
                <button onClick={() => revoke(s.id)} disabled={busy}
                  className="text-xs font-semibold hover:underline disabled:opacity-50"
                  style={{ color: COLORS.rust }}>
                  {t("Ondoa", "Revoke")}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ============================================================
// SECURITY TAB
// ============================================================
function DataExportButton({ lang }) {
  const t = (sw, en) => (lang === "sw" ? sw : en);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [direct, setDirect] = useState(false); // true = kiungo kimepatikana moja kwa moja
  const [downloadUrl, setDownloadUrl] = useState("");
  const [error, setError] = useState("");
  const handle = async () => {
    if (busy) return;
    setBusy(true); setError(""); setDone(false); setDirect(false); setDownloadUrl("");
    try {
      const res = await securityApi.exportData();
      if (res?.url) {
        // window.open baada ya await mara nyingi huzuiwa na popup blocker,
        // kwa hiyo pia tunaonyesha kiungo cha kubonyeza.
        window.open(res.url, "_blank", "noopener,noreferrer");
        setDownloadUrl(res.url);
        setDirect(true);
      }
      setDone(true);
    } catch (err) {
      setError(
        err?.status === 404 || err?.status === 405
          ? t("Huduma ya kupakua data bado haipatikani.", "Data export isn't available yet.")
          : err?.status === 429
            ? t("Umeomba mara nyingi. Jaribu tena baadaye.", "Too many requests. Try again later.")
            : err?.message || t("Imeshindwa.", "Failed.")
      );
    } finally { setBusy(false); }
  };
  return (
    <div className="bg-card rounded-xl border border-hairline p-5">
      <h3 className="font-semibold text-primary mb-2">
        {t("Pakua Data Yangu", "Download My Data")}
      </h3>
      <p className="text-body-sm text-secondary mb-3">
        {t("Pakua nakala ya taarifa zote tulizohifadhi kukuhusu.",
           "Download a copy of all information we hold about you.")}
      </p>
      <button onClick={handle} disabled={busy}
        style={{ background: COLORS.green, color: "white" }}
        className="w-full py-2.5 rounded-lg text-sm font-semibold disabled:opacity-60">
        {busy ? t("Inaandaa...", "Preparing...") :
         done ? t("Imeombwa ✓", "Requested ✓") :
                t("Pakua Data", "Download Data")}
      </button>
      {done && (
        <p className="text-xs mt-2 text-center"
           style={{ color: COLORS.green }}>
          {direct
            ? t("Upakuaji umeanza kwenye dirisha jipya.",
                "Your download opened in a new window.")
            : t("Ombi limepokelewa. Angalia barua pepe yako kwa kiungo cha kupakua (inaweza kuchukua dakika chache).",
                "Request received. Check your email for a download link (it may take a few minutes).")}
        </p>
      )}
      {downloadUrl && (
        <p className="text-xs mt-2 text-center">
          <a href={downloadUrl} target="_blank" rel="noopener noreferrer"
             className="underline" style={{ color: COLORS.green }}>
            {t("Kiungo hakijafunguka? Bonyeza hapa kupakua.",
               "Didn't open? Click here to download.")}
          </a>
        </p>
      )}
      {error && (
        <p className="text-xs mt-2 text-center"
           style={{ color: COLORS.rust }}>{error}</p>
      )}
    </div>
  );
}

function SecurityTab({ lang, user }) {
  const navigate = useNavigate();
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [form, setForm] = useState({ current: "", new: "", confirm: "" });
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const t = (sw, en) => (lang === "sw" ? sw : en);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");

    if (!form.current || !form.new || !form.confirm) {
      setError(lang === "sw" ? "Jaza sehemu zote" : "Fill all fields");
      return;
    }
    if (form.new.length < 6) {
      setError(
        lang === "sw"
          ? "Nenosiri lazima liwe na herufi 6 au zaidi"
          : "Password must be at least 6 characters"
      );
      return;
    }
    if (form.new !== form.confirm) {
      setError(lang === "sw" ? "Nenosiri hazifanani" : "Passwords don't match");
      return;
    }

    setSaving(true);
    const res = await changePasswordAsync({
      currentPassword: form.current,
      newPassword: form.new,
      confirmPassword: form.confirm,
    });
    setSaving(false);

    if (!res.ok) {
      const err = res.error;
      const firstFieldError =
        err?.data && typeof err.data === "object" && !err.data.detail
          ? Object.values(err.data).flat().find((v) => typeof v === "string")
          : null;
      setError(
        err?.data?.detail ||
          firstFieldError ||
          err?.message ||
          (lang === "sw"
            ? "Imeshindwa kubadilisha nenosiri"
            : "Failed to change password")
      );
      return;
    }

    setSaved(true);
    setForm({ current: "", new: "", confirm: "" });
    setTimeout(() => setSaved(false), 3000);
  };

  const handleDeleteAccount = async (payload) => {
    setDeleting(true);
    const res = await deleteAccountAsync(payload);
    setDeleting(false);

    if (res.ok) {
      await logoutAsync();
      navigate("/");
    }
    // Kosa linaonyeshwa ndani ya modal (si alert)
    return res;
  };

  const handleRequestDeleteOtp = () => requestDeleteAccountOtpAsync();

  return (
    <div className="space-y-6">
      {user?.hasPassword === false ? (
        <div className="bg-card rounded-xl border border-hairline p-5 text-center">
          <div
            className="w-10 h-10 rounded-lg flex items-center justify-center mx-auto mb-3"
            style={{ background: `${COLORS.green}15` }}
          >
            <Lock size={18} color={COLORS.green} />
          </div>
          <h3 className="font-semibold text-primary mb-1">
            {lang === "sw" ? "Nenosiri" : "Password"}
          </h3>
          <p className="text-sm text-secondary max-w-md mx-auto">
            {lang === "sw"
              ? "Uliingia kwa Google/Apple, kwa hiyo akaunti yako haina nenosiri la kubadilisha. Ukitaka kuweka nenosiri, tumia \"Umesahau nenosiri\" kwenye ukurasa wa kuingia."
              : "You signed in with Google/Apple, so your account has no password to change. To set one, use \"Forgot password\" on the login page."}
          </p>
        </div>
      ) : (
        <form
          onSubmit={handleSubmit}
          className="bg-card rounded-xl border border-hairline p-5"
        >
          <h3 className="font-semibold text-primary mb-4 text-center">
            {lang === "sw" ? "Badilisha Nenosiri" : "Change Password"}
          </h3>
          <div className="space-y-4 max-w-md mx-auto">
            <div>
              <label className="block text-body-sm font-semibold text-secondary mb-1.5 text-center">
                {lang === "sw" ? "Nenosiri la Sasa" : "Current Password"}
              </label>
              <div className="relative">
                <Lock
                  size={16}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-muted"
                />
                <input
                  type={showCurrent ? "text" : "password"}
                  value={form.current}
                  onChange={(e) => setForm({ ...form, current: e.target.value })}
                  className="w-full border border-hairline rounded-lg pl-10 pr-10 py-2.5 text-sm focus:outline-none focus:border-gold focus:ring-2 focus:ring-gold/20 transition-colors text-center"
                />
                <button
                  type="button"
                  onClick={() => setShowCurrent(!showCurrent)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted hover:text-secondary"
                >
                  {showCurrent ? <Eye size={16} /> : <EyeOff size={16} />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-body-sm font-semibold text-secondary mb-1.5 text-center">
                {lang === "sw" ? "Nenosiri Jipya" : "New Password"}
              </label>
              <div className="relative">
                <Lock
                  size={16}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-muted"
                />
                <input
                  type={showNew ? "text" : "password"}
                  value={form.new}
                  onChange={(e) => setForm({ ...form, new: e.target.value })}
                  className="w-full border border-hairline rounded-lg pl-10 pr-10 py-2.5 text-sm focus:outline-none focus:border-gold focus:ring-2 focus:ring-gold/20 transition-colors text-center"
                />
                <button
                  type="button"
                  onClick={() => setShowNew(!showNew)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted hover:text-secondary"
                >
                  {showNew ? <Eye size={16} /> : <EyeOff size={16} />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-body-sm font-semibold text-secondary mb-1.5 text-center">
                {lang === "sw" ? "Thibitisha Nenosiri Jipya" : "Confirm New Password"}
              </label>
              <div className="relative">
                <Lock
                  size={16}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-muted"
                />
                <input
                  type={showConfirm ? "text" : "password"}
                  value={form.confirm}
                  onChange={(e) => setForm({ ...form, confirm: e.target.value })}
                  className="w-full border border-hairline rounded-lg pl-10 pr-10 py-2.5 text-sm focus:outline-none focus:border-gold focus:ring-2 focus:ring-gold/20 transition-colors text-center"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirm(!showConfirm)}
                                 className="absolute right-3 top-1/2 -translate-y-1/2 text-muted hover:text-secondary"
                >
                  {showConfirm ? <Eye size={16} /> : <EyeOff size={16} />}
                </button>
              </div>
            </div>

            {error && (
              <p className="text-sm text-rust flex items-center justify-center gap-1.5">
                <AlertTriangle size={14} />
                {error}
              </p>
            )}

            {saved && (
              <p className="text-sm text-green flex items-center justify-center gap-1.5">
                <Check size={16} />
                {lang === "sw" ? "Nenosiri limebadilishwa!" : "Password changed!"}
              </p>
            )}

            <button
              type="submit"
              disabled={saving}
              className="w-full px-6 py-2.5 bg-gold hover:bg-flame text-night rounded-lg font-semibold text-sm transition-colors disabled:opacity-60 flex items-center justify-center gap-1.5"
            >
              {saving ? (
                <>
                  <Loader2 size={14} className="animate-spin" />
                  {lang === "sw" ? "Inabadilisha..." : "Changing..."}
                </>
              ) : lang === "sw" ? (
                "Badilisha Nenosiri"
              ) : (
                "Change Password"
              )}
            </button>
          </div>
        </form>
      )}

      {!(
        user?.role === "Admin" ||
        user?.role === "admin" ||
        user?.isStaff === true ||
        user?.is_staff === true ||
        user?.isSuperuser === true ||
        user?.is_superuser === true
      ) && <TwoFactorCard lang={lang} user={user} />}

      <SessionsCard lang={lang} user={user} />

      <DataExportButton lang={lang} />

      {(() => {
        const isUserAdmin =
          user?.role === "Admin" ||
          user?.role === "admin" ||
          user?.isStaff === true ||
          user?.is_staff === true ||
          user?.isSuperuser === true ||
          user?.is_superuser === true;

        if (isUserAdmin) {
          return (
            <div className="bg-card rounded-xl border border-gold/30 p-5">
              <h3 className="font-semibold text-gold-ink mb-4 flex items-center justify-center gap-2 text-center">
                <Shield size={18} />
                {lang === "sw" ? "Akaunti ya Admin" : "Admin Account"}
              </h3>
              <div className="text-center">
                <p className="text-sm text-secondary leading-relaxed max-w-md mx-auto">
                  {lang === "sw"
                    ? "Akaunti za Admin haziwezi kufutwa kupitia UI. Wasiliana na Super Admin mwingine ili kufuta akaunti yako."
                    : "Admin accounts cannot be deleted via UI. Contact another Super Admin to delete your account."}
                </p>
              </div>
            </div>
          );
        }

        return (
          <div className="bg-card rounded-xl border border-rust/30 p-5">
            <h3 className="font-semibold text-rust mb-4 flex items-center justify-center gap-2 text-center">
              <AlertTriangle size={18} />
              {lang === "sw" ? "Eneo la Hatari" : "Danger Zone"}
            </h3>
            <div className="space-y-3">
              <div className="flex flex-col items-center text-center gap-3">
                <div>
                  <p className="text-sm font-medium text-primary">
                    {lang === "sw" ? "Futa Akaunti" : "Delete Account"}
                  </p>
                  <p className="text-body-sm text-secondary mt-0.5">
                    {lang === "sw"
                      ? "Hii itafuta akaunti yako na taarifa zote kabisa"
                      : "This will permanently delete your account and all data"}
                  </p>
                </div>
                <button
                  onClick={() => setShowDeleteModal(true)}
                  className="px-4 py-2 border border-rust text-rust rounded-lg text-sm font-medium hover:bg-rust/5 transition-colors flex items-center gap-1.5"
                >
                  <Trash2 size={14} />
                  {lang === "sw" ? "Futa Akaunti" : "Delete Account"}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {showDeleteModal && (
        <DeleteAccountModal
          lang={lang}
          deleting={deleting}
          onClose={() => setShowDeleteModal(false)}
          onConfirm={handleDeleteAccount}
          onRequestOtp={handleRequestDeleteOtp}
          hasPassword={user?.hasPassword !== false}
          twoFactorEnabled={!!user?.twoFactorEnabled}
        />
      )}
    </div>
  );
}

// ============================================================
// NOTIFICATIONS TAB — API-backed
// ============================================================
// Toggle iko nje ya NotificationsTab ili isitengenezwe upya (remount)
// kila render — vinginevyo animation na focus vinapotea.
function Toggle({ checked, onChange, label }) {
  return (
    <button
      type="button"
      onClick={onChange}
      className={`relative w-11 h-6 rounded-full transition-colors ${
        checked ? "bg-gold" : "bg-hairline"
      }`}
      role="switch"
      aria-checked={checked}
      aria-label={label}
    >
      <span
        className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
          checked ? "translate-x-5" : "translate-x-0"
        }`}
      />
    </button>
  );
}

function NotificationsTab({ lang }) {
  const DEFAULT_PREFS = {
    email_deals: true,
    email_properties: true,
    email_promotions: false,
    email_newsletter: true,
    push_deals: true,
    push_properties: true,
    push_promotions: false,
  };

  const [settings, setSettings] = useState(DEFAULT_PREFS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    (async () => {
      const r = await fetchNotificationPrefs(ctrl.signal);
      if (r.aborted) return;
      if (r.ok && r.data) {
        setSettings({ ...DEFAULT_PREFS, ...r.data });
      } else if (r.error) {
        setError(
          lang === "sw"
            ? "Imeshindwa kupakia mipangilio kutoka kwenye seva"
            : "Could not load settings from the server"
        );
      }
      setLoading(false);
    })();
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggle = async (key) => {
    const nextValue = !settings[key];
    setSettings((s) => ({ ...s, [key]: nextValue }));
    setError("");
    const r = await saveNotificationPrefs({ [key]: nextValue });
    if (r.ok) {
      setSaved(true);
      setTimeout(() => setSaved(false), 1500);
    } else {
      // Rudisha ufunguo huo tu (si mabadiliko ya funguo nyingine)
      setSettings((s) => ({ ...s, [key]: !nextValue }));
      setError(
        lang === "sw"
          ? "Imeshindwa kuhifadhi mabadiliko"
          : "Failed to save change"
      );
    }
  };

  const sections = [
    {
      title: lang === "sw" ? "Barua Pepe" : "Email",
      items: [
        { key: "email_deals", label: lang === "sw" ? "Vyumba vya majadiliano" : "Deal Room" },
        { key: "email_properties", label: lang === "sw" ? "Mali" : "Listings" },
        { key: "email_promotions", label: lang === "sw" ? "Matangazo" : "Promotions" },
        { key: "email_newsletter", label: lang === "sw" ? "Newsletter" : "Newsletter" },
      ],
    },
    {
      title: lang === "sw" ? "Arifa za Push" : "Push Notifications",
      items: [
        { key: "push_deals", label: lang === "sw" ? "Vyumba vya majadiliano" : "Deal Room" },
        { key: "push_properties", label: lang === "sw" ? "Mali" : "Listings" },
        { key: "push_promotions", label: lang === "sw" ? "Matangazo" : "Promotions" },
      ],
    },
  ];

  if (loading) {
    return (
      <div className="flex flex-col items-center gap-3 py-8">
        <Loader2 size={20} className="animate-spin text-secondary" />
        <p className="text-sm text-secondary">
          {lang === "sw" ? "Inapakia mipangilio..." : "Loading settings..."}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <p className="text-xs text-secondary text-center">
        {lang === "sw"
          ? "Arifa za ndani ya app (kengele) huonekana kila wakati. Hapa unachagua barua pepe na push tu."
          : "In-app notifications (the bell) always appear. Here you only choose email and push."}
      </p>
      {sections.map((section) => (
        <div
          key={section.title}
          className="bg-card rounded-xl border border-hairline p-5"
        >
          <h3 className="font-semibold text-primary mb-4 text-center">
            {section.title}
          </h3>
          <div className="space-y-3">
            {section.items.map((item) => (
              <div key={item.key} className="flex items-center justify-between">
                <span className="text-sm text-secondary">{item.label}</span>
                <Toggle
                  checked={!!settings[item.key]}
                  onChange={() => toggle(item.key)}
                  label={item.label}
                />
              </div>
            ))}
          </div>
        </div>
      ))}

      {error && (
        <p className="text-sm text-rust text-center">{error}</p>
      )}

      {saved && (
        <p className="text-sm text-green text-center flex items-center justify-center gap-1.5">
          <Check size={14} />
          {lang === "sw" ? "Imehifadhiwa" : "Saved"}
        </p>
      )}
    </div>
  );
}

// ============================================================
// PREFERENCES TAB — API-backed
// ============================================================
function PreferencesTab({ lang, setLang }) {
  const DEFAULT_PREFS = {
    language: lang,
    currency: "TZS",
    region: "Dar es Salaam",
    showPhone: true,
    showEmail: false,
  };

  const [prefs, setPrefs] = useState(DEFAULT_PREFS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const ctrl = new AbortController();
    (async () => {
      const r = await fetchPreferences(ctrl.signal);
      if (r.aborted) return;
      if (r.ok) {
        const clean = Object.fromEntries(
          Object.entries(r.data).filter(([, v]) => v !== undefined && v !== null)
        );
        setPrefs((prev) => ({ ...prev, ...clean }));
        if (clean.language && clean.language !== lang && setLang) {
          setLang(clean.language);
        }
      } else {
        setError(
          lang === "sw"
            ? "Imeshindwa kupakia mapendeleo"
            : "Failed to load preferences"
        );
      }
      setLoading(false);
    })();
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleLanguageChange = async (value) => {
    const previous = prefs.language;
    setPrefs((p) => ({ ...p, language: value }));
    if (setLang) setLang(value);
    // Hifadhi lugha mara moja (PATCH ya sehemu): vinginevyo kufungua tena
    // tab hii kunarudisha lugha ya zamani kutoka server.
    const r = await savePreferences({ language: value });
    if (!r.ok) {
      setPrefs((p) => ({ ...p, language: previous }));
      if (setLang) setLang(previous);
      setError(
        lang === "sw"
          ? "Imeshindwa kuhifadhi lugha"
          : "Failed to save language"
      );
    }
  };

  const handleSave = async () => {
    setError("");
    setSaving(true);
    const r = await savePreferences(prefs);
    setSaving(false);
    if (!r.ok) {
      setError(
        r.error?.data?.detail ||
          (lang === "sw"
            ? "Imeshindwa kuhifadhi mapendeleo"
            : "Failed to save preferences")
      );
      return;
    }
    setSaved(true);
    setTimeout(() => setSaved(false), 3000);
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center gap-3 py-8">
        <Loader2 size={20} className="animate-spin text-secondary" />
        <p className="text-sm text-secondary">
          {lang === "sw" ? "Inapakia mapendeleo..." : "Loading preferences..."}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="bg-card rounded-xl border border-hairline p-5">
        <h3 className="font-semibold text-primary mb-4 text-center">
          {lang === "sw" ? "Mapendeleo ya Jumla" : "General Preferences"}
        </h3>
        <div className="space-y-4 max-w-md mx-auto">
          <div>
            <label className="block text-body-sm font-semibold text-secondary mb-1.5 text-center">
              {lang === "sw" ? "Lugha" : "Language"}
            </label>
            <select
              value={prefs.language}
              onChange={(e) => handleLanguageChange(e.target.value)}
              className="w-full border border-hairline rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:border-gold text-center"
            >
              <option value="sw">Kiswahili</option>
              <option value="en">English</option>
            </select>
          </div>

          <div>
            <label className="block text-body-sm font-semibold text-secondary mb-1.5 text-center">
              {lang === "sw" ? "Sarafu" : "Currency"}
            </label>
            <select
              value={prefs.currency}
              onChange={(e) => setPrefs({ ...prefs, currency: e.target.value })}
              className="w-full border border-hairline rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:border-gold text-center"
            >
              <option value="TZS">TZS - Tanzania Shilling</option>
              <option value="USD">USD - US Dollar</option>
            </select>
          </div>

          <div>
            <label className="block text-body-sm font-semibold text-secondary mb-1.5 text-center">
              {lang === "sw" ? "Mkoa wa Default" : "Default Region"}
            </label>
            <select
              value={prefs.region}
              onChange={(e) => setPrefs({ ...prefs, region: e.target.value })}
              className="w-full border border-hairline rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:border-gold text-center"
            >
              {REGIONS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      <div className="bg-card rounded-xl border border-hairline p-5">
        <h3 className="font-semibold text-primary mb-4 text-center">
          {lang === "sw" ? "Faragha" : "Privacy"}
        </h3>
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-secondary">
                {lang === "sw" ? "Onyesha Namba ya Simu" : "Show Phone Number"}
              </p>
              <p className="text-body-sm text-secondary mt-0.5">
                {lang === "sw"
                  ? "Watumiaji wengine wanaweza kuona namba yako"
                  : "Other users can see your phone number"}
              </p>
            </div>
            <button
              onClick={() => setPrefs({ ...prefs, showPhone: !prefs.showPhone })}
              className={`relative w-11 h-6 rounded-full transition-colors ${
                prefs.showPhone ? "bg-gold" : "bg-hairline"
              }`}
            >
              <span
                className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                  prefs.showPhone ? "translate-x-5" : "translate-x-0"
                }`}
              />
            </button>
          </div>

          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-secondary">
                {lang === "sw" ? "Onyesha Barua Pepe" : "Show Email"}
              </p>
              <p className="text-body-sm text-secondary mt-0.5">
                {lang === "sw"
                  ? "Watumiaji wengine wanaweza kuona barua pepe yako"
                  : "Other users can see your email"}
              </p>
            </div>
            <button
              onClick={() => setPrefs({ ...prefs, showEmail: !prefs.showEmail })}
              className={`relative w-11 h-6 rounded-full transition-colors ${
                prefs.showEmail ? "bg-gold" : "bg-hairline"
              }`}
            >
              <span
                className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                  prefs.showEmail ? "translate-x-5" : "translate-x-0"
                }`}
              />
            </button>
          </div>
        </div>
      </div>

      <div className="flex flex-col items-center gap-2">
        {error && (
          <p className="flex items-center gap-1.5 text-sm text-rust">
            <AlertTriangle size={14} />
            {error}
          </p>
        )}
        {saved && (
          <span className="flex items-center gap-1.5 text-sm text-green font-medium">
            <Check size={16} />
            {lang === "sw" ? "Imehifadhiwa!" : "Saved!"}
          </span>
        )}
        <button
          onClick={handleSave}
          disabled={saving}
          className="px-6 py-2.5 bg-gold hover:bg-flame text-night rounded-lg font-semibold text-sm transition-colors disabled:opacity-60"
        >
          {saving
            ? lang === "sw"
              ? "Inahifadhi..."
              : "Saving..."
            : lang === "sw"
              ? "Hifadhi Mapendeleo"
              : "Save Preferences"}
        </button>
      </div>
    </div>
  );
}

// ============================================================
// MAIN COMPONENT
// ============================================================
export default function ProfilePage() {
  const { user, isLoading } = useAuth();
  const { lang, setLang } = useLanguage();
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState("overview");
  const tabsRef = useRef(null);
  const [showScrollLeft, setShowScrollLeft] = useState(false);

  useEffect(() => {
    const el = tabsRef.current;
    if (!el) return;

    const handleScroll = () => {
      setShowScrollLeft(el.scrollLeft > 10);
    };

    el.addEventListener("scroll", handleScroll);
    return () => el.removeEventListener("scroll", handleScroll);
    // Tabs hazipo wakati wa isLoading / !user, kwa hiyo tuunganishe tena
    // zinapoonekana.
  }, [isLoading, !!user]);

  const dashboardSide = useDashboardSide();
  const [viewMode, setViewModeState] = useState(dashboardSide);

  useEffect(() => {
    setViewModeState(dashboardSide);
  }, [dashboardSide]);

  useEffect(() => {
    if (user?.id) {
      refreshUserAsync();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  useEffect(() => {
    const onRefresh = () => {
      if (user?.id) refreshUserAsync();
    };
    window.addEventListener("sokomkononi:verifications-updated", onRefresh);
    window.addEventListener("sokomkononi:auth-updated", onRefresh);
    return () => {
      window.removeEventListener("sokomkononi:verifications-updated", onRefresh);
      window.removeEventListener("sokomkononi:auth-updated", onRefresh);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const handleLogout = async () => {
    await logoutAsync();
    navigate("/login");
  };

  if (isLoading) {
    return <PageLoader lang={lang} />;
  }

  if (!user) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <p className="text-secondary">
            {lang === "sw" ? "Tafadhali ingia kwanza" : "Please login first"}
          </p>
          <Link
            to="/login"
            className="mt-4 inline-block px-5 py-2 bg-gold text-night rounded-lg font-semibold text-sm"
          >
            {lang === "sw" ? "Ingia" : "Login"}
          </Link>
        </div>
      </div>
    );
  }

  const avatarUrl = user.avatar || user.avatarUrl || user.avatar_url || null;

 const isAdminUser =
  user.isStaff === true ||
  user.is_staff === true ||
  user.isSuperuser === true ||
  user.is_superuser === true ||
  user.role === "Admin" ||
  user.role === "admin";

const verifiedLabel = (() => {
  if (!user.isVerified) return null;
  // Admin: beji ya nafasi yao — sio seller/buyer.
  if (isAdminUser) {
    return lang === "sw" ? "Admin — Amethibitishwa" : "Admin — Verified";
  }
  const role = user.currentRole || "neither";
  if (role === "both") {
    return lang === "sw"
      ? "Amethibitishwa (Seller & Buyer)"
      : "Verified (Seller & Buyer)";
  }
  if (role === "seller") {
    return lang === "sw" ? "Amethibitishwa kama Muuzaji" : "Verified Seller";
  }
  if (role === "buyer") {
    return lang === "sw" ? "Amethibitishwa kama Mnunuzi" : "Verified Buyer";
  }
  return lang === "sw" ? "Amethibitishwa" : "Verified";
})();

  return (
    <div className="min-h-screen bg-page">
      <Navbar />

      <section className="dark-surface bg-night text-white py-12 px-4">
        <div className="max-w-5xl mx-auto">
          <div className="flex flex-col items-center text-center gap-4">
            <div className="relative flex-shrink-0">
              <div className="w-24 h-24 rounded-full bg-gold flex items-center justify-center text-night font-bold text-4xl overflow-hidden">
                {avatarUrl ? (
                  <img
                    src={avatarUrl}
                    alt=""
                    className="w-full h-full object-cover"
                  />
                ) : (
                  user.name?.charAt(0) || "U"
                )}
              </div>
              {user.isVerified && (
                <div className="absolute bottom-0 right-0 w-7 h-7 rounded-full bg-green flex items-center justify-center border-2 border-night">
                  <Check size={14} color="white" />
                </div>
              )}
            </div>

            <div>
              <h1 className="text-2xl sm:text-3xl font-bold">
                {user.name || "User"}
              </h1>
              <p className="text-white/60 text-sm mt-1">{user.email || "—"}</p>
              <div className="flex items-center justify-center gap-3 mt-3 flex-wrap">
                {user.isVerified && verifiedLabel && (
                  <span className="text-body-sm font-medium bg-green text-white px-3 py-1 rounded-full flex items-center gap-1">
                    <Shield size={12} />
                    {verifiedLabel}
                  </span>
                )}
              </div>
            </div>

            {/* Badge switching (zisibonyezwe) */}
            <div className="flex items-center gap-1 bg-white/10 p-1 rounded-xl">
              <span
                className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold ${
                  viewMode === "seller"
                    ? "bg-gold text-night"
                    : "text-white/50"
                }`}
              >
                <Tag size={14} />
                {lang === "sw" ? "Muuzaji" : "Seller"}
              </span>
              <span
                className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold ${
                  viewMode === "buyer"
                    ? "bg-gold text-night"
                    : "text-white/50"
                }`}
              >
                <ShoppingBag size={14} />
                {lang === "sw" ? "Mnunuzi" : "Buyer"}
              </span>
            </div>

            {/* WhatsApp + Logout */}
            <div className="flex items-center gap-2 flex-wrap justify-center">
              {user.phone && (
                <a
                  href={`https://wa.me/${String(user.phone).replace(/\D/g, "")}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-2 px-4 py-2 bg-[#25D366] hover:brightness-95 rounded-lg text-sm font-semibold text-white transition"
                >
                  <WhatsAppIcon size={16} />
                  WhatsApp
                </a>
              )}
              <button
                onClick={handleLogout}
                className="flex items-center gap-2 px-4 py-2 border border-white/20 hover:bg-white/10 rounded-lg text-sm font-medium text-white/80 hover:text-white transition-colors"
              >
                <LogOut size={16} />
                {lang === "sw" ? "Toka" : "Logout"}
              </button>
            </div>
          </div>
        </div>
      </section>

      <div className="bg-card border-b border-hairline sticky top-16 z-40">
        <div className="max-w-5xl mx-auto px-4 relative">
          <div
            ref={tabsRef}
            className="flex overflow-x-auto -mb-px"
            style={{
              scrollbarWidth: "thin",
              WebkitOverflowScrolling: "touch",
              scrollBehavior: "smooth",
              overscrollBehaviorX: "contain",
            }}
          >
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center gap-2 px-4 py-3.5 text-sm font-medium whitespace-nowrap border-b-2 transition-colors ${
                    isActive
                      ? "border-gold text-gold-ink"
                      : "border-transparent text-secondary hover:text-secondary"
                  }`}
                >
                  <Icon size={16} />
                  {tab.label[lang]}
                </button>
              );
            })}
          </div>

          {showScrollLeft && (
            <button
              onClick={() => {
                if (tabsRef.current) {
                  tabsRef.current.scrollTo({ left: 0, behavior: "smooth" });
                }
              }}
              className="sm:hidden fixed bottom-20 left-4 z-40 bg-card border border-hairline rounded-full p-2 shadow-lg"
              aria-label={lang === "sw" ? "Rudi kushoto" : "Scroll left"}
            >
              <ChevronLeft size={18} />
            </button>
          )}
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-4 py-6">
        {activeTab === "overview" && (
          <OverviewTab user={user} lang={lang} />
        )}
        {activeTab === "edit" && <EditProfileTab user={user} lang={lang} />}
        {activeTab === "security" && <SecurityTab lang={lang} user={user} />}
        {activeTab === "notifications" && <NotificationsTab lang={lang} />}
        {activeTab === "preferences" && (
          <PreferencesTab lang={lang} setLang={setLang} />
        )}
      </div>

      <Footer />
      <BottomNav />
    </div>
  );
}