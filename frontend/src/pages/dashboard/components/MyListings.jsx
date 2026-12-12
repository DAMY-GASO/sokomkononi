// ============================================================
// src/pages/dashboard/components/MyListings.jsx
// B.4 — FINAL v2
//
// Marekebisho:
//  Bulk delete undo — item MOJA kwa kundi (si per-item)
//  Single delete undo — inathibitisha { ok: false }
//  Polling kila sekunde 60 (listings zinabaki fresh)
//  Timestamp "Imesasishwa" + kitufe cha Refresh
//  Analytics modal kwa kila listing
//  Fix: duplicate inatumia category (backend inahitaji fix pia)
// ============================================================
import React, { useState, useMemo, useEffect, useCallback } from "react";
import {
  PlusCircle, Edit3, Trash2, Pause, Play, CheckCircle2,
  Rocket, TrendingUp, Megaphone, Eye, MapPin, Tag, Search,
  Loader2, AlertCircle, Pencil, Send, Wallet,
  Copy, CheckSquare, Square, X, BarChart3, RefreshCw,
} from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import {
  COLORS, formatTZS, timeAgo, getCategory,
  isBoostActive, isLeadingActive,
} from "./shared.js";
import StatusBadge from "../admin/shared/StatusBadge";
import ListingImage from "../../../components/ListingImage.jsx";
import { getCategoryIcon } from "../../../config/categoriesStore.js";
import { useLanguage } from "../../../context/LanguageContext.jsx";
import { useAuth } from "../../../config/authStore.js";
import { useToast } from "../../../components/Toast.jsx";
import { useConfirm } from "../../../components/ConfirmDialog.jsx";
import { startUndo } from "../../../config/undoStore.js";
import {
  restoreListingAsync,
  markSoldAsync,
  getMyListings,
  saveMyListings,
  publishListingAsync,
  fetchMyListingsFromApi,
  pauseListingAsync,
  unpauseListingAsync,
  removeListingAsync,
} from "../../../config/listingsStore.js";
import { usePollingRefresh } from "../hooks/usePollingRefresh.js";
import ListingAnalyticsModal from "./ListingAnalyticsModal.jsx";

const POLL_INTERVAL_MS = 60_000;

// ============================================================
// HELPERS
// ============================================================
function normalizeStatus(s) {
  if (s == null) return "";
  const v = String(s).trim().toLowerCase();
  // "in_review" ni jina la zamani la "pending_approval" (sawa na Moderation)
  return v === "in_review" ? "pending_approval" : v;
}

function categoryToString(cat) {
  if (cat == null) return "";
  if (typeof cat === "string") return cat;
  if (typeof cat === "object") {
    return cat.slug || cat.key || cat.name || "";
  }
  return String(cat);
}

function normalizeCategoryInCache() {
  try {
    const mine = getMyListings();
    if (!Array.isArray(mine) || mine.length === 0) return;

    let changed = false;
    const cleaned = mine.map((l) => {
      if (l && typeof l.category === "object" && l.category !== null) {
        changed = true;
        return { ...l, category: categoryToString(l.category) };
      }
      return l;
    });

    if (changed) {
      saveMyListings(cleaned);
    }
  } catch (err) {
    console.warn("[MyListings] cache cleanup failed:", err);
  }
}

function getPhotos(listing) {
  if (!listing) return [];
  const arr =
    (Array.isArray(listing.photos) && listing.photos) ||
    (Array.isArray(listing.images) && listing.images) ||
    [];
  const urls = arr
    .map((img) => {
      if (!img) return null;
      if (typeof img === "string") return img;
      return (
        img.image_url || img.url || img.image || img.src || img.file || null
      );
    })
    .filter(Boolean);
  if (urls.length) return urls;
  if (listing.imageUrl) return [listing.imageUrl];
  return [];
}

function isFreeListing(listing) {
  if (!listing) return false;
  const ps = String(
    listing.paymentStatus ?? listing.payment_status ?? ""
  ).toUpperCase();
  if (ps === "FREE") return true;
  const raw = listing.feeAmount ?? listing.fee_amount;
  if (raw === null || raw === undefined || raw === "") return false;
  return Number(raw) === 0;
}

function isUnpaid(listing) {
  if (!listing) return false;
  if (isFreeListing(listing)) return false;

  const s = normalizeStatus(listing.status);

  // pending_payment = bado haijawasilishwa; ada hulipwa baada ya admin kukagua
  if (s === "approved_pending_payment") {
    return true;
  }

  if (
    ["draft", "pending_payment", "live", "reserved", "sold", "paused", "in_review",
     "rejected", "expired", "needs_edit", "paid_pending_approval",
     "pending_approval"].includes(s)
  ) {
    return false;
  }

  return listing.isPaid === false;
}

function timeAgoShort(ts, lang) {
  if (!ts) return "";
  const sec = Math.floor((Date.now() - ts) / 1000);
  if (sec < 30) return lang === "sw" ? "sasa hivi" : "just now";
  if (sec < 60) return lang === "sw" ? `sekunde ${sec}` : `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return lang === "sw" ? `dakika ${min}` : `${min}m ago`;
  const hr = Math.floor(min / 60);
  return lang === "sw" ? `saa ${hr}` : `${hr}h ago`;
}

// ── Bulk actions eligibility ──────────────────────────────
const BULK_ELIGIBLE = {
  pause: (s) => s === "live",
  resume: (s) => s === "paused",
  submit: (s) => ["draft", "pending_payment", "needs_edit", "rejected"].includes(s),
  delete: (s) => !["sold", "reserved"].includes(s),
};

// ============================================================
// MARK SOLD CONFIRM MODAL
// ============================================================
function MarkSoldConfirmModal({ listing, lang, busy, onConfirm, onClose }) {
  if (!listing) return null;
  const t = (sw, en) => (lang === "sw" ? sw : en);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
      <div className="bg-card rounded-2xl max-w-sm w-full p-6">
        <div className="text-center mb-5">
          <div
            style={{ background: "rgba(47,109,79,0.12)" }}
            className="w-14 h-14 rounded-full flex items-center justify-center mx-auto mb-3"
          >
            <CheckCircle2 size={26} color={COLORS.green} />
          </div>
          <h3 className="text-lg font-bold text-primary">
            {t("Weka kama Imeuzwa?", "Mark as Sold?")}
          </h3>
          <p className="text-sm text-secondary mt-2 break-words">
            {listing.title}
          </p>
          <p className="text-xs text-muted mt-2">
            {t(
              "Tangazo hili halitaonekana kwenye kurasa za umma. Litaonekana kwenye 'Mali Zangu' kama imeuzwa.",
              "This listing will no longer appear on public pages. It will remain in 'My Listings' as sold."
            )}
          </p>
        </div>

        <div className="flex gap-2">
          <button
            onClick={onClose}
            disabled={busy}
            className="flex-1 py-2.5 border border-hairline rounded-lg text-sm font-semibold text-secondary disabled:opacity-50"
          >
            {t("Ghairi", "Cancel")}
          </button>
          <button
            onClick={() => onConfirm(listing)}
            disabled={busy}
            style={{ background: COLORS.green, color: "white" }}
            className="flex-1 py-2.5 rounded-lg text-sm font-semibold disabled:opacity-60 flex items-center justify-center gap-1.5"
          >
            {busy ? (
              <>
                <Loader2 size={14} className="animate-spin" />
                {t("Inafanya...", "Working...")}
              </>
            ) : (
              <>
                <CheckCircle2 size={14} />
                {t("Ndio, Imeuzwa", "Yes, Mark Sold")}
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

// ============================================================
// ACTION BUTTON
// ============================================================
function ActionBtn({
  icon: Icon, label, color, onClick, disabled,
  danger, spin, className = "",
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex items-center gap-1.5 rounded-lg border bg-card px-2.5 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
        danger ? "hover:bg-rust/10" : "hover:bg-sand"
      } ${className}`}
      style={{
        borderColor: danger ? "rgba(193,80,46,0.3)" : COLORS.sandLine,
        color,
      }}
    >
      <Icon size={12} className={`shrink-0 ${spin ? "animate-spin" : ""}`} />
      {label}
    </button>
  );
}

// ============================================================
// LISTING CARD
// ============================================================
function ListingCard({
  listing, lang, onRemove, onBoost, onLeading, onAdvertise,
  onPause, onResume, onMarkSold, onPay, onEdit, onSubmitReview,
  onDuplicate, onAnalytics, busy,
  selectMode = false, selected = false, onToggleSelect,
}) {
  const t = (sw, en) => (lang === "sw" ? sw : en);

  const status = normalizeStatus(listing.status);
  const categorySlug = categoryToString(listing.category);
  const category = getCategory(categorySlug);
  const CategoryIcon = getCategoryIcon(category?.iconKey) || Tag;
  const catLabel =
    category?.label?.[lang] ||
    category?.label?.sw ||
    categorySlug ||
    "—";

  const isBusy = busy === "delete";
  const photos = getPhotos(listing);
  const hasManyPhotos = photos.length > 1;
  const isLiveOrReserved = status === "live" || status === "reserved";
  const featured = isBoostActive(listing);
  const leading = isLeadingActive(listing);
  const viewable = ["live", "reserved", "paused", "sold"].includes(status);
  const detailTo = `/mali/${listing.id}`;

  const Thumb = (
    <div
      className="relative h-24 shrink-0 overflow-hidden rounded-xl sm:h-28"
      style={{ width: hasManyPhotos ? "100%" : "6rem" }}
    >
      {photos.length === 0 ? (
        <div className="flex h-full w-full items-center justify-center bg-sand">
          <CategoryIcon size={24} color={COLORS.night} />
        </div>
      ) : hasManyPhotos ? (
        <div className="no-scrollbar flex h-full w-full snap-x snap-mandatory gap-1 overflow-x-auto scroll-smooth">
          {photos.map((url, idx) => (
            <div
              key={idx}
              className="relative h-full shrink-0 snap-center overflow-hidden rounded-xl"
              style={{ width: "6.5rem" }}
            >
              <ListingImage
                src={url}
                variant="thumb"
                alt={`${listing.title} — ${idx + 1}`}
                ratio="aspect-square"
                fallback={
                  idx === 0 ? (
                    <CategoryIcon size={24} color={COLORS.night} />
                  ) : null
                }
              />
              <span className="pointer-events-none absolute bottom-1 right-1 rounded-full bg-black/60 px-1.5 py-0.5 text-xs font-semibold text-white">
                {idx + 1}/{photos.length}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <ListingImage
          src={photos[0]}
          variant="thumb"
          alt={listing.title}
          ratio="aspect-square"
          fallback={<CategoryIcon size={24} color={COLORS.night} />}
        />
      )}
    </div>
  );

  const Title = (
    <p className="line-clamp-2 break-words text-sm font-semibold leading-snug text-primary">
      {listing.title}
    </p>
  );

  return (
    <div
      className={`relative w-full min-w-0 max-w-full overflow-hidden rounded-2xl border-[1.5px] bg-card p-2 shadow-[0_1px_2px_rgba(1,25,87,0.04)] transition-all duration-200 hover:border-gold sm:p-2.5 ${
        featured ? "border-gold" : "border-sandline"
      } ${status === "sold" ? "opacity-80" : ""} ${selected ? "ring-2 ring-night" : ""}`}
    >
      {selectMode && (
        <button
          type="button"
          onClick={() => onToggleSelect?.(listing.id)}
          aria-pressed={selected}
          aria-label={selected ? t("Ondoa uchaguzi", "Deselect") : t("Chagua", "Select")}
          className="absolute left-3 top-3 z-10 flex h-6 w-6 items-center justify-center rounded-md bg-white/95 shadow"
        >
          {selected ? (
            <CheckSquare size={16} color={COLORS.night} />
          ) : (
            <Square size={16} color={COLORS.night} />
          )}
        </button>
      )}
      <div className="flex min-w-0 items-start gap-3">
        {viewable ? (
          <Link
            to={detailTo}
            className={hasManyPhotos ? "min-w-0 flex-1" : "shrink-0"}
          >
            {Thumb}
          </Link>
        ) : (
          <div className={hasManyPhotos ? "min-w-0 flex-1" : "shrink-0"}>
            {Thumb}
          </div>
        )}

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            {viewable ? (
              <Link to={detailTo} className="min-w-0 flex-1 hover:text-gold-ink">
                {Title}
              </Link>
            ) : (
              <div className="min-w-0 flex-1">{Title}</div>
            )}
            <StatusBadge status={listing.status} lang={lang} />
          </div>

          <p className="mt-1 text-base font-bold leading-tight text-night">
            {formatTZS(listing.price)}
          </p>

          {isUnpaid(listing) &&
            listing.feeAmount > 0 &&
            status !== "approved_pending_payment" && (
              <div
                className="mt-1.5 flex items-center gap-2 rounded-lg px-2.5 py-1.5"
                style={{ background: "rgba(193,80,46,0.10)", color: COLORS.rust }}
              >
                <AlertCircle size={12} className="shrink-0" />
                <span className="text-xs font-semibold leading-tight">
                  {t("Haijalipwa", "Unpaid")} · {formatTZS(listing.feeAmount)}
                </span>
              </div>
            )}

          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-secondary">
            <span className="flex min-w-0 items-center gap-1">
              <CategoryIcon size={12} className="shrink-0" />
              <span className="truncate">{catLabel}</span>
            </span>
            {listing.location && (
              <span className="flex min-w-0 items-center gap-1">
                <MapPin size={12} className="shrink-0" />
                <span className="truncate">{listing.location}</span>
              </span>
            )}
          </div>

          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
            <span className="flex items-center gap-1">
              <Eye size={10} />
              {listing.views || 0}
            </span>
            <span>•</span>
            <span>{timeAgo(listing.postedAt, lang)}</span>
            {Number(listing.inquiries) > 0 && (
              <>
                <span>•</span>
                <span>{t(`${listing.inquiries} maulizo`, `${listing.inquiries} inquiries`)}</span>
              </>
            )}
            {Number(listing.reservationCount) > 0 && (
              <>
                <span>•</span>
                <span>
                  {t(
                    `${listing.reservationCount} reservation`,
                    `${listing.reservationCount} reservations`
                  )}
                </span>
              </>
            )}
            {featured && (
              <span className="rounded-full bg-gold px-2 py-0.5 text-xs font-semibold text-night">
                {t("Imeangaziwa", "Featured")}
              </span>
            )}
            {leading && (
              <span className="rounded-full bg-green px-2 py-0.5 text-xs font-semibold text-white">
                {t("Kipaumbele", "Priority")}
              </span>
            )}
          </div>

          {status === "needs_edit" && (
            <div
              className="mt-1.5 rounded-lg px-2.5 py-1.5"
              style={{ background: "rgba(163,95,0,0.08)" }}
            >
              <p
                className="text-xs font-semibold leading-tight"
                style={{ color: COLORS.goldInk }}
              >
                {t("Admin ameomba uhariri:", "Admin requested edit:")}{" "}
                {listing.rejectionReason}
              </p>
            </div>
          )}

          {status === "pending_approval" && (
            <div
              className="mt-1.5 rounded-lg px-2.5 py-1.5"
              style={{ background: "rgba(0,98,253,0.08)" }}
            >
              <p
                className="text-xs font-semibold leading-tight"
                style={{ color: COLORS.royal }}
              >
                {t(
                  "Imewasilishwa — inasubiri admin akague",
                  "Submitted — awaiting admin review"
                )}
              </p>
            </div>
          )}

          {status === "approved_pending_payment" && (
            <div
              className="mt-1.5 rounded-lg px-2.5 py-1.5"
              style={{ background: "rgba(47,109,79,0.08)" }}
            >
              <p
                className="text-xs font-semibold leading-tight"
                style={{ color: COLORS.green }}
              >
                {isFreeListing(listing)
                  ? t(
                      "Admin amekagua — linasubiri kuchapishwa (hakuna ada)",
                      "Admin reviewed — about to be published (no fee)"
                    )
                  : t(
                      "Admin amekagua — lipa ada ili liidhinishwe",
                      "Admin reviewed — pay fee to publish"
                    )}
              </p>
            </div>
          )}

          {status === "paid_pending_approval" && (
            <div
              className="mt-1.5 rounded-lg px-2.5 py-1.5"
              style={{ background: "rgba(0,98,253,0.08)" }}
            >
              <p
                className="text-xs font-semibold leading-tight"
                style={{ color: COLORS.royal }}
              >
                {t(
                  "Umelipa — inasubiri idhini ya mwisho",
                  "Paid — awaiting final approval"
                )}
              </p>
            </div>
          )}

          {status === "rejected" && listing.rejectionReason && (
            <p
              style={{ color: COLORS.rust }}
              className="mt-1.5 line-clamp-2 rounded-lg bg-rust/10 px-2 py-1 text-xs"
            >
              {listing.rejectionReason}
            </p>
          )}
        </div>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-sandline pt-2.5">
        {status === "approved_pending_payment" && !isFreeListing(listing) && (
          <button
            type="button"
            onClick={() => onPay?.(listing.id, listing)}
            disabled={isBusy}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50"
            style={{ background: COLORS.rust, color: "white" }}
          >
            <Wallet size={12} />
            {t("Lipa Sasa", "Pay Now")}
          </button>
        )}

        {status === "needs_edit" && (
          <button
            type="button"
            onClick={() => onEdit?.(listing.id)}
            disabled={isBusy}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50"
            style={{ background: COLORS.goldInk, color: "white" }}
          >
            <Pencil size={12} />
            {t("Hariri Sasa", "Edit Now")}
          </button>
        )}

        {["draft", "pending_payment", "needs_edit", "rejected"].includes(status) && (
          <button
            type="button"
            onClick={() => onSubmitReview?.(listing.id)}
            disabled={isBusy}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50"
            style={{ background: COLORS.rust, color: "white" }}
          >
            <Send size={12} />
            {status === "needs_edit"
              ? t("Wasilisha Tena", "Resubmit")
              : status === "rejected"
                ? t("Wasilisha Tena", "Resubmit")
                : t("Wasilisha kwa Admin", "Submit for Review")}
          </button>
        )}

        {isUnpaid(listing) && status !== "approved_pending_payment" && (
          <button
            type="button"
            onClick={() => onPay?.(listing.id, listing)}
            disabled={isBusy}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50"
            style={{ background: COLORS.rust, color: "white" }}
          >
            <Wallet size={12} />
            {t("Lipa Sasa", "Pay Now")}
          </button>
        )}

        <ActionBtn
          icon={Edit3}
          label={t("Hariri", "Edit")}
          color={COLORS.night}
          onClick={() => onEdit?.(listing.id)}
          disabled={isBusy}
        />

        <ActionBtn
          icon={Copy}
          label={t("Nakili", "Duplicate")}
          color={COLORS.night}
          onClick={() => onDuplicate?.(listing.id)}
          disabled={isBusy}
        />

        <ActionBtn
          icon={BarChart3}
          label={t("Analytics", "Analytics")}
          color={COLORS.night}
          onClick={() => onAnalytics?.(listing.id)}
          disabled={isBusy}
        />

        {isLiveOrReserved && (
          <>
            <ActionBtn
              icon={Rocket}
              label={t("Angaza", "Boost")}
              color={COLORS.goldInk}
              onClick={() => onBoost?.(listing.id)}
              disabled={isBusy}
            />
            <ActionBtn
              icon={TrendingUp}
              label={t("Kipaumbele", "Priority")}
              color={COLORS.green}
              onClick={() => onLeading?.(listing.id)}
              disabled={isBusy}
            />
            <ActionBtn
              icon={Megaphone}
              label={t("Tangaza", "Advertise")}
              color={COLORS.rust}
              onClick={() => onAdvertise?.(listing.id)}
              disabled={isBusy}
            />
          </>
        )}

        {status === "live" && (
          <ActionBtn
            icon={Pause}
            label={t("Simamisha", "Pause")}
            color={COLORS.night}
            onClick={() => onPause?.(listing.id)}
            disabled={isBusy}
          />
        )}
        {status === "paused" && (
          <ActionBtn
            icon={Play}
            label={t("Endelea", "Resume")}
            color={COLORS.green}
            onClick={() => onResume?.(listing.id)}
            disabled={isBusy}
          />
        )}
        {isLiveOrReserved && (
          <ActionBtn
            icon={CheckCircle2}
            label={t("Imeuzwa", "Sold")}
            color={COLORS.green}
            onClick={() => onMarkSold?.(listing.id)}
            disabled={isBusy}
          />
        )}

        {BULK_ELIGIBLE.delete(status) && (
          <ActionBtn
            icon={isBusy ? Loader2 : Trash2}
            label={t("Futa", "Delete")}
            color={COLORS.rust}
            onClick={() => onRemove(listing.id)}
            disabled={isBusy}
            spin={isBusy}
            danger
            className="ml-auto"
          />
        )}
      </div>
    </div>
  );
}

// ============================================================
// MAIN COMPONENT
// ============================================================
export default function MyListings({
  listings = [],
  onRemove,
  onBoost,
  onLeading,
  onAdvertise,
  onPaid,
  onPause,
  onResume,
  onMarkSold,
  onPostNew,
  onEdit,
  onDuplicate,
}) {
  const { lang } = useLanguage();
  const { user } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const navigate = useNavigate();
  const t = (sw, en) => (lang === "sw" ? sw : en);

  const [confirmSold, setConfirmSold] = useState(null);
  const [markingSold, setMarkingSold] = useState(false);
  const [analyticsListingId, setAnalyticsListingId] = useState(null);

  // Polling
  const pollFetcher = useCallback(async () => {
    await fetchMyListingsFromApi({ force: true });
  }, []);
  const { refresh, isRefreshing, lastRefreshedAt } = usePollingRefresh(
    pollFetcher,
    { intervalMs: POLL_INTERVAL_MS, enabled: Boolean(user?.id) }
  );

  useEffect(() => {
    normalizeCategoryInCache();
    fetchMyListingsFromApi({ force: true });
  }, []);

  const goToPayment = (id) => {
    if (String(id).startsWith("temp_")) {
      alert(
        lang === "sw"
          ? "Tangazo lako bado halijathibitishwa. Subiri sekunde chache."
          : "Your listing hasn't synced yet. Please wait."
      );
      return;
    }
    navigate(`/dashboard/pay-listing?id=${id}`);
  };

  const [filter, setFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [busy, setBusy] = useState({});

  // ── Bulk selection ─────────────────────────────────────────
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState(() => new Set());
  const [bulkBusy, setBulkBusy] = useState(null);

  useEffect(() => {
    setSelected(new Set());
  }, [filter, searchQuery]);

  const filtered = useMemo(() => {
    let list = [...listings];

    if (filter === "unpaid") {
      list = list.filter((l) => isUnpaid(l));
    } else if (filter !== "all") {
      list = list.filter(
        (l) => normalizeStatus(l.status) === filter
      );
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      list = list.filter((l) => {
        const catStr = categoryToString(l.category).toLowerCase();
        return (
          l.title?.toLowerCase().includes(q) ||
          l.location?.toLowerCase().includes(q) ||
          catStr.includes(q)
        );
      });
    }

    return list.sort(
      (a, b) =>
        new Date(b.postedAt || 0).getTime() -
        new Date(a.postedAt || 0).getTime()
    );
  }, [listings, filter, searchQuery]);

  const filters = [
    { key: "all", label: { sw: "Zote", en: "All" } },
    { key: "unpaid", label: { sw: "Haijalipwa", en: "Unpaid" } },
    { key: "pending_approval", label: { sw: "Inasubiri Admin", en: "Pending Review" } },
    { key: "needs_edit", label: { sw: "Inahitaji Uhariri", en: "Needs Edit" } },
    { key: "approved_pending_payment", label: { sw: "Lipa Sasa", en: "Pay Now" } },
    { key: "paid_pending_approval", label: { sw: "Inasubiri Idhini", en: "Pending Approval" } },
    { key: "live", label: { sw: "Hai", en: "Live" } },
    { key: "reserved", label: { sw: "Imehifadhiwa", en: "Reserved" } },
    { key: "sold", label: { sw: "Imeuzwa", en: "Sold" } },
    { key: "paused", label: { sw: "Imesimama", en: "Paused" } },
    { key: "rejected", label: { sw: "Imekataliwa", en: "Rejected" } },
    { key: "expired", label: { sw: "Imeisha Muda", en: "Expired" } },
  ];

  const selectedListings = useMemo(
    () => listings.filter((l) => selected.has(String(l.id))),
    [listings, selected]
  );
  const bulkCounts = useMemo(() => {
    const counts = {};
    Object.entries(BULK_ELIGIBLE).forEach(([kind, ok]) => {
      counts[kind] = selectedListings.filter((l) => ok(normalizeStatus(l.status))).length;
    });
    return counts;
  }, [selectedListings]);

  const allFilteredSelected =
    filtered.length > 0 && filtered.every((l) => selected.has(String(l.id)));

  const toggleSelect = (id) =>
    setSelected((prev) => {
      const next = new Set(prev);
      const k = String(id);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });

  const toggleSelectAll = () =>
    setSelected(allFilteredSelected ? new Set() : new Set(filtered.map((l) => String(l.id))));

  const exitSelectMode = () => {
    setSelectMode(false);
    setSelected(new Set());
  };

  const BULK_TEXT = {
    pause: {
      title: { sw: "Simamisha matangazo?", en: "Pause listings?" },
      desc: { sw: "Matangazo yaliyochaguliwa yatasimamishwa.", en: "The selected listings will be paused." },
      ok: { sw: "Simamisha", en: "Pause" },
      done: { sw: "yamesimamishwa", en: "paused" },
    },
    resume: {
      title: { sw: "Endeleza matangazo?", en: "Resume listings?" },
      desc: { sw: "Matangazo yaliyosimama yatarudi hewani.", en: "The paused listings will go live again." },
      ok: { sw: "Endeleza", en: "Resume" },
      done: { sw: "yameendelezwa", en: "resumed" },
    },
    submit: {
      title: { sw: "Wasilisha kwa Admin?", en: "Submit for review?" },
      desc: { sw: "Matangazo yaliyochaguliwa yatatumwa kwa admin kukaguliwa.", en: "The selected listings will be sent to admin for review." },
      ok: { sw: "Wasilisha", en: "Submit" },
      done: { sw: "yamewasilishwa", en: "submitted" },
    },
    delete: {
      title: { sw: "Futa matangazo?", en: "Delete listings?" },
      desc: {
        sw: "Matangazo yaliyochaguliwa yataingizwa kwenye Recycle Bin. Unaweza kurejesha kwa dakika 5.",
        en: "Selected listings will be moved to Recycle Bin. You can restore within 5 minutes.",
      },
      ok: { sw: "Futa", en: "Delete" },
      done: { sw: "yamefutwa", en: "deleted" },
    },
  };

  const runBulk = async (kind) => {
    if (bulkBusy) return;
    const items = selectedListings.filter((l) =>
      BULK_ELIGIBLE[kind](normalizeStatus(l.status))
    );
    if (!items.length) return;

    const txt = BULK_TEXT[kind];
    const ok = await confirm({
      title: `${txt.title[lang]} (${items.length})`,
      description: txt.desc[lang],
      confirmLabel: txt.ok[lang],
      cancelLabel: t("Ghairi", "Cancel"),
      danger: kind === "delete",
    });
    if (!ok) return;

    setBulkBusy(kind);
    let success = 0;
    let failed = 0;
    const succeededItems = [];

    for (const l of items) {
      if (String(l.id).startsWith("temp_")) {
        failed += 1;
        continue;
      }
      let res;
      try {
        if (kind === "delete") {
          res = await removeListingAsync(l.id);
          if (res?.ok) succeededItems.push(l);
        } else {
          const fn =
            kind === "pause" ? pauseListingAsync
            : kind === "resume" ? unpauseListingAsync
            : publishListingAsync;
          res = await fn(l.id);
        }
      } catch (err) {
        res = { ok: false, error: err };
      }
      if (res?.ok) success += 1;
      else failed += 1;
    }

    // FIX: Undo ya bulk delete — item MOJA kwa kundi
    if (kind === "delete" && succeededItems.length > 0) {
      const ids = succeededItems.map((l) => l.id);
      const titles = succeededItems.map((l) => l.title).filter(Boolean);
      const message =
        titles.length === 1
          ? t(
              `"${titles[0]}" imefutwa. Unaweza kuirejesha.`,
              `"${titles[0]}" deleted. You can undo.`
            )
          : t(
              `Matangazo ${titles.length} yamefutwa. Unaweza kuyarejesha.`,
              `${titles.length} listings deleted. You can undo.`
            );

      startUndo({
        type: "listing",
        ids,
        title: titles.length === 1 ? titles[0] : `${titles.length}`,
        message,
        onRestore: async () => {
          const errors = [];
          for (const l of succeededItems) {
            try {
              const res = await restoreListingAsync(l.id);
              if (res && res.ok === false) {
                errors.push({ id: l.id, error: res.error });
              }
            } catch (err) {
              errors.push({ id: l.id, error: err });
            }
          }
          if (errors.length > 0) {
            throw errors[0].error || new Error("Restore failed");
          }
          return { ok: true };
        },
      });
    }

    setBulkBusy(null);
    setSelected(new Set());
    fetchMyListingsFromApi({ force: true });

    if (failed === 0) {
      toast.success(
        t(`Matangazo ${success} ${txt.done.sw}.`, `${success} listing(s) ${txt.done.en}.`)
      );
    } else if (success === 0) {
      toast.error(
        t(`Hakuna tangazo lililofanikiwa (${failed} yameshindwa).`, `None succeeded (${failed} failed).`)
      );
    } else {
      toast.error(
        t(`${success} yamefanikiwa, ${failed} yameshindwa.`, `${success} succeeded, ${failed} failed.`)
      );
    }
  };

  // Duplicate
  const handleDuplicate = (id) => {
    const l = listings.find((x) => String(x.id) === String(id));
    if (!l) return;
    if (onDuplicate) {
      onDuplicate(l);
      return;
    }
    navigate("/dashboard/post", {
      state: {
        duplicateFrom: {
          id: l.id,
          category: categoryToString(l.category),
          title: l.title || "",
          price: l.price || 0,
          location: l.location || "",
          description: l.description || "",
          attributes: l.attributes || {},
          latitude: l.latitude ?? null,
          longitude: l.longitude ?? null,
          address_text: l.address_text || "",
          region: l.region || "",
        },
      },
    });
  };

  // Mark sold
  const handleMarkSold = (id) => {
    const listing = listings.find((l) => String(l.id) === String(id));
    if (!listing) return;
    setConfirmSold(listing);
  };

  const handleConfirmMarkSold = async (listing) => {
    setMarkingSold(true);
    try {
      const res = onMarkSold
        ? await onMarkSold(listing.id)
        : await markSoldAsync(listing.id);
      if (!res?.ok) {
        toast.error(
          res?.error?.message ||
            t("Imeshindwa kumark kama imeuzwa.", "Failed to mark as sold.")
        );
      } else {
        toast.success(
          t("Tangazo limewekwa kama imeuzwa.", "Listing marked as sold.")
        );
      }
    } catch (err) {
      toast.error(
        err?.message || t("Imeshindwa kumark kama imeuzwa.", "Failed to mark as sold.")
      );
    } finally {
      setMarkingSold(false);
      setConfirmSold(null);
    }
  };

  // Remove (single)
  const handleRemove = async (id) => {
    if (busy[id]) return;
    const listing = listings.find((l) => String(l.id) === String(id));
    if (!listing) return;

    const ok = await confirm({
      title: t("Futa tangazo?", "Delete listing?"),
      description: t(
        `"${listing.title}" itaingizwa kwenye Recycle Bin. Unaweza kuirejesha kwa dakika 5.`,
        `"${listing.title}" will be moved to the Recycle Bin. You can restore within 5 minutes.`
      ),
      confirmLabel: t("Futa", "Delete"),
      cancelLabel: t("Ghairi", "Cancel"),
      danger: true,
    });
    if (!ok) return;

    setBusy((b) => ({ ...b, [id]: "delete" }));

    let res;
    try {
      res = await onRemove(id);
    } catch (err) {
      res = { ok: false, error: err };
    }
    setBusy((b) => {
      const n = { ...b };
      delete n[id];
      return n;
    });

    if (!res?.ok) {
      toast.error(
        res?.error?.message || t("Imeshindikana kufuta", "Failed to delete")
      );
      return;
    }

    // FIX: Single delete undo — thibitisha { ok } ili tusiseme "success" ikiwa imeshindwa
    startUndo({
      type: "listing",
      id,
      title: listing.title,
      message: t(
        `"${listing.title}" imefutwa. Unaweza kuirejesha.`,
        `"${listing.title}" deleted. You can undo.`
      ),
      onRestore: async () => {
        const r = await restoreListingAsync(id);
        if (r && r.ok === false) {
          throw r.error || new Error("Restore failed");
        }
        return { ok: true };
      },
    });

    toast.success(t("Tangazo limefutwa", "Listing deleted"), { duration: 2000 });
  };

  // Submit review
  const handleSubmitReview = async (id) => {
    if (busy[id]) return;
    setBusy((b) => ({ ...b, [id]: "submit" }));
    const res = await publishListingAsync(id);
    setBusy((b) => {
      const n = { ...b };
      delete n[id];
      return n;
    });
    if (res.ok) {
      toast.success(
        res.alreadySubmitted
          ? t("Tangazo tayari liko kwa admin.", "This listing is already with admin.")
          : t("Tangazo limewasilishwa kwa admin.", "Submitted for admin review.")
      );
    } else {
      toast.error(t("Imeshindwa kuwasilisha.", "Failed to submit."));
    }
  };

  const handleEdit = (id) => {
    if (onEdit) {
      onEdit(id);
    } else {
      navigate(`/dashboard/listings/edit/${id}`);
    }
  };

  return (
    <div className="w-full max-w-7xl mx-auto min-w-0 overflow-hidden">
      {/* Header */}
      <div className="flex items-start justify-between gap-3 flex-wrap mb-4">
        <div className="min-w-0 flex-1">
          <h1 className="text-lg sm:text-xl font-bold text-primary">
            {t("Mali Zangu", "My Listings")}
          </h1>
          <p className="text-xs sm:text-sm text-secondary mt-0.5">
            {t(`${listings.length} matangazo`, `${listings.length} listings`)}
          </p>
          {/* Refresh strip */}
          <div className="mt-1 flex items-center gap-2">
            <span className="text-xs text-muted">
              {t("Imesasishwa", "Updated")} {timeAgoShort(lastRefreshedAt, lang)}
            </span>
            <button
              onClick={refresh}
              disabled={isRefreshing}
              aria-label={t("Sasisha", "Refresh")}
              className="flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-md border disabled:opacity-50"
              style={{ borderColor: COLORS.sandLine, color: COLORS.night, background: "rgb(var(--c-card))" }}
            >
              <RefreshCw size={10} className={isRefreshing ? "animate-spin" : ""} />
              {isRefreshing ? t("Inasasisha...", "Refreshing...") : t("Sasisha", "Refresh")}
            </button>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {listings.length > 0 && (
            <button
              type="button"
              onClick={() => (selectMode ? exitSelectMode() : setSelectMode(true))}
              style={{
                borderColor: COLORS.sandLine,
                color: COLORS.night,
                background: selectMode ? COLORS.sand : "rgb(var(--c-card))",
              }}
              className="flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold"
            >
              {selectMode ? <X size={14} /> : <CheckSquare size={14} />}
              {selectMode ? t("Maliza", "Done") : t("Chagua", "Select")}
            </button>
          )}
          <button
            onClick={onPostNew}
            className="cta-gradient flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg shrink-0"
          >
            <PlusCircle size={14} />
            {t("Weka Mpya", "Post New")}
          </button>
        </div>
      </div>

      {/* Search + Filters */}
      {listings.length > 0 && (
        <>
          <div
            className="flex items-center gap-2 bg-card border rounded-lg px-3 py-2 mb-3 w-full"
            style={{ borderColor: COLORS.sandLine }}
          >
            <Search size={14} className="text-muted shrink-0" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t(
                "Tafuta kwa jina, mahali, au category...",
                "Search by title, location, or category..."
              )}
              className="outline-none text-xs flex-1 min-w-0"
            />
          </div>

          <div className="flex gap-2 mb-4 overflow-x-auto pb-2">
            {filters.map((f) => {
              const count = listings.filter((l) => {
                if (f.key === "all") return true;
                if (f.key === "unpaid") return isUnpaid(l);
                return normalizeStatus(l.status) === f.key;
              }).length;
              return (
                <button
                  key={f.key}
                  onClick={() => setFilter(f.key)}
                  style={{
                    background: filter === f.key ? COLORS.night : "rgb(var(--c-card))",
                    color: filter === f.key ? COLORS.sand : "var(--text-primary)",
                    borderColor: COLORS.sandLine,
                  }}
                  className="text-xs font-semibold px-3 py-1.5 rounded-full border whitespace-nowrap shrink-0"
                >
                  {f.label[lang]} ({count})
                </button>
              );
            })}
          </div>

          {/* Bulk selection bar */}
          {selectMode && (
            <div
              className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border bg-card px-3 py-2"
              style={{ borderColor: COLORS.sandLine }}
            >
              <span className="text-xs font-semibold text-primary">
                {t(`${selected.size} zimechaguliwa`, `${selected.size} selected`)}
              </span>
              <button
                type="button"
                onClick={toggleSelectAll}
                disabled={filtered.length === 0 || !!bulkBusy}
                className="text-xs font-semibold underline underline-offset-2 text-primary disabled:opacity-50"
              >
                {allFilteredSelected
                  ? t("Ondoa zote", "Clear all")
                  : t(`Chagua zote (${filtered.length})`, `Select all (${filtered.length})`)}
              </button>
              <div className="ml-auto flex flex-wrap gap-1.5">
                <ActionBtn
                  icon={bulkBusy === "pause" ? Loader2 : Pause}
                  spin={bulkBusy === "pause"}
                  label={`${t("Simamisha", "Pause")} (${bulkCounts.pause})`}
                  color={COLORS.night}
                  onClick={() => runBulk("pause")}
                  disabled={!bulkCounts.pause || !!bulkBusy}
                />
                <ActionBtn
                  icon={bulkBusy === "resume" ? Loader2 : Play}
                  spin={bulkBusy === "resume"}
                  label={`${t("Endelea", "Resume")} (${bulkCounts.resume})`}
                  color={COLORS.green}
                  onClick={() => runBulk("resume")}
                  disabled={!bulkCounts.resume || !!bulkBusy}
                />
                <ActionBtn
                  icon={bulkBusy === "submit" ? Loader2 : Send}
                  spin={bulkBusy === "submit"}
                  label={`${t("Wasilisha", "Submit")} (${bulkCounts.submit})`}
                  color={COLORS.rust}
                  onClick={() => runBulk("submit")}
                  disabled={!bulkCounts.submit || !!bulkBusy}
                />
                <ActionBtn
                  icon={bulkBusy === "delete" ? Loader2 : Trash2}
                  spin={bulkBusy === "delete"}
                  label={`${t("Futa", "Delete")} (${bulkCounts.delete})`}
                  color={COLORS.rust}
                  onClick={() => runBulk("delete")}
                  disabled={!bulkCounts.delete || !!bulkBusy}
                  danger
                />
              </div>
            </div>
          )}
        </>
      )}

      {/* Listings grid */}
      {filtered.length === 0 ? (
        <div
          style={{ borderColor: COLORS.sandLine, background: "rgb(var(--c-card))" }}
          className="rounded-2xl border-2 border-dashed p-8 sm:p-10 text-center"
        >
          <Tag size={40} className="mx-auto text-muted mb-3" />
          <h3 className="font-semibold text-primary mb-1">
            {searchQuery || filter !== "all"
              ? t("Hakuna matokeo", "No results")
              : t("Hakuna mali bado", "No listings yet")}
          </h3>
          <p className="text-sm text-secondary mb-4">
            {searchQuery || filter !== "all"
              ? t("Jaribu kubadilisha vichujio au utafutaji.", "Try changing filters or search.")
              : t("Weka tangazo lako la kwanza ili wanunuzi wakuone.", "Post your first listing so buyers can find you.")}
          </p>
          {!searchQuery && filter === "all" && (
            <button
              onClick={onPostNew}
              style={{ background: COLORS.gold, color: COLORS.night }}
              className="inline-flex items-center gap-1.5 text-xs font-semibold px-4 py-2 rounded-lg hover:opacity-90 transition-opacity"
            >
              <PlusCircle size={14} />
              {t("Weka Mali Yako", "Post Property")}
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
          {filtered.map((l) => (
            <ListingCard
              key={l.id}
              listing={l}
              lang={lang}
              onRemove={handleRemove}
              onBoost={onBoost}
              onLeading={onLeading}
              onAdvertise={onAdvertise}
              onPause={onPause ?? pauseListingAsync}
              onResume={onResume ?? unpauseListingAsync}
              onMarkSold={handleMarkSold}
              onPay={goToPayment}
              onSubmitReview={handleSubmitReview}
              onEdit={handleEdit}
              onDuplicate={handleDuplicate}
              onAnalytics={(id) => setAnalyticsListingId(id)}
              selectMode={selectMode}
              selected={selected.has(String(l.id))}
              onToggleSelect={toggleSelect}
              busy={busy[l.id]}
            />
          ))}
        </div>
      )}

      {/* Mark sold modal */}
      <MarkSoldConfirmModal
        listing={confirmSold}
        lang={lang}
        busy={markingSold}
        onConfirm={handleConfirmMarkSold}
        onClose={() => !markingSold && setConfirmSold(null)}
      />

      {/* Analytics modal */}
      <ListingAnalyticsModal
        listingId={analyticsListingId}
        listing={
          analyticsListingId
            ? listings.find((l) => String(l.id) === String(analyticsListingId))
            : null
        }
        lang={lang}
        onClose={() => setAnalyticsListingId(null)}
      />
    </div>
  );
}