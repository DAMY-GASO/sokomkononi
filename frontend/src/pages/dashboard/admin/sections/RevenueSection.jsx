// ============================================================
// RevenueSection.jsx — fully backend-synced
// Flat fees: listing, reservation (tiers), success.
// Packages: boost, leading, advertisement.
//
// FIX #1: Hydrate MARA MOJA tu kwenye mount (si kwenye hook).
// FIX #2: ToggleSwitch inaonyesha "INAPAKIA..." hadi loaded === true.
// FIX #8: safeStr() — hakuna object inayofika kwenye JSX (React Error #31).
// FIX #9: orphan ni derived (isFeeConfigOrphan) — fee rules halali
//            hazifichwi kwa sababu categories zilihydrate baada ya fee rules.
// FIX #10: addFeeConfigAsync HAIWEKI is_active kwenye PATCH (upsert).
// FIX #11: Bei ya mali (preview) inaonyesha comma — type="text" +
//            inputMode="numeric" + applyFormattedInput (cursor-safe).
// Refresh button inatumia forceRefresh() kwa stores zote.
// ============================================================
import React, { useState, useRef, useEffect } from "react";
import {
  Home, Clock, Rocket, Search, Smartphone, Plus, AlertTriangle,
  Pencil, Info, Loader2, RefreshCw, Trash2, TrendingUp, Eye, History,
} from "lucide-react";
import { COLORS, timeAgo } from "../shared/constants.js";
import { useAuditLogs, AUDIT_ACTIONS } from "../../../../config/auditLogsStore.js";
import SectionHeader from "../shared/SectionHeader.jsx";
import EditableAmount from "../components/Revenue/EditableAmount.jsx";
import EditablePercent from "../components/Revenue/EditablePercent.jsx";
import EditableNumber from "../components/Revenue/EditableNumber.jsx";
import PackageRow from "../components/Revenue/PackageRow.jsx";
import { useLanguage } from "../../../../context/LanguageContext.jsx";
import {
  useReservationSettings,
  useReservationTiers,
  toggleReservationFeeAsync,
  addReservationTierAsync,
  updateReservationTierAsync,
  removeReservationTierAsync,
  toggleReservationTierAsync,
  hydrateReservationFromApi,
} from "../../../../config/feePolicy.js";
import {
  useListingFeeConfigs, updateListingFeeConfigAsync, addFeeConfigAsync,
  hydrateListingFeeConfigsFromApi, removeFeeConfigAsync,
  updateListingFeeFlatAsync,
  updateListingFeeModeAsync, toggleListingFeeActiveAsync,
  isFeeConfigOrphan,   // FIX #9
} from "../../../../config/listingFeeStore.js";
import {
  useLeadingFeeConfig,
  toggleLeadingFeeAsync,
  hydrateLeadingFeeFromApi,
} from "../../../../config/leadingFeeStore.js";
import {
  useLeadingPackages,
  hydrateLeadingPackagesFromApi,
  addLeadingPackageAsync,
  removeLeadingPackageAsync,
  toggleLeadingPackageAsync,
  renameLeadingPackageAsync,
  updateLeadingPackageAsync,
} from "../../../../config/leadingPackagesStore.js";
import {
  useAdvertisementFeeConfig,
  toggleAdvertisementFeeAsync,
  hydrateAdvertisementFeeFromApi,
} from "../../../../config/advertisementFeeStore.js";
import {
  useAdvertisementPackages,
  hydrateAdvertisementPackagesFromApi,
  addAdvertisementPackageAsync,
  removeAdvertisementPackageAsync,
  toggleAdvertisementPackageAsync,
  renameAdvertisementPackageAsync,
  updateAdvertisementPackageAsync,
} from "../../../../config/advertisementPackagesStore.js";
import {
  useSuccessFeeConfig, updateSuccessFeeAsync, toggleSuccessFeeAsync,
  hydrateSuccessFeeFromApi,
} from "../../../../config/successFeeStore.js";
import {
  useBoostPackages,
  hydrateBoostPackagesFromApi,
  updateBoostPackagePriceAsync,
  toggleBoostPackageActiveAsync,
  removeBoostPackageAsync,
  renameBoostPackageAsync,
  addBoostPackageAsync,
  updateBoostPackageAsync,
} from "../../../../config/boostPackagesStore.js";
import {
  useBoostFee,
  hydrateBoostFeeFromApi,
  toggleBoostFeeAsync,
} from "../../../../config/boostFeeStore.js";
import {
  useActiveCategories, getCategory, getCategoryIcon,
} from "../../../../config/categoriesStore.js";
import { CHART } from "../shared/chartColors.js";

// ── SAFE HELPERS — hakuna object inayoweza kufika kwenye JSX ──
function safeStr(v, lang) {
  if (v == null) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return "";
  if (typeof v === "object") {
    if (lang && typeof v[lang] === "string") return v[lang];
    if (typeof v.sw === "string") return v.sw;
    if (typeof v.en === "string") return v.en;
    if (typeof v.name === "string") return v.name;
    if (typeof v.slug === "string") return v.slug;
    if (typeof v.key === "string") return v.key;
  }
  return "";
}

function getLocalized(field, lang) {
  return safeStr(field, lang);
}

// ── NUMBER FORMATTING HELPERS (comma kila baada ya tarakimu 3) ──
function formatWithCommas(value) {
  if (value === "" || value === null || value === undefined) return "";
  const digits = String(value).replace(/[^0-9]/g, "");
  if (!digits) return "";
  return Number(digits).toLocaleString("en-US");
}

// Inaandika formatted value na kurekebisha cursor position.
function applyFormattedInput(e, setter) {
  const input = e.target;
  const cursorPos = input.selectionStart ?? 0;
  const oldValue = input.value;
  const raw = oldValue.replace(/[^0-9]/g, "");

  // Tarakimu ngapi zilizopo upande wa kushoto wa cursor
  const digitsBeforeCursor = oldValue
    .slice(0, cursorPos)
    .replace(/[^0-9]/g, "").length;

  const formatted = raw ? Number(raw).toLocaleString("en-US") : "";
  setter(formatted);

  requestAnimationFrame(() => {
    if (!input) return;
    let newPos = 0;
    let seen = 0;
    for (let i = 0; i < formatted.length; i++) {
      if (/\d/.test(formatted[i])) {
        if (seen === digitsBeforeCursor) break;
        seen++;
      }
      newPos = i + 1;
    }
    if (digitsBeforeCursor >= raw.length) newPos = formatted.length;
    try {
      input.setSelectionRange(newPos, newPos);
    } catch (_) {
      /* input might be unmounted */
    }
  });
}

function RevenueCard({ accentColor, children }) {
  return (
    <div
      className="bg-card rounded-xl border-2 p-4 sm:p-5 transition-all hover:shadow-md"
      style={{ borderColor: `${accentColor}30` }}
    >
      {children}
    </div>
  );
}

function EditHint({ lang, accentColor = COLORS.gold }) {
  const t = (sw, en) => (lang === "sw" ? sw : en);
  return (
    <p
      className="text-xs font-medium mb-3 flex items-center gap-1.5"
      style={{ color: accentColor }}
    >
      <Pencil size={12} />
      {t("Bofya kiasi au jina kuhariri", "Click any amount or name to edit")}
    </p>
  );
}

// FIX #2: ToggleSwitch inaonyesha "INAPAKIA..." hadi loaded === true
function ToggleSwitch({
  enabled,
  onToggle,
  disabled,
  lang,
  compact = false,
  loaded = true,
}) {
  const t = (sw, en) => (lang === "sw" ? sw : en);
  const w = compact ? "w-9" : "w-11";
  const h = compact ? "h-5" : "h-6";
  const knob = compact ? "h-3.5 w-3.5" : "h-4 w-4";
  const travel = compact ? "translateX(18px)" : "translateX(24px)";
  const rest = compact ? "translateX(3px)" : "translateX(4px)";

  // FIX #2: hali ya "haijulikani" — toggle disabled, grey
  const isUnknown = !loaded || enabled === null || enabled === undefined;
  const isOn = enabled === true;
  const isDisabled = disabled || isUnknown;

  return (
    <div className="flex items-center gap-2 shrink-0">
      {!compact && (
        <span
          className="text-xs font-bold uppercase tracking-wide"
          style={{
            color: isUnknown
              ? COLORS.muted ?? CHART.slateLight
              : isOn
              ? COLORS.successText
              : COLORS.dangerText,
          }}
        >
          {isUnknown
            ? t("INAPAKIA...", "LOADING...")
            : isOn
            ? t("IMEWASHWA", "ON")
            : t("IMEZIMWA", "OFF")}
        </span>
      )}
      <button
        type="button"
        role="switch"
        aria-checked={isOn}
        aria-busy={isUnknown}
        onClick={onToggle}
        disabled={isDisabled}
        className={`relative inline-flex items-center ${h} ${w} rounded-full transition-colors disabled:opacity-50 disabled:cursor-not-allowed shrink-0`}
        style={{ background: isOn ? COLORS.green : COLORS.sandLine }}
      >
        <span
          className={`inline-block ${knob} rounded-full bg-card keep-light shadow transform transition-transform`}
          style={{ transform: isOn ? travel : rest }}
        />
      </button>
    </div>
  );
}


// ============================================================
// FEE PREVIEW — jinsi ada zitakavyoonekana kwa mtumiaji
// Inahesabu kwenye client kwa kutumia settings zilizopo kwenye stores.
// MUHIMU (assumptions):
//  - Listing fee (asilimia): `Chini/Juu` zinatumika kama KIKOMO cha ada
//    (fee = clamp(bei × rate, min, max)). Kama backend inazitumia kama
//    safu ya bei ambapo rule inatumika, badilisha `computeListingFee`.
//  - Success fee: asilimia ya bei, na min_fee/max_fee kama vikomo
//    (0 = hakuna kikomo).
// ============================================================
function computeListingFee(cfg, price) {
  if (!cfg) return null;
  if (cfg.isActive === false) return { free: true };
  if (cfg.feeMode === "FLAT") return { amount: Number(cfg.flatFee) || 0 };
  let fee = price * (Number(cfg.rate) || 0);
  const min = Number(cfg.min) || 0;
  const max = Number(cfg.max) || 0;
  if (min > 0) fee = Math.max(fee, min);
  if (max > 0) fee = Math.min(fee, max);
  return { amount: Math.round(fee) };
}

function computeSuccessFee(cfg, price) {
  if (!cfg || cfg.is_enabled === false) return { free: true };
  let fee = (price * (Number(cfg.percentage) || 0)) / 100;
  const min = Number(cfg.min_fee) || 0;
  const max = Number(cfg.max_fee) || 0;
  if (min > 0) fee = Math.max(fee, min);
  if (max > 0) fee = Math.min(fee, max);
  return { amount: Math.round(fee) };
}

function isPkgActive(pkg) {
  return !(
    pkg.is_active === false ||
    pkg.active === false ||
    pkg.isActive === false
  );
}

function FeePreviewCard({
  lang,
  listingFeeConfigs,
  successFee,
  reservationSettings,
  reservationTiers,
  boostFee,
  boostPackages,
  leadingFee,
  leadingPackages,
  adFee,
  advertisementPackages,
}) {
  const t = (sw, en) => (lang === "sw" ? sw : en);
  // FIX #11: priceInput ni string formatted (ina comma); price ni namba safi.
  const [priceInput, setPriceInput] = useState("500,000");
  const [catKey, setCatKey] = useState("");

  // Namba halisi kwa hesabu
  const price = Number(String(priceInput).replace(/[^0-9]/g, "")) || 0;

  const selected =
    listingFeeConfigs.find((c) => String(c.key) === String(catKey)) ||
    listingFeeConfigs[0] ||
    null;

  const labelOf = (c) =>
    safeStr(getCategory(c.key)?.label, lang) ||
    safeStr(c.name, lang) ||
    safeStr(c.backendKey, lang) ||
    safeStr(c.key, lang) ||
    "—";

  const money = (n) => `TZS ${Number(n || 0).toLocaleString("en-US")}`;
  const FreeBadge = ({ children }) => (
    <span
      style={{ background: `${COLORS.green}15`, color: COLORS.successText }}
      className="text-xs font-bold px-2 py-0.5 rounded-full whitespace-nowrap"
    >
      {children || t("BURE", "FREE")}
    </span>
  );
  const Row = ({ label, children }) => (
    <div className="flex items-center justify-between gap-3 py-1.5 text-xs">
      <span className="text-secondary min-w-0 truncate">{label}</span>
      <span className="font-semibold text-primary shrink-0 text-right">
        {children}
      </span>
    </div>
  );

  const listing = computeListingFee(selected, price);
  const success = computeSuccessFee(successFee, price);

  const pkgRows = (enabled, pkgs) =>
    pkgs.filter(isPkgActive).map((pkg) => (
      <Row
        key={pkg.id ?? pkg.key}
        label={`${safeStr(pkg.name, lang)}${
          pkg.hours ? ` · ${pkg.hours}${t("saa", "h")}` : ""
        }`}
      >
        {enabled === false ? <FreeBadge /> : money(pkg.price)}
      </Row>
    ));

  const Section = ({ title, children }) => (
    <div className="min-w-0">
      <p className="text-xs font-semibold text-secondary uppercase tracking-wide mb-1">
        {title}
      </p>
      <div className="divide-y divide-hairline">{children}</div>
    </div>
  );

  const reservationRows =
    reservationSettings.is_enabled === false
      ? [
          <Row key="free" label={t("Tiers zote", "All tiers")}>
            <FreeBadge />
          </Row>,
        ]
      : reservationTiers.filter(isPkgActive).map((tier) => (
          <Row
            key={tier.id}
            label={
              tier.hours % 24 === 0
                ? t(`Siku ${tier.hours / 24}`, `${tier.hours / 24}d`)
                : t(`Saa ${tier.hours}`, `${tier.hours}h`)
            }
          >
            {money(tier.fee)}
          </Row>
        ));

  return (
    <RevenueCard accentColor={COLORS.gold}>
      <div className="flex items-center gap-3 mb-3">
        <div
          style={{ background: `${COLORS.gold}15` }}
          className="w-10 h-10 rounded-lg flex items-center justify-center shrink-0"
        >
          <Eye size={18} style={{ color: COLORS.goldText }} />
        </div>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-primary">
            {t("Preview ya Ada kwa Mtumiaji", "User Fee Preview")}
          </p>
          <p className="text-xs text-secondary mt-0.5">
            {t(
              "Ona ada ambazo mtumiaji ataona kulingana na settings za sasa.",
              "See the fees a user would see based on the current settings."
            )}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
        <label className="flex flex-col gap-1 min-w-0">
          <span className="text-xs text-muted uppercase tracking-wide font-semibold">
            {t("Bei ya mali (TZS)", "Listing price (TZS)")}
          </span>
          {/* FIX #11: type="text" + inputMode="numeric" + applyFormattedInput */}
          <input
            type="text"
            inputMode="numeric"
            value={priceInput}
            onChange={(e) => applyFormattedInput(e, setPriceInput)}
            className="w-full border border-hairline rounded-lg px-2.5 py-1.5 text-xs outline-none focus:border-gold bg-card"
          />
        </label>
        <label className="flex flex-col gap-1 min-w-0">
          <span className="text-xs text-muted uppercase tracking-wide font-semibold">
            {t("Category", "Category")}
          </span>
          <select
            value={selected ? String(selected.key) : ""}
            onChange={(e) => setCatKey(e.target.value)}
            disabled={listingFeeConfigs.length === 0}
            className="w-full border border-hairline rounded-lg px-2.5 py-1.5 text-xs outline-none bg-card disabled:opacity-50"
          >
            {listingFeeConfigs.map((c) => (
              <option key={c.id ?? c.key} value={String(c.key)}>
                {labelOf(c)}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4">
        <Section title={t("Ada ya Kuchapisha", "Listing Fee")}>
          <Row label={selected ? labelOf(selected) : "—"}>
            {!listing ? (
              "—"
            ) : listing.free ? (
              <FreeBadge />
            ) : (
              money(listing.amount)
            )}
          </Row>
          {selected && selected.feeMode !== "FLAT" && (
            <p className="text-xs text-muted py-1.5">
              {t(
                "Chini/Juu zinatumika kama kikomo cha ada.",
                "Min/Max are applied as fee limits."
              )}
            </p>
          )}
        </Section>

        <Section title={t("Ada ya Mafanikio", "Success Fee")}>
          <Row
            label={t(
              `${Number(successFee.percentage) || 0}% ya bei`,
              `${Number(successFee.percentage) || 0}% of price`
            )}
          >
            {success.free ? <FreeBadge /> : money(success.amount)}
          </Row>
        </Section>

        <Section title={t("Reservation", "Reservation")}>
          {reservationRows.length ? (
            reservationRows
          ) : (
            <p className="text-xs text-muted py-1.5">—</p>
          )}
        </Section>

        <Section title={t("Boost", "Boost")}>
          {pkgRows(boostFee.enabled, boostPackages)}
        </Section>

        <Section title={t("Leading", "Leading")}>
          {pkgRows(leadingFee.is_enabled, leadingPackages)}
        </Section>

        <Section title={t("Matangazo", "Advertisements")}>
          {pkgRows(adFee.is_enabled, advertisementPackages)}
        </Section>
      </div>
    </RevenueCard>
  );
}


// ============================================================
// FEE HISTORY — mabadiliko ya ada kutoka Audit Logs
// Inachuja actions zinazoanza na "fee." (fee.created/updated/deleted).
// Inaonyesha logs za hivi karibuni zilizopo kwenye auditLogsStore (200).
// ============================================================
function FeeHistoryCard({ lang }) {
  const t = (sw, en) => (lang === "sw" ? sw : en);
  const logs = useAuditLogs();
  const [open, setOpen] = useState(false);

  const feeLogs = logs
    .filter((l) => typeof l.action === "string" && l.action.startsWith("fee."))
    .sort((a, b) => new Date(b.at) - new Date(a.at));

  const detailsOf = (l) => {
    const sw = l.detailsSw ?? l.details_sw;
    const en = l.detailsEn ?? l.details_en;
    const raw = typeof l.details === "string" ? l.details : "";
    return lang === "en" ? en || raw || sw || "" : sw || raw || en || "";
  };
  const targetOf = (l) => {
    const v = l.target;
    if (v && typeof v === "object") return v[lang] || v.sw || v.en || "";
    return l.targetSw || l.targetEn
      ? (lang === "en" ? l.targetEn || l.targetSw : l.targetSw || l.targetEn)
      : v || "";
  };

  return (
    <RevenueCard accentColor={COLORS.gold}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center gap-3 text-left"
      >
        <div
          style={{ background: `${COLORS.gold}15` }}
          className="w-10 h-10 rounded-lg flex items-center justify-center shrink-0"
        >
          <History size={18} style={{ color: COLORS.goldText }} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-primary">
            {t("Historia ya Mabadiliko ya Ada", "Fee Change History")}
          </p>
          <p className="text-xs text-secondary mt-0.5">
            {t(
              `${feeLogs.length} mabadiliko yaliyorekodiwa`,
              `${feeLogs.length} recorded changes`
            )}
          </p>
        </div>
        <span className="text-xs font-semibold text-muted shrink-0">
          {open ? t("Funga", "Hide") : t("Onyesha", "Show")}
        </span>
      </button>

      {open && (
        <div className="mt-3">
          {feeLogs.length === 0 ? (
            <p className="text-xs text-muted text-center py-3">
              {t("Hakuna mabadiliko ya ada bado.", "No fee changes yet.")}
            </p>
          ) : (
            <div className="divide-y divide-hairline">
              {feeLogs.slice(0, 15).map((l) => {
                const action = AUDIT_ACTIONS.find((a) => a.key === l.action);
                return (
                  <div key={l.id} className="py-2.5 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        style={{ background: `${COLORS.gold}20`, color: COLORS.goldText }}
                        className="text-xs font-bold px-2 py-0.5 rounded-full whitespace-nowrap"
                      >
                        {action?.label?.[lang] || action?.label?.sw || l.action}
                      </span>
                      <span className="text-xs text-muted whitespace-nowrap">
                        {timeAgo(l.at, lang)}
                      </span>
                      {l.adminName && (
                        <span className="text-xs text-muted truncate">
                          · {l.adminName}
                        </span>
                      )}
                    </div>
                    {targetOf(l) && (
                      <p className="text-xs font-medium text-primary mt-1 break-words">
                        {targetOf(l)}
                      </p>
                    )}
                    {detailsOf(l) && (
                      <p className="text-xs text-secondary mt-0.5 break-words line-clamp-3">
                        {detailsOf(l)}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          {feeLogs.length > 15 && (
            <p className="text-xs text-muted mt-2">
              {t(
                "Inaonyesha 15 za hivi karibuni. Tazama Audit Logs kwa zote.",
                "Showing the latest 15. See Audit Logs for all."
              )}
            </p>
          )}
        </div>
      )}
    </RevenueCard>
  );
}

export default function RevenueSection() {
  const { lang } = useLanguage();

  // FIX #9: orphan ni derived — filter inatumia isFeeConfigOrphan
  const allFeeConfigs = useListingFeeConfigs();
  const listingFeeConfigs = allFeeConfigs.filter(
    (c) => !isFeeConfigOrphan(c)
  );

  const reservationSettings = useReservationSettings();
  const reservationTiers = useReservationTiers();
  const leadingFee = useLeadingFeeConfig();
  const leadingPackages = useLeadingPackages();
  const adFee = useAdvertisementFeeConfig();
  const advertisementPackages = useAdvertisementPackages();
  const successFee = useSuccessFeeConfig();
  const boostPackages = useBoostPackages();
  const boostFee = useBoostFee();
  const activeCategories = useActiveCategories();

  const [flash, setFlash] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState({});
  const [refreshing, setRefreshing] = useState(false);
  const [lastSync, setLastSync] = useState(null);

  const t = (sw, en) => (lang === "sw" ? sw : en);

  // FIX #1: Hydrate MARA MOJA tu kwenye mount
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await Promise.allSettled([
          hydrateListingFeeConfigsFromApi(),
          hydrateLeadingFeeFromApi(),
          hydrateLeadingPackagesFromApi(),
          hydrateAdvertisementFeeFromApi(),
          hydrateAdvertisementPackagesFromApi(),
          hydrateSuccessFeeFromApi(),
          hydrateBoostPackagesFromApi(),
          hydrateBoostFeeFromApi(),
        ]);
        if (!cancelled) setLastSync(new Date());
      } catch (e) {
        if (!cancelled) {
          console.warn("[RevenueSection] initial hydrate failed:", e);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const showFlash = (msg, type = "success") => {
    setError("");
    setFlash({ msg, type });
    setTimeout(() => setFlash(null), 3500);
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    setError("");
    try {
      // Refresh inatumia forceRefresh() kwa stores zote
      // (bypass TTL na race protection kutoka hydrateGuard.js)
      const results = await Promise.allSettled([
        hydrateReservationFromApi.forceRefresh(),
        hydrateListingFeeConfigsFromApi.forceRefresh(),
        hydrateLeadingFeeFromApi.forceRefresh(),
        hydrateLeadingPackagesFromApi.forceRefresh(),
        hydrateAdvertisementFeeFromApi.forceRefresh(),
        hydrateAdvertisementPackagesFromApi.forceRefresh(),
        hydrateSuccessFeeFromApi.forceRefresh(),
        hydrateBoostPackagesFromApi.forceRefresh(),
        hydrateBoostFeeFromApi.forceRefresh(),
      ]);
      const failed = results.filter(
        (r) => r.status === "rejected" || r.value?.ok === false
      );
      setLastSync(new Date());
      if (failed.length) {
        showFlash(
          t(
            `Imeshindwa kupakia sehemu ${failed.length}`,
            `Failed to load ${failed.length} section(s)`
          ),
          "error"
        );
      } else {
        showFlash(
          t("Data imesasishwa kutoka backend", "Data refreshed from backend")
        );
      }
    } finally {
      setRefreshing(false);
    }
  };

  const inflightRef = useRef(new Set());

  const withBusy = async (key, fn) => {
    if (inflightRef.current.has(key)) return;
    inflightRef.current.add(key);
    setBusy((b) => ({ ...b, [key]: true }));
    setError("");
    try {
      const res = await fn();
      if (res && res.ok === false) {
        setError(
          res.error?.data?.detail ||
            res.error?.message ||
            t("Imeshindwa kuhifadhi.", "Failed to save.")
        );
        return { ok: false, error: res.error };
      }
      return res || { ok: true };
    } catch (e) {
      setError(e?.data?.detail || e?.message || t("Hitilafu.", "Error."));
      return { ok: false, error: e };
    } finally {
      inflightRef.current.delete(key);
      setBusy((b) => {
        const n = { ...b };
        delete n[key];
        return n;
      });
    }
  };

  const flashSaved = () => showFlash(t("Imehifadhiwa", "Saved"));

  // ═══════════════════════════════════════════════════════════
  // LISTING FEE
  // ═══════════════════════════════════════════════════════════
  const updateListingFeeRate = (key, rate) =>
    withBusy(`lf-rate-${key}`, async () => {
      const res = await updateListingFeeConfigAsync(key, { rate });
      if (res.ok) flashSaved();
      return res;
    });

  const updateListingFeeFlat = (key, flatFee) =>
    withBusy(`lf-flat-${key}`, async () => {
      const res = await updateListingFeeFlatAsync(key, flatFee);
      if (res.ok) flashSaved();
      return res;
    });

  const updateListingFeeMode = (key, mode) =>
    withBusy(`lf-mode-${key}`, async () => {
      const res = await updateListingFeeModeAsync(key, mode);
      if (res.ok) flashSaved();
      return res;
    });

  const toggleListingFee = (key) =>
    withBusy(`lf-toggle-${key}`, async () => {
      const res = await toggleListingFeeActiveAsync(key);
      if (res.ok) flashSaved();
      return res;
    });

  const updateListingFeeMin = (key, min) =>
    withBusy(`lf-min-${key}`, async () => {
      const res = await updateListingFeeConfigAsync(key, { min });
      if (res.ok) flashSaved();
      return res;
    });

  const updateListingFeeMax = (key, max) =>
    withBusy(`lf-max-${key}`, async () => {
      const res = await updateListingFeeConfigAsync(key, { max });
      if (res.ok) flashSaved();
      return res;
    });

  // ═══════════════════════════════════════════════════════════
  // RESERVATION — Settings + Tiers
  // ═══════════════════════════════════════════════════════════
  const toggleReservation = () =>
    withBusy("res-toggle", async () => {
      const res = await toggleReservationFeeAsync();
      if (res.ok) flashSaved();
      return res;
    });

  const handleAddTier = () =>
    withBusy("res-add-tier", async () => {
      const nextOrder =
        reservationTiers.length > 0
          ? Math.max(...reservationTiers.map((t) => t.order || 0)) + 1
          : 1;
      const nextHours =
        reservationTiers.length > 0
          ? Math.max(...reservationTiers.map((t) => t.hours || 0)) + 12
          : 12;
      const res = await addReservationTierAsync({
        hours: nextHours,
        fee: 1000,
        is_active: true,
        order: nextOrder,
      });
      if (res.ok) flashSaved();
      return res;
    });

  const updateTierHours = (id, hours) =>
    withBusy(`res-tier-h-${id}`, async () => {
      const res = await updateReservationTierAsync(id, { hours });
      if (res.ok) flashSaved();
      return res;
    });

  const updateTierFee = (id, fee) =>
    withBusy(`res-tier-f-${id}`, async () => {
      const res = await updateReservationTierAsync(id, { fee });
      if (res.ok) flashSaved();
      return res;
    });

  const toggleTier = (id) =>
    withBusy(`res-tier-t-${id}`, async () => {
      const res = await toggleReservationTierAsync(id);
      if (res.ok) flashSaved();
      return res;
    });

  const handleDeleteTier = (tier) => {
    if (
      !window.confirm(
        t(
          `Futa tier ya saa ${tier.hours}?`,
          `Delete tier for ${tier.hours} hours?`
        )
      )
    )
      return;
    withBusy(`res-tier-d-${tier.id}`, async () => {
      const res = await removeReservationTierAsync(tier.id);
      if (res.ok) showFlash(t("Tier imefutwa.", "Tier deleted."));
      return res;
    });
  };

  // ═══════════════════════════════════════════════════════════
  // SUCCESS FEE
  // ═══════════════════════════════════════════════════════════
  const updateSuccessPercentage = (pct) =>
    withBusy("success-pct", async () => {
      const res = await updateSuccessFeeAsync({ percentage: pct });
      if (res.ok) flashSaved();
      return res;
    });

  const updateSuccessMin = (min) =>
    withBusy("success-min", async () => {
      const res = await updateSuccessFeeAsync({ min_fee: min });
      if (res.ok) flashSaved();
      return res;
    });

  const updateSuccessMax = (max) =>
    withBusy("success-max", async () => {
      const res = await updateSuccessFeeAsync({ max_fee: max });
      if (res.ok) flashSaved();
      return res;
    });

  const toggleSuccess = () =>
    withBusy("success-toggle", async () => {
      const res = await toggleSuccessFeeAsync();
      if (res.ok) flashSaved();
      return res;
    });

  // ═══════════════════════════════════════════════════════════
  // BOOST PACKAGES
  // ═══════════════════════════════════════════════════════════
  const updateBoostPrice = (id, price) =>
    withBusy(`boost-${id}`, async () => {
      const res = await updateBoostPackagePriceAsync(id, price);
      if (res.ok) flashSaved();
      return res;
    });

  const renameBoost = (id, name) =>
    withBusy(`boost-name-${id}`, async () => {
      const res = await renameBoostPackageAsync(id, name);
      if (res.ok) flashSaved();
      return res;
    });

  const toggleBoost = (id) =>
    withBusy(`boost-toggle-${id}`, async () => {
      const res = await toggleBoostPackageActiveAsync(id);
      if (res.ok) flashSaved();
      return res;
    });

  const handleDeleteBoostPackage = (pkg) => {
    if (
      !window.confirm(
        t(`Futa package "${pkg.name}"?`, `Delete package "${pkg.name}"?`)
      )
    )
      return;
    withBusy(`boost-del-${pkg.id}`, async () => {
      const res = await removeBoostPackageAsync(pkg.id);
      if (res.ok) showFlash(t("Package imefutwa.", "Package deleted."));
      return res;
    });
  };

  const toggleBoostFee = () =>
    withBusy("boost-fee-toggle", async () => {
      const res = await toggleBoostFeeAsync();
      if (res.ok) flashSaved();
      return res;
    });

  const handleAddBoostPackage = () =>
    withBusy("boost-add-pkg", async () => {
      const nextOrder =
        boostPackages.length > 0
          ? Math.max(...boostPackages.map((p) => p.ordering || 0)) + 1
          : 1;
      const res = await addBoostPackageAsync({
        name: t("Package Mpya", "New Package"),
        hours: 24,
        price: 3000,
        ordering: nextOrder,
      });
      if (res.ok) flashSaved();
      return res;
    });

  // ═══════════════════════════════════════════════════════════
  // LEADING PACKAGES
  // ═══════════════════════════════════════════════════════════
  const toggleLeading = () =>
    withBusy("leading-toggle", async () => {
      const res = await toggleLeadingFeeAsync();
      if (res.ok) flashSaved();
      return res;
    });

  const handleAddLeadingPackage = () =>
    withBusy("leading-add-pkg", async () => {
      const nextOrder =
        leadingPackages.length > 0
          ? Math.max(...leadingPackages.map((p) => p.ordering || 0)) + 1
          : 1;
      const res = await addLeadingPackageAsync({
        name: t("Package Mpya", "New Package"),
        hours: 24,
        price: 3000,
        ordering: nextOrder,
      });
      if (res.ok) flashSaved();
      return res;
    });

  const updateLeadingPackagePrice = (id, price) =>
    withBusy(`leading-pkg-p-${id}`, async () => {
      const res = await updateLeadingPackageAsync(id, { price });
      if (res.ok) flashSaved();
      return res;
    });

  const renameLeading = (pkg, name) =>
    withBusy(`leading-pkg-name-${pkg.id}`, async () => {
      const res = await renameLeadingPackageAsync(pkg.id, name);
      if (res.ok) flashSaved();
      return res;
    });

  const toggleLeadingPackage = (id) =>
    withBusy(`leading-pkg-t-${id}`, async () => {
      const res = await toggleLeadingPackageAsync(id);
      if (res.ok) flashSaved();
      return res;
    });

  const handleDeleteLeadingPackage = (pkg) => {
    if (
      !window.confirm(
        t(`Futa package "${pkg.name}"?`, `Delete package "${pkg.name}"?`)
      )
    )
      return;
    withBusy(`leading-pkg-d-${pkg.id}`, async () => {
      const res = await removeLeadingPackageAsync(pkg.id);
      if (res.ok) showFlash(t("Package imefutwa.", "Package deleted."));
      return res;
    });
  };

  // ═══════════════════════════════════════════════════════════
  // ADVERTISEMENT PACKAGES
  // ═══════════════════════════════════════════════════════════
  const toggleAdvertisement = () =>
    withBusy("advertisement-toggle", async () => {
      const res = await toggleAdvertisementFeeAsync();
      if (res.ok) flashSaved();
      return res;
    });

  const handleAddAdvertisementPackage = () =>
    withBusy("ad-add-pkg", async () => {
      const nextOrder =
        advertisementPackages.length > 0
          ? Math.max(...advertisementPackages.map((p) => p.ordering || 0)) + 1
          : 1;
      const res = await addAdvertisementPackageAsync({
        name: t("Package Mpya", "New Package"),
        hours: 24,
        price: 5000,
        ordering: nextOrder,
      });
      if (res.ok) flashSaved();
      return res;
    });

  const updateAdvertisementPackagePrice = (id, price) =>
    withBusy(`ad-pkg-p-${id}`, async () => {
      const res = await updateAdvertisementPackageAsync(id, { price });
      if (res.ok) flashSaved();
      return res;
    });

  const renameAdvertisement = (pkg, name) =>
    withBusy(`ad-pkg-name-${pkg.id}`, async () => {
      const res = await renameAdvertisementPackageAsync(pkg.id, name);
      if (res.ok) flashSaved();
      return res;
    });

  const toggleAdvertisementPackage = (id) =>
    withBusy(`ad-pkg-t-${id}`, async () => {
      const res = await toggleAdvertisementPackageAsync(id);
      if (res.ok) flashSaved();
      return res;
    });

  const handleDeleteAdvertisementPackage = (pkg) => {
    if (
      !window.confirm(
        t(`Futa package "${pkg.name}"?`, `Delete package "${pkg.name}"?`)
      )
    )
      return;
    withBusy(`ad-pkg-d-${pkg.id}`, async () => {
      const res = await removeAdvertisementPackageAsync(pkg.id);
      if (res.ok) showFlash(t("Package imefutwa.", "Package deleted."));
      return res;
    });
  };

  // ── Fee config management ───────────────────────────────
  // FIX #9: missingFeeCategories inatumia listingFeeConfigs (zilizofilter)
  // badala ya hasFeeConfig — kuhakikisha consistency kati ya "inaonekana
  // kwenye list" na "inahesabiwa kama missing".
  const missingFeeCategories = activeCategories.filter((cat) => {
    const hasVisible = listingFeeConfigs.some((rule) => {
      // Match kwa categoryId
      if (
        rule.categoryId != null &&
        String(rule.categoryId) === String(cat.id)
      ) {
        return true;
      }
      // Match kwa key/slug
      const catKey = cat.key || "";
      const catSlug = cat.slug || "";
      return (
        rule.key === catKey ||
        rule.backendKey === catKey ||
        rule.key === catSlug ||
        rule.backendKey === catSlug
      );
    });
    return !hasVisible;
  });

  const handleAddFeeConfig = (cat) =>
    withBusy(`add-fee-${cat.key}`, async () => {
      const nameForApi =
        cat?.label?.en || cat?.label?.sw || cat?.key || "New Category";
      const res = await addFeeConfigAsync({
        category_key: cat.key,
        name: nameForApi,
        fee_mode: "FLAT",
        flat_fee: 3000,
        percentage: 0,
        min_price: 10000,
        max_price: 100000,
        priority: 0,
      });
      if (res.ok) {
        showFlash(
          t(
            `Fee config ya "${cat.key}" imeongezwa. Bofya kiasi kuhariri.`,
            `Fee config for "${cat.key}" added. Click amount to edit.`
          )
        );
        await hydrateListingFeeConfigsFromApi.forceRefresh();
      }
      return res;
    });

  const handleDeleteFeeConfig = (config) => {
    if (
      !window.confirm(
        t(
          `Futa fee rule ya "${config.backendKey || config.key}"?`,
          `Delete fee rule for "${config.backendKey || config.key}"?`
        )
      )
    )
      return;
    withBusy(`lf-del-${config.id}`, async () => {
      const res = await removeFeeConfigAsync(config.key);
      if (res.ok) showFlash(t(`Fee rule imefutwa.`, `Fee rule deleted.`));
      return res;
    });
  };

  return (
    <>
      <SectionHeader
        title={t("Mapato & Fedha", "Revenue & Financial Settings")}
        subtitle={t(
          "Flat fees na packages — bofya kiasi au jina kuhariri, tumia toggle kuwasha/kuzima.",
          "Flat fees and packages — click any amount or name to edit, use toggle to on/off."
        )}
      />

      <div className="flex flex-wrap items-center justify-center gap-2 mb-4">
        <button
          onClick={handleRefresh}
          disabled={refreshing}
          className="flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg border transition-colors disabled:opacity-60"
          style={{
            borderColor: "rgb(var(--c-hairline))",
            color: COLORS.ink,
            background: "rgb(var(--c-card))",
          }}
        >
          <RefreshCw size={14} className={refreshing ? "animate-spin" : ""} />
          {refreshing
            ? t("Inasasisha...", "Refreshing...")
            : t("Sasisha kutoka Backend", "Refresh from Backend")}
        </button>
        {lastSync && (
          <span className="text-xs text-muted">
            {t("Mwisho", "Last")}:{" "}
            {lastSync.toLocaleTimeString(lang === "sw" ? "sw-TZ" : "en-US")}
          </span>
        )}
      </div>

      {(flash || error) && (
        <div className="flex flex-wrap gap-2 mb-4 justify-center">
          {flash && (
            <div
              style={{
                background:
                  flash.type === "error"
                    ? `${COLORS.rust}15`
                    : `${COLORS.green}15`,
                color:
                  flash.type === "error"
                    ? COLORS.dangerText
                    : COLORS.successText,
              }}
              className="text-xs font-semibold px-3 py-2 rounded-lg"
            >
              {flash.msg}
            </div>
          )}
          {error && (
            <div
              style={{
                background: `${COLORS.rust}15`,
                color: COLORS.dangerText,
              }}
              className="text-xs font-semibold px-3 py-2 rounded-lg"
            >
              {error}
            </div>
          )}
        </div>
      )}

      <div className="flex flex-col gap-4">
        {/* Missing fee configs */}
        {missingFeeCategories.length > 0 && (
          <div
            className="rounded-xl border-2 p-4 sm:p-5"
            style={{
              borderColor: COLORS.rust,
              background: `${COLORS.rust}05`,
            }}
          >
            <div className="flex items-start gap-3 mb-4">
              <div
                style={{ background: `${COLORS.rust}20` }}
                className="w-10 h-10 rounded-lg flex items-center justify-center shrink-0"
              >
                <AlertTriangle
                  size={18}
                  style={{ color: COLORS.dangerText }}
                />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-primary">
                  {t(
                    `Categories Bila Fee Config (${missingFeeCategories.length})`,
                    `Categories Without Fee Config (${missingFeeCategories.length})`
                  )}
                </p>
              </div>
            </div>
            <div className="flex flex-col gap-2">
              {missingFeeCategories.map((cat) => {
                const Icon = getCategoryIcon(cat.iconKey);
                const hasPhoto = Boolean(cat.imageUrl);
                const catLabel =
                  safeStr(cat.label, lang) || cat.key || "—";
                const isBusy = !!busy[`add-fee-${cat.key}`];
                return (
                  <div
                    key={cat.key}
                    style={{ borderColor: "rgb(var(--c-hairline))" }}
                    className="flex items-center gap-2 sm:gap-3 border rounded-lg px-2.5 sm:px-3 py-2 bg-card"
                  >
                    {hasPhoto ? (
                      <img
                        src={cat.imageUrl}
                        alt={catLabel}
                        className="w-9 h-9 rounded-lg object-cover shrink-0"
                      />
                    ) : (
                      <div className="category-tile-icon !h-9 !w-9 !rounded-lg shrink-0 [&>svg]:!h-4 [&>svg]:!w-4">
                        <Icon size={14} />
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-primary truncate">
                        {catLabel}
                      </p>
                      <p className="text-xs text-muted font-mono truncate">
                        {cat.key}
                      </p>
                    </div>
                    <button
                      onClick={() => handleAddFeeConfig(cat)}
                      disabled={isBusy}
                      style={{
                        background: COLORS.rust,
                        color: "rgb(var(--c-card))",
                      }}
                      className="flex items-center gap-1 text-xs font-semibold px-2 sm:px-3 py-1.5 rounded-lg shrink-0 disabled:opacity-50"
                    >
                      {isBusy ? (
                        <Loader2 size={12} className="animate-spin" />
                      ) : (
                        <Plus size={12} />
                      )}
                      <span className="hidden sm:inline">
                        {t("Ongeza Fee", "Add Fee")}
                      </span>
                      <span className="sm:hidden">{t("Ongeza", "Add")}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* 1. LISTING FEE */}
        <RevenueCard accentColor={COLORS.gold}>
          <div className="flex items-center gap-3 mb-1">
            <div
              style={{ background: `${COLORS.gold}15` }}
              className="w-10 h-10 rounded-lg flex items-center justify-center shrink-0"
            >
              <Home size={18} style={{ color: COLORS.goldText }} />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-primary">
                {t("Ada ya Kuchapisha", "Listing Fee")}
              </p>
              <p className="text-xs text-secondary mt-0.5">
                {t(
                  "Kwa category — flat au percentage",
                  "Per category — flat or percentage"
                )}
              </p>
            </div>
          </div>
          <EditHint lang={lang} accentColor={COLORS.gold} />
          <div className="divide-y divide-hairline">
            {listingFeeConfigs.map((c) => {
              const category = getCategory(c.key);
              // SAFE: catLabel ni STRING kila mara
              const catLabel =
                safeStr(category?.label, lang) ||
                safeStr(c.name, lang) ||
                safeStr(c.backendKey, lang) ||
                safeStr(c.key, lang) ||
                "—";
              const backendKey = safeStr(c.backendKey, lang);
              const isDeleting = !!busy[`lf-del-${c.id}`];
              const isToggling = !!busy[`lf-toggle-${c.key}`];
              const isModeBusy = !!busy[`lf-mode-${c.key}`];
              const isFlat = c.feeMode === "FLAT";
              return (
                <div key={c.id ?? c.key} className="py-3">
                  <div className="flex items-center gap-2 mb-2 flex-wrap">
                    <p className="text-sm font-medium text-primary">
                      {catLabel}
                    </p>
                    {backendKey && backendKey !== c.key && (
                      <span className="text-xs text-muted font-mono">
                        ({backendKey})
                      </span>
                    )}
                    <div className="ml-auto flex items-center gap-1.5">
                      <ToggleSwitch
                        enabled={c.isActive}
                        onToggle={() => toggleListingFee(c.key)}
                        disabled={isToggling || busy.saving}
                        lang={lang}
                      />
                      <button
                        type="button"
                        onClick={() => handleDeleteFeeConfig(c)}
                        disabled={isDeleting || busy.saving}
                        className="p-1.5 text-muted hover:text-danger rounded-lg hover:bg-danger/10 transition-colors disabled:opacity-50"
                      >
                        {isDeleting ? (
                          <Loader2 size={12} className="animate-spin" />
                        ) : (
                          <Trash2 size={12} />
                        )}
                      </button>
                    </div>
                  </div>
                  <div className="flex gap-1.5 mb-2">
                    <button
                      type="button"
                      onClick={() =>
                        updateListingFeeMode(c.key, "PERCENTAGE")
                      }
                      disabled={isModeBusy || isFlat === false}
                      className="text-xs font-semibold px-2.5 py-1 rounded-lg border transition-colors disabled:opacity-50"
                      style={{
                        background: !isFlat
                          ? COLORS.gold
                          : "rgb(var(--c-card))",
                        color: !isFlat
                          ? "rgb(var(--c-night))"
                          : "var(--text-secondary)",
                        borderColor: "rgb(var(--c-hairline))",
                      }}
                    >
                      {t("Asilimia (%)", "Percentage (%)")}
                    </button>
                    <button
                      type="button"
                      onClick={() => updateListingFeeMode(c.key, "FLAT")}
                      disabled={isModeBusy || isFlat === true}
                      className="text-xs font-semibold px-2.5 py-1 rounded-lg border transition-colors disabled:opacity-50"
                      style={{
                        background: isFlat
                          ? COLORS.gold
                          : "rgb(var(--c-card))",
                        color: isFlat
                          ? "rgb(var(--c-night))"
                          : "var(--text-secondary)",
                        borderColor: "rgb(var(--c-hairline))",
                      }}
                    >
                      {t("Flat (TZS)", "Flat (TZS)")}
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-3">
                    {isFlat ? (
                      <div className="flex flex-col items-start min-w-0 sm:col-span-3">
                        <span className="text-xs text-muted uppercase tracking-wide font-semibold mb-1">
                          {t("Flat Fee (TZS)", "Flat Fee (TZS)")}
                        </span>
                        <div className="w-full min-w-0">
                          <EditableAmount
                            value={c.flatFee}
                            onSave={(v) => updateListingFeeFlat(c.key, v)}
                          />
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="flex flex-col items-start min-w-0">
                          <span className="text-xs text-muted uppercase tracking-wide font-semibold mb-1">
                            {t("Kiwango", "Rate")}
                          </span>
                          <div className="w-full min-w-0">
                            <EditablePercent
                              value={c.rate}
                              onSave={(v) =>
                                updateListingFeeRate(c.key, v)
                              }
                            />
                          </div>
                        </div>
                        <div className="flex flex-col items-start min-w-0">
                          <span className="text-xs text-muted uppercase tracking-wide font-semibold mb-1">
                            {t("Chini", "Min")}
                          </span>
                          <div className="w-full min-w-0">
                            <EditableAmount
                              value={c.min}
                              onSave={(v) => updateListingFeeMin(c.key, v)}
                            />
                          </div>
                        </div>
                        <div className="flex flex-col items-start min-w-0">
                          <span className="text-xs text-muted uppercase tracking-wide font-semibold mb-1">
                            {t("Juu", "Max")}
                          </span>
                          <div className="w-full min-w-0">
                            <EditableAmount
                              value={c.max}
                              onSave={(v) => updateListingFeeMax(c.key, v)}
                            />
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </RevenueCard>

        {/* 2. RESERVATION */}
        <RevenueCard accentColor={COLORS.green}>
          <div className="flex items-center gap-3 mb-1">
            <div
              style={{ background: `${COLORS.green}15` }}
              className="w-10 h-10 rounded-lg flex items-center justify-center shrink-0"
            >
              <Clock size={18} style={{ color: COLORS.successText }} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-primary">
                {t("Ada ya Reservation", "Reservation Fee")}
              </p>
              <p className="text-xs text-secondary mt-0.5">
                {t(
                  "Tiers kwa muda tofauti",
                  "Tiers for different durations"
                )}
              </p>
            </div>
            <ToggleSwitch
              enabled={reservationSettings.is_enabled}
              loaded={reservationSettings.loaded}
              onToggle={toggleReservation}
              disabled={!!busy["res-toggle"]}
              lang={lang}
            />
          </div>
          {reservationSettings.loaded &&
            reservationSettings.is_enabled === false && (
              <p
                className="text-xs text-center rounded-lg px-3 py-2 mb-3"
                style={{
                  background: `${COLORS.rust}15`,
                  color: COLORS.dangerText,
                }}
              >
                {t(
                  "Reservation Fee imezimwa — tiers zote ni BURE kwa watumiaji.",
                  "Reservation Fee is disabled — all tiers are FREE for users."
                )}
              </p>
            )}
          <EditHint lang={lang} accentColor={COLORS.green} />
          <div className="flex items-center justify-between gap-2 mb-3">
            <span className="text-xs font-semibold text-secondary">
              {t("Tiers", "Tiers")} ({reservationTiers.length})
            </span>
            <button
              type="button"
              onClick={handleAddTier}
              disabled={!!busy["res-add-tier"]}
              style={{
                background: COLORS.gold,
                color: "rgb(var(--c-night))",
              }}
              className="flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded-lg disabled:opacity-50"
            >
              {busy["res-add-tier"] ? (
                <Loader2 size={12} className="animate-spin" />
              ) : (
                <Plus size={12} />
              )}
              {t("Ongeza Tier", "Add Tier")}
            </button>
          </div>
          {reservationTiers.length === 0 ? (
            <p className="text-xs text-muted text-center py-3">
              {t("Hakuna tiers.", "No tiers yet.")}
            </p>
          ) : (
            <div className="divide-y divide-hairline">
              {reservationTiers.map((tier) => {
                const isToggling = !!busy[`res-tier-t-${tier.id}`];
                const isDeleting = !!busy[`res-tier-d-${tier.id}`];
                const days =
                  tier.hours % 24 === 0 ? tier.hours / 24 : null;
                const label = days
                  ? t(
                      `Siku ${days}`,
                      `${days} ${days === 1 ? "Day" : "Days"}`
                    )
                  : t(`Saa ${tier.hours}`, `${tier.hours} hrs`);
                return (
                  <div key={tier.id} className="py-3">
                    <div className="flex items-center gap-2 mb-2 flex-wrap">
                      <p className="text-sm font-semibold text-primary">
                        {label}
                      </p>
                      {!tier.is_active && (
                        <span
                          style={{
                            background: "rgb(var(--c-ink) / 0.08)",
                            color: COLORS.ink,
                          }}
                          className="text-xs font-bold px-1.5 py-0.5 rounded-full"
                        >
                          {t("IMEZIMWA", "INACTIVE")}
                        </span>
                      )}
                      <div className="ml-auto flex items-center gap-1.5">
                        <ToggleSwitch
                          enabled={tier.is_active}
                          onToggle={() => toggleTier(tier.id)}
                          disabled={isToggling}
                          lang={lang}
                          compact
                        />
                        <button
                          type="button"
                          onClick={() => handleDeleteTier(tier)}
                          disabled={isDeleting}
                          className="p-1.5 text-muted hover:text-danger rounded-lg hover:bg-danger/10 transition-colors disabled:opacity-50"
                        >
                          {isDeleting ? (
                            <Loader2 size={12} className="animate-spin" />
                          ) : (
                            <Trash2 size={12} />
                          )}
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="flex flex-col items-start min-w-0">
                        <span className="text-xs text-muted uppercase tracking-wide font-semibold mb-1">
                          {t("Muda (Saa)", "Duration (Hours)")}
                        </span>
                        <div className="w-full min-w-0">
                          <EditableNumber
                            value={tier.hours}
                            onSave={(v) => updateTierHours(tier.id, v)}
                            min={1}
                            max={8760}
                            suffix={t("saa", "hrs")}
                          />
                        </div>
                      </div>
                      <div className="flex flex-col items-start min-w-0">
                        <span className="text-xs text-muted uppercase tracking-wide font-semibold mb-1">
                          {t("Bei (TZS)", "Fee (TZS)")}
                        </span>
                        <div className="w-full min-w-0">
                          <EditableAmount
                            value={tier.fee}
                            onSave={(v) => updateTierFee(tier.id, v)}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </RevenueCard>

        {/* 3. SUCCESS FEE */}
        <RevenueCard accentColor={COLORS.green}>
          <div className="flex items-center gap-3 mb-1">
            <div
              style={{ background: `${COLORS.green}15` }}
              className="w-10 h-10 rounded-lg flex items-center justify-center shrink-0"
            >
              <TrendingUp size={18} style={{ color: COLORS.successText }} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-primary">
                {getLocalized(
                  { sw: successFee.label_sw, en: successFee.label_en },
                  lang
                ) || t("Ada ya Mafanikio", "Success Fee")}
              </p>
              <p className="text-xs text-secondary mt-0.5">
                {getLocalized(
                  { sw: successFee.desc_sw, en: successFee.desc_en },
                  lang
                ) || t("Ada ya ripoti", "Report download fee")}
              </p>
            </div>
            <ToggleSwitch
              enabled={successFee.is_enabled}
              loaded={successFee.loaded !== false}
              onToggle={toggleSuccess}
              disabled={!!busy["success-toggle"]}
              lang={lang}
            />
          </div>
          <EditHint lang={lang} accentColor={COLORS.green} />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="flex flex-col items-start min-w-0">
              <span className="text-xs text-muted uppercase tracking-wide font-semibold mb-1">
                {t("Asilimia (%)", "Percentage (%)")}
              </span>
              <div className="w-full min-w-0">
                <EditablePercent
                  value={(successFee.percentage || 0) / 100}
                  onSave={(v) => updateSuccessPercentage(v * 100)}
                />
              </div>
            </div>
            <div className="flex flex-col items-start min-w-0">
              <span className="text-xs text-muted uppercase tracking-wide font-semibold mb-1">
                {t("Chini (TZS)", "Min (TZS)")}
              </span>
              <div className="w-full min-w-0">
                <EditableAmount
                  value={successFee.min_fee || 0}
                  onSave={updateSuccessMin}
                />
              </div>
            </div>
            <div className="flex flex-col items-start min-w-0">
              <span className="text-xs text-muted uppercase tracking-wide font-semibold mb-1">
                {t("Juu (TZS)", "Max (TZS)")}
              </span>
              <div className="w-full min-w-0">
                <EditableAmount
                  value={successFee.max_fee || 0}
                  onSave={updateSuccessMax}
                />
              </div>
            </div>
          </div>
        </RevenueCard>

        {/* 4. BOOST PACKAGES */}
        <RevenueCard accentColor={COLORS.gold}>
          <div className="flex items-center gap-3 mb-1">
            <div
              style={{ background: `${COLORS.gold}15` }}
              className="w-10 h-10 rounded-lg flex items-center justify-center shrink-0"
            >
              <Rocket size={18} style={{ color: COLORS.goldText }} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-primary">
                {t("Ada ya Boost", "Boost Fee")}
              </p>
              <p className="text-xs text-secondary mt-0.5">
                {t("Packages za boost", "Boost packages")}
              </p>
            </div>
            <ToggleSwitch
              enabled={boostFee.enabled}
              loaded={boostFee.loaded}
              onToggle={toggleBoostFee}
              disabled={!boostFee.loaded || !!busy["boost-fee-toggle"]}
              lang={lang}
            />
          </div>
          {boostFee.loaded && boostFee.enabled === false && (
            <p
              className="text-xs text-center rounded-lg px-3 py-2 mb-2"
              style={{
                background: `${COLORS.rust}15`,
                color: COLORS.dangerText,
              }}
            >
              {t("Boost ni BURE kwa wote.", "Boost is FREE for everyone.")}
            </p>
          )}
          <EditHint lang={lang} accentColor={COLORS.gold} />
          <div className="flex items-center justify-between gap-2 mb-3">
            <span className="text-xs font-semibold text-secondary">
              {t("Packages", "Packages")} ({boostPackages.length})
            </span>
            <button
              type="button"
              onClick={handleAddBoostPackage}
              disabled={!!busy["boost-add-pkg"]}
              style={{
                background: COLORS.gold,
                color: "rgb(var(--c-night))",
              }}
              className="flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded-lg disabled:opacity-50"
            >
              {busy["boost-add-pkg"] ? (
                <Loader2 size={12} className="animate-spin" />
              ) : (
                <Plus size={12} />
              )}
              {t("Ongeza Package", "Add Package")}
            </button>
          </div>
          {boostPackages.length === 0 ? (
            <p className="text-xs text-muted text-center py-3">
              {t("Hakuna boost packages.", "No boost packages.")}
            </p>
          ) : (
            <div className="divide-y divide-hairline">
              {boostPackages.map((pkg) => (
                <PackageRow
                  key={pkg.id}
                  pkg={pkg}
                  lang={lang}
                  onUpdateName={(name) => renameBoost(pkg.id, name)}
                  onUpdatePrice={(v) => updateBoostPrice(pkg.id, v)}
                  onToggle={() => toggleBoost(pkg.id)}
                  onDelete={() => handleDeleteBoostPackage(pkg)}
                  isToggling={!!busy[`boost-toggle-${pkg.id}`]}
                  isDeleting={!!busy[`boost-del-${pkg.id}`]}
                  isUpdatingName={!!busy[`boost-name-${pkg.id}`]}
                  accentColor={COLORS.gold}
                  t={t}
                />
              ))}
            </div>
          )}
        </RevenueCard>

        {/* 5. LEADING PACKAGES */}
        <RevenueCard accentColor={COLORS.rust}>
          <div className="flex items-center gap-3 mb-1">
            <div
              style={{ background: `${COLORS.rust}15` }}
              className="w-10 h-10 rounded-lg flex items-center justify-center shrink-0"
            >
              <Search size={18} style={{ color: COLORS.dangerText }} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-primary">
                {getLocalized(leadingFee.label, lang) ||
                  t("Ada ya Kipaumbele", "Leading Fee")}
              </p>
              <p className="text-xs text-secondary mt-0.5">
                {getLocalized(leadingFee.desc, lang) ||
                  t(
                    "Packages za kupandisha listing",
                    "Packages to boost listing"
                  )}
              </p>
            </div>
            <ToggleSwitch
              enabled={leadingFee.is_enabled}
              loaded={leadingFee.loaded}
              onToggle={toggleLeading}
              disabled={!!busy["leading-toggle"]}
              lang={lang}
            />
          </div>
          {leadingFee.loaded && leadingFee.is_enabled === false && (
            <p
              className="text-xs text-center rounded-lg px-3 py-2 mb-3"
              style={{
                background: `${COLORS.rust}15`,
                color: COLORS.dangerText,
              }}
            >
              {t(
                "Leading ni BURE kwa watumiaji wote.",
                "Leading is FREE for everyone."
              )}
            </p>
          )}
          <EditHint lang={lang} accentColor={COLORS.rust} />
          <div className="flex items-center justify-between gap-2 mb-3">
            <span className="text-xs font-semibold text-secondary">
              {t("Packages", "Packages")} ({leadingPackages.length})
            </span>
            <button
              type="button"
              onClick={handleAddLeadingPackage}
              disabled={!!busy["leading-add-pkg"]}
              style={{
                background: COLORS.gold,
                color: "rgb(var(--c-night))",
              }}
              className="flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded-lg disabled:opacity-50"
            >
              {busy["leading-add-pkg"] ? (
                <Loader2 size={12} className="animate-spin" />
              ) : (
                <Plus size={12} />
              )}
              {t("Ongeza Package", "Add Package")}
            </button>
          </div>
          {leadingPackages.length === 0 ? (
            <p className="text-xs text-muted text-center py-3">
              {t("Hakuna packages.", "No packages yet.")}
            </p>
          ) : (
            <div className="divide-y divide-hairline">
              {leadingPackages.map((pkg) => (
                <PackageRow
                  key={pkg.id}
                  pkg={pkg}
                  lang={lang}
                  onUpdateName={(name) => renameLeading(pkg, name)}
                  onUpdatePrice={(v) =>
                    updateLeadingPackagePrice(pkg.id, v)
                  }
                  onToggle={() => toggleLeadingPackage(pkg.id)}
                  onDelete={() => handleDeleteLeadingPackage(pkg)}
                  isToggling={!!busy[`leading-pkg-t-${pkg.id}`]}
                  isDeleting={!!busy[`leading-pkg-d-${pkg.id}`]}
                  isUpdatingName={!!busy[`leading-pkg-name-${pkg.id}`]}
                  accentColor={COLORS.rust}
                  t={t}
                />
              ))}
            </div>
          )}
        </RevenueCard>

        {/* 6. ADVERTISEMENT PACKAGES */}
        <RevenueCard accentColor={COLORS.rust}>
          <div className="flex items-center gap-3 mb-1">
            <div
              style={{ background: `${COLORS.rust}15` }}
              className="w-10 h-10 rounded-lg flex items-center justify-center shrink-0"
            >
              <Smartphone size={18} style={{ color: COLORS.dangerText }} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-primary">
                {getLocalized(adFee.label, lang) ||
                  t("Ada ya Matangazo", "Advertisement Fee")}
              </p>
              <p className="text-xs text-secondary mt-0.5">
                {getLocalized(adFee.desc, lang) ||
                  t("Packages za tangazo", "Advertisement packages")}
              </p>
            </div>
            <ToggleSwitch
              enabled={adFee.is_enabled}
              loaded={adFee.loaded}
              onToggle={toggleAdvertisement}
              disabled={!!busy["advertisement-toggle"]}
              lang={lang}
            />
          </div>
          {adFee.loaded && adFee.is_enabled === false && (
            <p
              className="text-xs text-center rounded-lg px-3 py-2 mb-3"
              style={{
                background: `${COLORS.rust}15`,
                color: COLORS.dangerText,
              }}
            >
              {t(
                "Matangazo ni BURE kwa watumiaji wote.",
                "Ads are FREE for everyone."
              )}
            </p>
          )}
          <EditHint lang={lang} accentColor={COLORS.rust} />
          <div className="flex items-center justify-between gap-2 mb-3">
            <span className="text-xs font-semibold text-secondary">
              {t("Packages", "Packages")} ({advertisementPackages.length})
            </span>
            <button
              type="button"
              onClick={handleAddAdvertisementPackage}
              disabled={!!busy["ad-add-pkg"]}
              style={{
                background: COLORS.gold,
                color: "rgb(var(--c-night))",
              }}
              className="flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded-lg disabled:opacity-50"
            >
              {busy["ad-add-pkg"] ? (
                <Loader2 size={12} className="animate-spin" />
              ) : (
                <Plus size={12} />
              )}
              {t("Ongeza Package", "Add Package")}
            </button>
          </div>
          {advertisementPackages.length === 0 ? (
            <p className="text-xs text-muted text-center py-3">
              {t("Hakuna packages.", "No packages yet.")}
            </p>
          ) : (
            <div className="divide-y divide-hairline">
              {advertisementPackages.map((pkg) => (
                <PackageRow
                  key={pkg.id}
                  pkg={pkg}
                  lang={lang}
                  onUpdateName={(name) => renameAdvertisement(pkg, name)}
                  onUpdatePrice={(v) =>
                    updateAdvertisementPackagePrice(pkg.id, v)
                  }
                  onToggle={() => toggleAdvertisementPackage(pkg.id)}
                  onDelete={() => handleDeleteAdvertisementPackage(pkg)}
                  isToggling={!!busy[`ad-pkg-t-${pkg.id}`]}
                  isDeleting={!!busy[`ad-pkg-d-${pkg.id}`]}
                  isUpdatingName={!!busy[`ad-pkg-name-${pkg.id}`]}
                  accentColor={COLORS.rust}
                  t={t}
                />
              ))}
            </div>
          )}
        </RevenueCard>

        {/* 7. FEE PREVIEW */}
        <FeePreviewCard
          lang={lang}
          listingFeeConfigs={listingFeeConfigs}
          successFee={successFee}
          reservationSettings={reservationSettings}
          reservationTiers={reservationTiers}
          boostFee={boostFee}
          boostPackages={boostPackages}
          leadingFee={leadingFee}
          leadingPackages={leadingPackages}
          adFee={adFee}
          advertisementPackages={advertisementPackages}
        />

        {/* 8. FEE HISTORY */}
        <FeeHistoryCard lang={lang} />

        <div
          className="rounded-xl border px-4 py-3 flex items-start gap-2.5"
          style={{
            background: `${COLORS.gold}08`,
            borderColor: `${COLORS.gold}30`,
          }}
        >
          <Info
            size={16}
            style={{ color: COLORS.goldText }}
            className="shrink-0 mt-0.5"
          />
          <p className="text-xs text-secondary leading-relaxed">
            {t(
              "Bofya jina la package kuhariri. Bofya kiasi kuhariri bei. Toggle kuwasha/kuzima.",
              "Click package name to edit. Click amount to edit price. Toggle to on/off."
            )}
          </p>
        </div>
      </div>
    </>
  );
}