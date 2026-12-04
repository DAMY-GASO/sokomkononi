import React, { useMemo, useState } from "react";
import {
  Users, Home, Handshake, Wallet, TrendingUp, BarChart3, Eye,
  MapPin, Tag, Download, FileText, FileSpreadsheet, File, Loader2, Calendar, UserPlus
} from "lucide-react";
import { COLORS, formatTZS, getCategory } from "../shared/constants.js";
import SectionHeader from "../shared/SectionHeader.jsx";
import { useLanguage } from "../../../../context/LanguageContext.jsx";
import { useReports } from "../../../../config/reportsStore.js";
import { useUsers } from "../../../../config/usersStore.js"; 
import {
  useListings,
  useHydratePublicListings,
} from "../../../../config/listingsStore.js";
import { downloadFile } from "../../../../api/client.js";
import { useDeals } from "../../../../config/dealsStore.js";
import { usePlatformRevenue, localDayKey } from "../shared/revenue.js";
import {
  DonutChart,
  HBarChart,
  VBarChart,
  LineChart,
  MiniRow,
} from "../shared/Charts.jsx";
import { CHART } from "../shared/chartColors.js";

// Timezone Fix
const formatDateTZ = (dateString) => {
  if (!dateString) return "";
  const d = new Date(dateString);
  return new Intl.DateTimeFormat("sw-TZ", {
    timeZone: "Africa/Dar_es_Salaam",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
};

const STREAM_COLORS = {
  listing:     CHART.slate,
  reservation: COLORS.green,
  boost:       COLORS.gold,
  leading:     COLORS.royalLight,
  advertise:   COLORS.rust,
  success:     COLORS.royal,
  bundle:      COLORS.goldInk,
};

const DEAL_STATUS_COLORS = {
  negotiating:            COLORS.gold,
  offer_sent:             COLORS.flame,
  accepted:               COLORS.green,
  reserved:               COLORS.royal,
  awaiting_final_payment: COLORS.royalLight,
  payment_proof_submitted:COLORS.goldInk,
  completed:              CHART.greenLight,
  disputed:               COLORS.rust,
  cancelled:              CHART.slate,
};

const LISTING_STATUS_COLORS = {
  live: COLORS.green,
  reserved: COLORS.gold,
  sold: COLORS.royalLight,
  pending_payment: COLORS.flame,
  approved_pending_payment: CHART.slate,
  pending_approval: COLORS.royal,
  paid_pending_approval: CHART.greenLight,
  in_review: COLORS.royal,
  needs_edit: COLORS.goldInk,
  draft: CHART.slateLight,
  rejected: COLORS.rust,
  paused: CHART.slate,
  expired: CHART.slateLight,
};

async function downloadReport(format, { period, from, to }) {
  const params = new URLSearchParams();
  params.set("format", format);
  if (period === "custom") {
    if (from) params.set("from", from);
    if (to) params.set("to", to);
  } else if (period) {
    params.set("period", period);
  }
  const path = `/finance/reports/export/?${params.toString()}`;
  // downloadFile inaweka Authorization na ina-refresh session token
  // (fetch ya moja kwa moja ilishindwa token ikiisha muda).
  const data = await downloadFile(path);
  const url = window.URL.createObjectURL(data);
  const a = document.createElement("a");
  a.href = url;
  const ext = format === "doc" ? "docx" : format;
  const suffix = period === "custom"
    ? `${from || "start"}_to_${to || "end"}`
    : period;
  a.download = `ripoti_${suffix}_${new Date().toISOString().slice(0, 10)}.${ext}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.URL.revokeObjectURL(url);
}

function DownloadPanel({ lang }) {
  const t = (sw, en) => (lang === "sw" ? sw : en);
  const [period, setPeriod] = useState("month");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const todayStr = new Date().toISOString().slice(0, 10);

  const periods = [
    { key: "today", label: t("Leo", "Today") },
    { key: "week", label: t("Wiki Hii", "This Week") },
    { key: "month", label: t("Mwezi Huu", "This Month") },
    { key: "year", label: t("Mwaka Huu", "This Year") },
    { key: "all", label: t("Zote", "All Time") },
    { key: "custom", label: t("Chagua Siku", "Custom Range") },
  ];

  const formats = [
    { key: "csv", label: "CSV", icon: FileSpreadsheet, color: COLORS.green },
    { key: "pdf", label: "PDF", icon: FileText, color: COLORS.rust },
    { key: "doc", label: "DOC", icon: File, color: COLORS.royal },
  ];

  const handleDownload = async (format) => {
    if (period === "custom" && (!from || !to)) {
      setError(t("Chagua tarehe ya kuanza na kumaliza.", "Select start and end date."));
      return;
    }
    if (period === "custom" && from > to) {
      setError(
        t(
          "Tarehe ya kuanza haiwezi kuwa baada ya tarehe ya mwisho.",
          "Start date cannot be after end date."
        )
      );
      return;
    }
    setBusy(format);
    setError("");
    setSuccess("");
    try {
      await downloadReport(format, { period, from, to });
      setSuccess(t("Ripoti imepakuliwa", "Report downloaded"));
      setTimeout(() => setSuccess(""), 2500);
    } catch (err) {
      setError(err?.message || t("Imeshindwa kupakua.", "Download failed."));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div
      className="rounded-xl border-2 p-4 sm:p-5 mb-5"
      style={{ borderColor: `${COLORS.gold}40`, background: `${COLORS.gold}05` }}
    >
      <div className="flex items-start gap-3 mb-4">
        <div
          style={{ background: `${COLORS.gold}20` }}
          className="w-10 h-10 rounded-lg flex items-center justify-center shrink-0"
        >
          <Download size={18} color={COLORS.gold} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-primary">
            {t("Pakua Ripoti", "Download Report")}
          </p>
          <p className="text-xs text-secondary mt-0.5">
            {t(
              "Chagua kipindi na muundo — ripoti itapakuliwa kwenye kifaa chako.",
              "Choose period and format — report will download to your device."
            )}
          </p>
        </div>
      </div>

      <p className="text-xs font-semibold text-secondary uppercase tracking-wide mb-1.5">
        {t("Kipindi", "Period")}
      </p>
      <div className="flex flex-wrap gap-1.5 mb-3">
        {periods.map((p) => (
          <button
            key={p.key}
            type="button"
            onClick={() => setPeriod(p.key)}
            style={{
              background: period === p.key ? COLORS.night : "rgb(var(--c-card))",
              color: period === p.key ? COLORS.sand : "var(--text-primary)",
              borderColor: COLORS.sandLine,
            }}
            className="text-xs font-semibold px-3 py-1.5 rounded-full border transition-colors"
          >
            {p.label}
          </button>
        ))}
      </div>

      {period === "custom" && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-3">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-semibold text-secondary flex items-center gap-1">
              <Calendar size={12} /> {t("Kuanzia", "From")}
            </span>
            <input
              type="date"
              value={from}
              max={to || todayStr}
              onChange={(e) => setFrom(e.target.value)}
              className="border border-hairline rounded-lg px-3 py-2 text-xs outline-none w-full focus:border-gold cursor-pointer"
              style={{ colorScheme: "light dark" }}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-semibold text-secondary flex items-center gap-1">
              <Calendar size={12} /> {t("Mpaka", "To")}
            </span>
            <input
              type="date"
              value={to}
              min={from || undefined}
              max={todayStr}
              onChange={(e) => setTo(e.target.value)}
              className="border border-hairline rounded-lg px-3 py-2 text-xs outline-none w-full focus:border-gold cursor-pointer"
              style={{ colorScheme: "light dark" }}
            />
          </label>
        </div>
      )}

      <p className="text-xs font-semibold text-secondary uppercase tracking-wide mb-1.5">
        {t("Muundo", "Format")}
      </p>
      <div className="grid grid-cols-3 gap-2">
        {formats.map(({ key, label, icon: Icon, color }) => (
          <button
            key={key}
            type="button"
            onClick={() => handleDownload(key)}
            disabled={!!busy}
            style={{
              background: "rgb(var(--c-card))",
              borderColor: `${color}40`,
              color,
            }}
            className="flex items-center justify-center gap-1.5 text-xs font-semibold px-3 py-2.5 rounded-lg border transition-colors hover:bg-page disabled:opacity-60"
          >
            {busy === key ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (
              <Icon size={14} />
            )}
            {label}
          </button>
        ))}
      </div>

      {error && (
        <p
          className="text-xs mt-3 px-3 py-2 rounded-lg"
          style={{ background: "rgba(193,80,46,0.1)", color: COLORS.rust }}
        >
          {error}
        </p>
      )}
      {success && (
        <p
          className="text-xs mt-3 px-3 py-2 rounded-lg"
          style={{ background: "rgba(47,109,79,0.1)", color: COLORS.green }}
        >
          {success}
        </p>
      )}
    </div>
  );
}

function ChartCard({ title, icon: Icon, iconColor, hint, children }) {
  return (
    <div
      style={{ borderColor: COLORS.sandLine, background: "rgb(var(--c-card))" }}
      className="rounded-xl border p-3 sm:p-4 min-w-0 w-full"
    >
      <div className="flex items-start justify-between gap-2 mb-2 sm:mb-3 min-w-0">
        <div className="flex items-center gap-2 min-w-0">
          <Icon size={16} color={iconColor} className="shrink-0" />
          <h3 className="text-sm font-semibold text-primary truncate">{title}</h3>
        </div>
        {hint && (
          <span className="shrink-0 text-xs font-medium text-muted">
            {hint}
          </span>
        )}
      </div>
      {children}
    </div>
  );
}

function LoadingBlock() {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-8">
      <div className="h-32 w-32 rounded-full skeleton" />
      <div className="h-3 w-24 rounded skeleton" />
    </div>
  );
}

export default function ReportsSection() {
  const { lang } = useLanguage();
  const apiReports = useReports(lang);
  const platformRevenue = usePlatformRevenue("all");
  useHydratePublicListings();
  const listings = useListings();
  const deals = useDeals();
  const localUsers = useUsers(); 

  const t = (sw, en) => (lang === "sw" ? sw : en);
  const locale = lang === "sw" ? "sw-TZ" : "en-US";

  // ── Users Breakdown ──
  const usersDonut = useMemo(() => {
    // 1. Kama API ipo, itumie
    if (apiReports?.usersBreakdown) {
      const u = apiReports.usersBreakdown;
      return [
        { label: t("Wauzaji Pekee", "Sellers Only"), value: u.sellers, display: u.sellers.toLocaleString("en-US"), color: COLORS.gold },
        { label: t("Wanunuzi Pekee", "Buyers Only"), value: u.buyers, display: u.buyers.toLocaleString("en-US"), color: COLORS.green },
        { label: t("Wote Wawili", "Both"), value: u.both, display: u.both.toLocaleString("en-US"), color: COLORS.royalLight },
        { label: t("Wapya", "Neither"), value: u.neither, display: u.neither.toLocaleString("en-US"), color: CHART.slateLight },
        { label: t("Admins", "Admins"), value: u.admins, display: u.admins.toLocaleString("en-US"), color: COLORS.rust },
      ].filter((d) => d.value > 0);
    }

    // 2. Fallback (Local Users)
    let sellersOnly = 0, buyersOnly = 0, bothRoles = 0, neitherRole = 0, totalAdmins = 0;
    localUsers.forEach((u) => {
      const role = u.role || "Neither";
      if (role === "Admin") totalAdmins++;
      else if (role === "Seller") sellersOnly++;
      else if (role === "Buyer") buyersOnly++;
      else if (role === "Both") bothRoles++;
      else neitherRole++;
    });
    return [
      { label: t("Wauzaji Pekee", "Sellers Only"), value: sellersOnly, display: sellersOnly.toLocaleString("en-US"), color: COLORS.gold },
      { label: t("Wanunuzi Pekee", "Buyers Only"), value: buyersOnly, display: buyersOnly.toLocaleString("en-US"), color: COLORS.green },
      { label: t("Wote Wawili", "Both"), value: bothRoles, display: bothRoles.toLocaleString("en-US"), color: COLORS.royalLight },
      { label: t("Wapya", "Neither"), value: neitherRole, display: neitherRole.toLocaleString("en-US"), color: CHART.slateLight },
      { label: t("Admins", "Admins"), value: totalAdmins, display: totalAdmins.toLocaleString("en-US"), color: COLORS.rust },
    ].filter((d) => d.value > 0);
  }, [localUsers, apiReports, lang]);

  const usersTotal = apiReports?.totalUsers ?? (localUsers.length || 0);

  // Users Growth Data (Cumulative & Rotating Window)
  const usersGrowthData = useMemo(() => {
    const growth = apiReports?.usersGrowth || [];
    const dayColors = {
      Mon: COLORS.royal, Tue: COLORS.royalLight, Wed: COLORS.gold, Thu: COLORS.flame, Fri: COLORS.goldInk, Sat: COLORS.green, Sun: CHART.greenLight,
    };

    const now = new Date();
    const tzDateStr = new Intl.DateTimeFormat("en-US", {
      timeZone: "Africa/Dar_es_Salaam",
      weekday: "short",
    }).format(now);
    
    const allDays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const todayIndex = allDays.indexOf(tzDateStr);
    const rotatingDays = [];
    for (let i = 1; i <= 7; i++) {
      rotatingDays.push(allDays[(todayIndex + i) % 7]);
    }

    const dayMap = {};
    growth.forEach((d) => {
      if (!d.date) return;
      try {
        const [year, month, day] = d.date.split("-").map(Number);
        const dateObj = new Date(year, month - 1, day);
        if (!isNaN(dateObj.getTime())) {
          const dayName = dateObj.toLocaleDateString("en-US", { weekday: "short" });
          dayMap[dayName] = d.cumulative || 0;
        }
      } catch (err) { /* Ignore */ }
    });

    return rotatingDays.map((day) => ({
      label: day,
      value: dayMap[day] || 0,
      display: (dayMap[day] || 0).toLocaleString("en-US"),
      color: dayColors[day],
    }));
  }, [apiReports]);
  
  // ── Listings Breakdown ──
  const listingsDonut = useMemo(() => {
    const labels = {
      live: t("Hai", "Live"), reserved: t("Imehifadhiwa", "Reserved"), sold: t("Imeuzwa", "Sold"),
      pending_payment: t("Rasimu (Haijawasilishwa)", "Drafts (Not submitted)"), approved_pending_payment: t("Inasubiri Malipo", "Awaiting Pay"),
      pending_approval: t("Inasubiri Admin", "Pending Review"), paid_pending_approval: t("Imelipwa", "Paid"),
      in_review: t("Inakaguliwa", "In Review"), needs_edit: t("Inahitaji Uhariri", "Needs Edit"),
      draft: t("Rasimu", "Draft"), rejected: t("Imekataliwa", "Rejected"),
      paused: t("Imesimamishwa", "Paused"), expired: t("Imeisha Muda", "Expired"),
    };

    // ✅ API data (kutoka reportsStore buildFromApi — listingsBreakdown)
    const apiBreakdown = apiReports?.listingsBreakdown;
    const apiHasBreakdown =
      apiBreakdown &&
      typeof apiBreakdown === "object" &&
      Object.keys(apiBreakdown).length > 0;

    if (apiHasBreakdown) {
      return Object.entries(apiBreakdown)
        .map(([key, count]) => ({
          label: labels[key] || key,
          value: Number(count) || 0,
          display: (Number(count) || 0).toLocaleString("en-US"),
          color: LISTING_STATUS_COLORS[key] || CHART.slateLight,
        }))
        .filter((d) => d.value > 0);
    }

    // Fallback
    const statuses = Object.keys(labels);
    return statuses
      .map((s) => {
        const count = listings.filter((l) => l.status === s).length;
        return {
          label: labels[s], value: count, display: count.toLocaleString("en-US"),
          color: LISTING_STATUS_COLORS[s] || CHART.slateLight,
        };
      })
      .filter((d) => d.value > 0);
  }, [listings, apiReports, lang]);

  // ── Deals Breakdown ──
  const dealsDonut = useMemo(() => {
    const labels = {
      negotiating: t("Inajadiliwa","Negotiating"), offer_sent: t("Ofa Imetumwa","Offer Sent"),
      accepted: t("Imekubaliwa","Accepted"), reserved: t("Imehifadhiwa","Reserved"),
      awaiting_final_payment: t("Malipo ya Mwisho","Final Payment"), payment_proof_submitted: t("Uthibitisho","Proof Sent"),
      completed: t("Imekamilika","Completed"), disputed: t("Mgogoro","Disputed"), cancelled: t("Imeghairiwa","Cancelled"),
    };

    // ✅ API data (kutoka reportsStore buildFromApi — dealsBreakdown)
    const apiBreakdown = apiReports?.dealsBreakdown;
    const apiHasBreakdown =
      apiBreakdown &&
      typeof apiBreakdown === "object" &&
      Object.keys(apiBreakdown).length > 0;

    if (apiHasBreakdown) {
      return Object.entries(apiBreakdown)
        .map(([key, count]) => ({
          label: labels[key] || key,
          value: Number(count) || 0,
          display: (Number(count) || 0).toLocaleString("en-US"),
          color: DEAL_STATUS_COLORS[key] || CHART.slateLight,
        }))
        .filter((d) => d.value > 0);
    }

    // Fallback
    return Object.keys(labels)
      .map((k) => {
        const count = deals.filter((d) => d.status === k).length;
        return {
          label: labels[k], value: count, display: count.toLocaleString("en-US"),
          color: DEAL_STATUS_COLORS[k],
        };
      })
      .filter((d) => d.value > 0);
  }, [deals, apiReports, lang]);

  // ── Revenue Donut ──
  const revenueDonut = useMemo(() => {
    const total = platformRevenue.total || 1;
    return platformRevenue.streams
      .map((s) => {
        const value = platformRevenue.byType[s.key] || 0;
        const pct = (value / total) * 100;
        return {
          label: `${s.label} (${pct.toFixed(1)}%)`,
          value: value, display: formatTZS(value),
          color: STREAM_COLORS[s.key] || CHART.slateLight,
        };
      })
      .filter((d) => d.value > 0);
  }, [platformRevenue]);

  // Revenue by Month
  const revenueByMonth = useMemo(() => {
    const apiMonths = apiReports?.revenueByMonth;
    if (Array.isArray(apiMonths) && apiMonths.length > 0) {
      return apiMonths.map((m) => ({
        label: m.label || m.month || "—",
        value: Number(m.total) || 0,
      }));
    }
    return [];
  }, [apiReports]);

  // Revenue by Day
  const revenueByDay = useMemo(() => {
    const apiDays = apiReports?.revenueByDay;
    if (Array.isArray(apiDays) && apiDays.length > 0) {
      return apiDays.map((d) => ({
        label: d.label || d.date || "—",
        value: Number(d.total) || 0,
      }));
    }
    return [];
  }, [apiReports]);

  const hasRevenueByDay = revenueByDay.some((d) => d.value > 0);

  // ── Reports Data ──
  const reports = useMemo(() => {
    const num = (v) => Number(v) || 0;
    const apiHasLoaded = apiReports?.source === "api";
    const pick = (api, local) => {
      const n = Number(api);
      if (apiHasLoaded && Number.isFinite(n)) return n;
      return Number(local) || 0;
    };
    const pickList = (api, local) =>
      Array.isArray(api) && api.length > 0 ? api : local;

    const byStatus = (st) => deals.filter((d) => d.status === st).length;

    // ✅ Tumia dealsBreakdown kutoka API (normalized) ikiwa ipo
    const apiStatus = apiReports?.dealsBreakdown || {};
    const apiHasDealsStatus =
      apiStatus &&
      typeof apiStatus === "object" &&
      Object.keys(apiStatus).length > 0;

    const dealsByStatus = apiHasDealsStatus
      ? apiStatus
      : {
          negotiating: byStatus("negotiating"),
          offer_sent: byStatus("offer_sent"),
          accepted: byStatus("accepted"),
          reserved: byStatus("reserved"),
          awaiting_final_payment: byStatus("awaiting_final_payment"),
          payment_proof_submitted: byStatus("payment_proof_submitted"),
          completed: byStatus("completed"),
          disputed: byStatus("disputed"),
          cancelled: byStatus("cancelled"),
        };

    const totalDeals = pick(apiReports.totalDeals, deals.length);
    const completedDeals = pick(apiReports.completedDeals, byStatus("completed"));

    const lsStatus = (st) => listings.filter((l) => l.status === st).length;
    const perDay = {};
    listings.forEach((l) => {
      const d = new Date(l.postedAt);
      if (Number.isNaN(d.getTime())) return;
      const k = localDayKey(d);
      perDay[k] = (perDay[k] || 0) + 1;
    });

    const group = (keyFn) => {
      const m = new Map();
      listings.forEach((l) => {
        const k = keyFn(l);
        if (!k) return;
        const e = m.get(k) || { key: k, count: 0, views: 0 };
        e.count += 1;
        e.views += num(l.views);
        m.set(k, e);
      });
      return Array.from(m.values()).sort((a, b) => b.views - a.views || b.count - a.count).slice(0, 5);
    };
    const topCategoriesLocal = group((l) => l.category).map((g) => ({ key: g.key, count: g.count, views: g.views }));
    const topLocationsLocal = group((l) => String(l.location || "").trim()).map((g) => ({ name: g.key, count: g.count, views: g.views }));
    const mostViewedLocal = listings
      .filter((l) => num(l.views) > 0)
      .sort((a, b) => num(b.views) - num(a.views))
      .slice(0, 5)
      .map((l) => ({ id: l.id, title: l.title, views: num(l.views), price: l.price }));

    return {
      ...apiReports,
      totalListings: pick(apiReports.totalListings, listings.length),
      liveListings: pick(apiReports.liveListings, lsStatus("live")),
      soldListings: pick(apiReports.soldListings, lsStatus("sold")),
      totalDeals, completedDeals,
      dealsByStatus,
      mostViewedListings: pickList(apiReports.mostViewedListings, mostViewedLocal),
      topCategories: pickList(apiReports.topCategories, topCategoriesLocal),
      topLocations: pickList(apiReports.topLocations, topLocationsLocal),
      topSellers: pickList(apiReports.topSellers, []),
    };
  }, [apiReports, listings, deals, locale]);

  // Listings Growth (Cumulative)
  const listingsGrowthData = useMemo(() => {
    const monthsSw = ["Jan","Feb","Mac","Apr","Mei","Jun","Jul","Ago","Sep","Okt","Nov","Des"];
    const DAYS = 30;

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const endMs = today.getTime() + 24 * 60 * 60 * 1000;

    const days = [];
    for (let i = DAYS - 1; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      days.push(d);
    }
    const startMs = days[0].getTime();

    let before = 0;
    const perDay = {};
    listings.forEach((l) => {
      const d = new Date(l.postedAt);
      if (Number.isNaN(d.getTime()) || d.getTime() < startMs) {
        before += 1;
        return;
      }
      const day = d.getTime() >= endMs ? today : d;
      const k = localDayKey(day);
      perDay[k] = (perDay[k] || 0) + 1;
    });

    let running = before;
    return days.map((d) => {
      running += perDay[localDayKey(d)] || 0;
      return {
        label: `${d.getDate()} ${monthsSw[d.getMonth()]}`,
        value: running,
        color: COLORS.green,
      };
    });
  }, [listings]);

  // Deals Status as Percentages
  const dealsStatusData = useMemo(() => {
    // ✅ Tumia keys zote 9 (sio 5) ili chart ionyeshe hali halisi
    const keys = [
      "negotiating", "offer_sent", "accepted", "reserved",
      "awaiting_final_payment", "payment_proof_submitted",
      "completed", "disputed", "cancelled",
    ];
    const labels = {
      negotiating: t("Inajadiliwa", "Negotiating"),
      offer_sent: t("Ofa Imetumwa", "Offer Sent"),
      accepted: t("Imekubaliwa", "Accepted"),
      reserved: t("Imehifadhiwa", "Reserved"),
      awaiting_final_payment: t("Malipo ya Mwisho", "Final Payment"),
      payment_proof_submitted: t("Uthibitisho", "Proof Sent"),
      completed: t("Imekamilika", "Completed"),
      disputed: t("Mgogoro", "Disputed"),
      cancelled: t("Imeghairiwa", "Cancelled"),
    };

    const totalInBuckets = keys.reduce(
      (sum, k) => sum + (reports.dealsByStatus?.[k] || 0),
      0
    );

    if (totalInBuckets === 0) {
      return keys.map((k) => ({
        label: labels[k],
        value: 0,
        display: `0% (0)`,
        color: DEAL_STATUS_COLORS[k] || COLORS.gold,
      }));
    }

    const raw = keys.map((k) => {
      const count = reports.dealsByStatus?.[k] || 0;
      const rawPct = (count / totalInBuckets) * 100;
      return {
        key: k,
        count,
        rawPct,
        floor: Math.floor(rawPct),
        remainder: rawPct - Math.floor(rawPct),
      };
    });

    const sumFloors = raw.reduce((s, p) => s + p.floor, 0);
    let toDistribute = 100 - sumFloors;

    const sortedByRemainder = [...raw].sort((a, b) => b.remainder - a.remainder);
    const adjustedPct = new Map();
    sortedByRemainder.forEach((p, idx) => {
      const extra = idx < toDistribute ? 1 : 0;
      adjustedPct.set(p.key, p.floor + extra);
    });

    return keys.map((k) => {
      const item = raw.find((p) => p.key === k);
      const pct = adjustedPct.get(k) || 0;
      return {
        label: labels[k],
        value: pct,
        display: `${pct}% (${item?.count || 0})`,
        color: DEAL_STATUS_COLORS[k] || COLORS.gold,
      };
    });
  }, [reports, lang]);

  return (
    <div className="w-full max-w-7xl mx-auto">
      <SectionHeader
        title={t("Ripoti & Uchanganuzi", "Reports & Analytics")}
        subtitle={t(
          "Uchanganuzi wa kina — graphs, trends, top lists na data zote za mfumo.",
          "Deep analytics — graphs, trends, top lists and all system data."
        )}
      />

      <DownloadPanel lang={lang} />

      {/* REVENUE ANALYTICS */}
      <div className="mb-2">
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-secondary">
          {t("Mapato ya Jukwaa", "Platform Revenue")}
        </h3>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 sm:gap-4 mb-5">
          <ChartCard
            title={t("Mapato kwa Njia", "Revenue by Stream")}
            icon={Wallet}
            iconColor={COLORS.gold}
            hint={t(`Jumla: ${formatTZS(platformRevenue.total)}`, `Total: ${formatTZS(platformRevenue.total)}`)}
          >
            {platformRevenue.loading ? (
              <LoadingBlock />
            ) : (
              <DonutChart
                data={revenueDonut}
                size={180}
                thickness={26}
                centerLabel="100%"
              />
            )}
          </ChartCard>

          <ChartCard
            title={t("Mapato — Siku 7", "Revenue — Last 7 Days")}
            icon={TrendingUp}
            iconColor={COLORS.gold}
            hint={t("Mwenendo wa kila siku", "Daily trend")}
          >
            {!hasRevenueByDay ? (
              <p className="py-6 text-center text-xs text-muted">
                {t("Hakuna mapato kwa siku 7 zilizopita", "No revenue in the last 7 days")}
              </p>
            ) : (
              <VBarChart
                data={revenueByDay.map((d) => ({ ...d, color: COLORS.gold }))}
                height={180}
                valueFormat={(v) =>
                  v >= 1_000_000 ? `${Math.round(v / 1_000_000)}M` : v >= 1000 ? `${Math.round(v / 1000)}k` : v
                }
              />
            )}
          </ChartCard>

          <ChartCard
            title={t("Mapato — Miezi 6", "Revenue — Last 6 Months")}
            icon={BarChart3}
            iconColor={COLORS.rust}
            hint={t("Kwa mwezi", "Per month")}
          >
            {revenueByMonth.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted">
                {t("Hakuna mapato kwa miezi 6 iliyopita", "No revenue in the last 6 months")}
              </p>
            ) : (
              <VBarChart
                data={revenueByMonth.map((m) => ({ ...m, color: COLORS.rust }))}
                height={180}
                valueFormat={(v) =>
                  v >= 1_000_000 ? `${Math.round(v / 1_000_000)}M` : v >= 1000 ? `${Math.round(v / 1000)}k` : v
                }
              />
            )}
          </ChartCard>
        </div>
      </div>

      {/* BREAKDOWNS */}
      <div className="mb-2">
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-secondary">
          {t("Mgawanyo", "Breakdowns")}
        </h3>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 sm:gap-4 mb-5">
          <ChartCard
            title={t("Mgawanyo wa Watumiaji", "User Breakdown")}
            icon={Users}
            iconColor={COLORS.royal}
            hint={t(`${usersTotal} watumiaji`, `${usersTotal} users`)}
          >
            <DonutChart
              data={usersDonut}
              size={180}
              thickness={26}
              centerLabel={usersTotal.toLocaleString("en-US")}
              centerSub={t("Watumiaji", "Users")}
            />
          </ChartCard>

          <ChartCard
            title={t("Ukuaji wa Watumiaji (Siku 7)", "Users Growth (7 Days)")}
            icon={UserPlus}
            iconColor={COLORS.royal}
            hint={t("Jumla ya watumiaji", "Total users")}
          >
            {usersGrowthData.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted">
                {t("Hakuna data bado", "No data yet")}
              </p>
            ) : (
              <VBarChart
                data={usersGrowthData}
                height={180}
                valueFormat={(v) => v.toLocaleString("en-US")}
              />
            )}
          </ChartCard>

          <ChartCard
            title={t("Mali kwa Hali", "Listings by Status")}
            icon={Home}
            iconColor={COLORS.green}
            hint={t(`${listings.length} mali`, `${listings.length} listings`)}
          >
            <DonutChart
              data={listingsDonut}
              size={180}
              thickness={26}
              centerLabel={listings.length.toLocaleString("en-US")}
              centerSub={t("Mali", "Listings")}
            />
          </ChartCard>

          <ChartCard
            title={t("Mgawanyo wa Deals", "Deals Breakdown")}
            icon={Handshake}
            iconColor={COLORS.royalLight}
            hint={t(`${reports.totalDeals} deals`, `${reports.totalDeals} deals`)}
          >
            {dealsDonut.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted">
                {t("Hakuna deals bado", "No deals yet")}
              </p>
            ) : (
              <DonutChart
                data={dealsDonut}
                size={180}
                thickness={26}
                centerLabel={reports.totalDeals.toLocaleString("en-US")}
                centerSub={t("Deals", "Deals")}
              />
            )}
          </ChartCard>
        </div>
      </div>

      {/* GROWTH */}
      <div className="mb-2">
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-secondary">
          {t("Ukuaji", "Growth")}
        </h3>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 sm:gap-4 mb-5">
          <ChartCard
            title={t("Ukuaji wa Mali (Siku 30)", "Listings Growth (Last 30 Days)")}
            icon={BarChart3}
            iconColor={COLORS.green}
            hint={t("Jumla ya mali", "Total listings")}
          >
            {listingsGrowthData.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted">
                {t("Hakuna data bado", "No data yet")}
              </p>
            ) : (
              <VBarChart
                data={listingsGrowthData}
                height={180}
                tickEvery={5}
                valueFormat={(v) => v.toLocaleString("en-US")}
              />
            )}
          </ChartCard>

          <ChartCard
            title={t("Mgawanyo wa Deals kwa Hali", "Deals by Status")}
            icon={Handshake}
            iconColor={COLORS.royal}
          >
            <VBarChart
              data={dealsStatusData}
              height={180}
              maxValue={100}
              valueFormat={(v) => `${v.toFixed(0)}%`}
            />
          </ChartCard>
        </div>
      </div>

      {/* TOP LISTS */}
      <div className="mb-2">
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-secondary">
          {t("Orodha za Juu", "Top Lists")}
        </h3>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 sm:gap-4">
          <ChartCard
            title={t("Kategoria Zinazoonekana Zaidi", "Top Categories")}
            icon={Tag}
            iconColor={CHART.slate}
          >
            {reports.topCategories?.length === 0 ? (
              <p className="text-xs text-muted text-center py-6">
                {t("Hakuna data bado", "No data yet")}
              </p>
            ) : (
              <HBarChart
                data={(reports.topCategories || []).map((c) => {
                  const cat = getCategory(c.key || c.slug || c.name);
                  return {
                    label: cat?.label?.[lang] || c.name || c.key,
                    value: c.count || 0,
                    color: CHART.slate,
                  };
                })}
                valueFormat={(v) => v.toLocaleString("en-US")}
              />
            )}
          </ChartCard>

          <ChartCard
            title={t("Maeneo Yanayoonekana Zaidi", "Top Locations")}
            icon={MapPin}
            iconColor={COLORS.rust}
          >
            {reports.topLocations?.length === 0 ? (
              <p className="text-xs text-muted text-center py-6">
                {t("Hakuna data bado", "No data yet")}
              </p>
            ) : (
              <HBarChart
                data={(reports.topLocations || []).map((loc) => ({
                  label: loc.name || loc.location || "—",
                  value: loc.count || 0,
                  color: COLORS.rust,
                }))}
                valueFormat={(v) => v.toLocaleString("en-US")}
              />
            )}
          </ChartCard>

          <ChartCard
            title={t("Mali Zinazoonekana Zaidi", "Most Viewed Listings")}
            icon={Eye}
            iconColor={COLORS.green}
          >
            {reports.mostViewedListings?.length === 0 ? (
              <p className="text-xs text-muted text-center py-6">
                {t("Hakuna data bado", "No data yet")}
              </p>
            ) : (
              <div>
                {(reports.mostViewedListings || []).slice(0, 5).map((l, i) => (
                  <MiniRow
                    key={l.id || i}
                    rank={i + 1}
                    label={l.title}
                    sub={formatTZS(l.price)}
                    value={`${(l.views || 0).toLocaleString("en-US")}`}
                    color={i === 0 ? COLORS.gold : i === 1 ? CHART.slateLight : i === 2 ? COLORS.goldInk : COLORS.green}
                  />
                ))}
              </div>
            )}
          </ChartCard>

          <ChartCard
            title={t("Wauzaji Bora (kwa Views)", "Top Sellers (by Views)")}
            icon={Users}
            iconColor={COLORS.royalLight}
          >
            {reports.topSellers?.length === 0 ? (
              <p className="text-xs text-muted text-center py-6">
                {t("Hakuna data bado", "No data yet")}
              </p>
            ) : (
              <div>
                {(reports.topSellers || []).slice(0, 5).map((s, i) => (
                  <MiniRow
                    key={i}
                    rank={i + 1}
                    label={s.name || "—"}
                    sub={`${s.listings || 0} ${t("mali", "listings")}`}
                    value={`${(s.views || 0).toLocaleString("en-US")}`}
                    color={i === 0 ? COLORS.gold : i === 1 ? CHART.slateLight : i === 2 ? COLORS.goldInk : COLORS.royalLight}
                  />
                ))}
              </div>
            )}
          </ChartCard>
        </div>
      </div>
    </div>
  );
}