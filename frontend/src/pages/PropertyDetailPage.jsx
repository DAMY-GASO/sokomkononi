import React, { useState, useMemo, useEffect } from "react";
import { Link, useParams, useNavigate, useLocation } from "react-router-dom";
import { useLanguage } from "../context/LanguageContext.jsx";
import { useAuth } from "../config/authStore.js";
import { useToast } from "../components/Toast.jsx";
import { useConfirm } from "../components/ConfirmDialog.jsx";
import { api } from "../api/client.js";
import Navbar from "../components/Navbar.jsx";
import Footer from "../components/Footer.jsx";
import BottomNav from "../components/BottomNav.jsx";
import ListingImage from "../components/ListingImage.jsx";
import ListingMap from "../components/ListingMap.jsx";
import BenefitTiles from "../components/shop/BenefitTiles.jsx";
import SimilarListings from "../components/shop/SimilarListings.jsx";
import {
  MapPin, Bed, Bath, Maximize, Calendar, Heart, Share2, Phone,
  MessageSquare, ChevronLeft, ChevronRight, CheckCircle, Shield,
  Eye, Flag, Star, Camera, Car, Settings, Trees, Home as HomeIcon,
  Briefcase, Wrench, Clock3, BellRing, Ban, Pencil, Loader2,
} from "lucide-react";
import {
  useListings,
  fetchListingImagesAsync,
  fetchListingDetailAsync,
} from "../config/listingsStore.js";
import { useSavedIds, toggleSaved } from "../config/savedStore.js";
import { useWaitingList, joinWaitingListAsync } from "../config/waitingListStore.js";
import { getOrCreateDealAsync } from "../config/dealsStore.js";
import { reopenDealRoom } from "../api/dealReopen.js";
import { explainApiError } from "../api/apiErrors.js";
import { trackViewed } from "../config/recentlyViewedStore.js";
import { pickVariantUrl } from "../utils/imageVariants.js";
import {
  CATEGORY_EXTRA,
  getPostingConfig,
} from "../config/categorySchemas.js";
import {
  COLORS,
  isBoostActive,
  isLeadingActive,
} from "./dashboard/components/shared";

// Mmiliki wa tangazo anapelekwa hapa kuhariri.
const ownerEditPath = (id) => `/dashboard/listings/edit/${id}`;

const CATEGORY_ICONS = {
  nyumba: HomeIcon,
  viwanja: Trees,
  magari: Car,
  biashara: Briefcase,
  mashine: Wrench,
};

const CATEGORY_LABELS = {
  nyumba: { sw: "Nyumba & Majengo", en: "Houses & Buildings" },
  viwanja: { sw: "Viwanja & Mashamba", en: "Plots & Land" },
  magari: { sw: "Magari", en: "Cars" },
  biashara: { sw: "Biashara Zinazouzwa", en: "Businesses for Sale" },
  mashine: { sw: "Mashine / Heavy Equipment", en: "Machinery / Heavy Equipment" },
};

function t(lang, sw, en) { return lang === "sw" ? sw : en; }
function formatTZS(amount) {
  return "TZS " + Math.round(amount || 0).toLocaleString("en-US");
}
function timeAgo(dateStr, lang) {
  if (!dateStr) return "";
  const days = Math.floor((Date.now() - new Date(dateStr).getTime()) / 86400000);
  if (days <= 0) return t(lang, "Leo", "Today");
  if (days === 1) return t(lang, "Jana", "Yesterday");
  if (days < 30) return t(lang, `Siku ${days} zilizopita`, `${days} days ago`);
  const months = Math.floor(days / 30);
  return months === 1
    ? t(lang, "Mwezi 1 uliopita", "1 month ago")
    : t(lang, `Miezi ${months} iliyopita`, `${months} months ago`);
}
function reservedTimes(count, lang) {
  const n = Number(count) || 0;
  if (n < 1) return "";
  return lang === "sw" ? `mara ${n}` : `${n} ${n === 1 ? "time" : "times"}`;
}

// ============================================================
// FIX: stripSummary — ondoa buildSummary() kutoka description
//
// PostPropertyForm inaunganisha `base.description` na `buildSummary()`
// (fields za kategoria) kwenye `description`. PropertyDetailPage
// inaonyesha `description` KAMILI, kisha AttributesTable inaonyesha
// fields zilezile -> duplicate.
//
// stripSummary inatambua sehemu ya mwisho ya buildSummary (inaisha na
// `Eneo: ` au `Location: `) na kuiondoa.
// ============================================================
function stripSummary(d = "") {
  const parts = String(d || "").split("\n\n");
  if (parts.length && /(^|\n)(Eneo|Location): /.test(parts[parts.length - 1])) {
    parts.pop();
  }
  return parts.join("\n\n").trim();
}

// Countdown component kwa ajili ya reservation
function ReservationCountdown({ expiresInSeconds, lang }) {
  const [timeLeft, setTimeLeft] = useState(expiresInSeconds);

  useEffect(() => {
    setTimeLeft(expiresInSeconds);
  }, [expiresInSeconds]);

  useEffect(() => {
    if (timeLeft <= 0) return;
    const timer = setInterval(() => {
      setTimeLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [timeLeft]);

  if (timeLeft <= 0) {
    return (
      <span className="text-body-sm font-bold text-rust bg-rust/10 px-2.5 py-1 rounded-full flex items-center gap-1">
        <Clock3 size={12} />
        {t(lang, "Reservation Imeisha", "Reservation Expired")}
      </span>
    );
  }

  const hours = Math.floor(timeLeft / 3600);
  const minutes = Math.floor((timeLeft % 3600) / 60);
  const seconds = timeLeft % 60;

  return (
    <span className="text-body-sm font-bold text-gold-ink bg-gold/20 px-2.5 py-1 rounded-full flex items-center gap-1">
      <Clock3 size={12} />
      {hours}h {String(minutes).padStart(2, "0")}m {String(seconds).padStart(2, "0")}s {t(lang, "imebaki", "left")}
    </span>
  );
}

function ImageGallery({ property, lang }) {
  const [currentIndex, setCurrentIndex] = useState(0);

  const rawList = [
    ...(Array.isArray(property.images) ? property.images : []),
    ...(Array.isArray(property.photos) ? property.photos : []),
    ...(property.imageUrl ? [property.imageUrl] : []),
    ...(property.image_url ? [property.image_url] : []),
    ...(property.primary_image ? [property.primary_image] : []),
  ];
  const images = rawList
    .map((img) => pickVariantUrl(img, "detail") || (typeof img === "string" ? img : null))
    .filter(Boolean)
    .filter((v, i, arr) => arr.indexOf(v) === i);
  const Icon = CATEGORY_ICONS[property.category] || HomeIcon;
  const isReserved = property.status === "reserved";
  const isSold = property.status === "sold";
  const isFeatured = isBoostActive(property);
  const isVerified = Boolean(property.verified);

  if (images.length === 0) {
    return (
      <div className="relative w-full aspect-square max-w-[640px] mx-auto rounded-2xl overflow-hidden bg-page flex items-center justify-center">
        <Icon size={64} className="text-muted" />
        {(isReserved || isSold) && (
          <div className="absolute inset-0 bg-black/40 flex items-center justify-center">
            <span className="bg-night text-white text-sm font-bold px-4 py-2 rounded-full flex items-center gap-2">
              {isSold ? <Ban size={16} /> : <Clock3 size={16} />}
              {isSold
                ? t(lang, "Imeuzwa", "Sold")
                : `${t(lang, "Ina Reservation", "Reserved")}${
                    reservedTimes(property.reservationCount, lang)
                      ? ` (${reservedTimes(property.reservationCount, lang)})`
                      : ""
                  }`}
            </span>
          </div>
        )}
      </div>
    );
  }

  const nextImage = () => setCurrentIndex((prev) => (prev + 1) % images.length);
  const prevImage = () => setCurrentIndex((prev) => (prev - 1 + images.length) % images.length);

  return (
    <>
      <div className="relative w-full aspect-square max-w-[640px] mx-auto rounded-2xl overflow-hidden bg-sand">
        <div className="absolute inset-0">
          <ListingImage
            key={typeof images[currentIndex] === "string" ? images[currentIndex] : images[currentIndex]?.image_url}
            src={images[currentIndex]}
            variant="detail"
            alt={property.title}
            ratio="h-full w-full"
            eager
          />
        </div>
        {images.length > 1 && (
          <>
            <button
              onClick={prevImage}
              className="absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/50 hover:bg-black/70 text-white flex items-center justify-center transition-colors z-10"
              aria-label={t(lang, "Picha iliyotangulia", "Previous image")}
            >
              <ChevronLeft size={20} />
            </button>
            <button
              onClick={nextImage}
              className="absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/50 hover:bg-black/70 text-white flex items-center justify-center transition-colors z-10"
              aria-label={t(lang, "Picha inayofuata", "Next image")}
            >
              <ChevronRight size={20} />
            </button>
          </>
        )}

        <div className="absolute top-3 right-3 bg-black/60 text-white text-body-sm px-3 py-1.5 rounded-full flex items-center gap-1.5 z-10">
          <Camera size={14} />
          {currentIndex + 1} / {images.length}
        </div>

        {isFeatured && (
          <div className="absolute top-3 left-3 bg-gold text-night text-body-sm font-bold px-3 py-1.5 rounded-full flex items-center gap-1 z-10">
            <Star size={12} fill="#011957" />
            {t(lang, "Imeangaziwa", "Featured")}
          </div>
        )}

        {isVerified && (
          <div className="absolute bottom-3 right-3 bg-green text-white text-body-sm font-bold px-3 py-1.5 rounded-full flex items-center gap-1 z-10">
            <Shield size={12} />
            {t(lang, "Imethibitishwa", "Verified")}
          </div>
        )}
      </div>

      {images.length > 1 && (
        <div className="flex gap-2 mt-3 overflow-x-auto pb-2 max-w-[640px] mx-auto">
          {images.map((img, idx) => {
            const thumbUrl =
              typeof img === "string" ? img : img?.thumb || img?.card || img?.image_url;
            const key = typeof img === "string" ? img : img?.image_url || idx;
            return (
              <button
                key={key}
                onClick={() => setCurrentIndex(idx)}
                className={`w-20 h-20 rounded-lg overflow-hidden flex-shrink-0 border-2 transition-all ${
                  idx === currentIndex ? "border-gold opacity-100" : "border-transparent opacity-60 hover:opacity-100"
                }`}
              >
                <img
                  src={thumbUrl}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  className="w-full h-full object-cover object-center block"
                />
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}

function FeatureItem({ icon: Icon, label, value }) {
  return (
    <div className="flex items-center gap-3 p-3 bg-card rounded-xl border border-hairline">
      <div className="w-10 h-10 rounded-lg bg-gold/10 flex items-center justify-center flex-shrink-0">
        <Icon size={18} color={COLORS.gold} />
      </div>
      <div>
        <p className="text-body-sm text-secondary">{label}</p>
        <p className="text-sm font-semibold text-primary">{value}</p>
      </div>
    </div>
  );
}

function FeaturesSection({ property, lang }) {
  const items = [];

  // FIX: FeaturesSection inaonyesha fields hizi PEKEE.
  // AttributesTable inaruka keys hizi (FEATURE_EXTRA_KEYS) ili
  // zisiwarudie.
  if (property.bedrooms) items.push({ icon: Bed, label: t(lang, "Vyumba vya Kulala", "Bedrooms"), value: property.bedrooms });
  if (property.bathrooms) items.push({ icon: Bath, label: t(lang, "Bafu", "Bathrooms"), value: property.bathrooms });
  if (property.area) items.push({ icon: Maximize, label: t(lang, "Ukubwa", "Size"), value: property.area });
  if (property.year) items.push({ icon: Calendar, label: t(lang, "Mwaka", "Year"), value: property.year });
  if (property.titleStatus) items.push({ icon: CheckCircle, label: t(lang, "Hati", "Title"), value: property.titleStatus });
  if (property.make) items.push({ icon: Car, label: t(lang, "Gari", "Car"), value: `${property.make} ${property.model || ""}`.trim() });
  if (property.mileage) items.push({ icon: Settings, label: t(lang, "Mileage", "Mileage"), value: property.mileage });
  if (property.type) items.push({ icon: Settings, label: t(lang, "Aina", "Type"), value: property.type });
  if (property.hours) items.push({ icon: Settings, label: t(lang, "Saa za Matumizi", "Usage Hours"), value: property.hours });

  if (items.length === 0) {
    return <p className="text-sm text-secondary text-center py-4">{t(lang, "Hakuna sifa za ziada zilizoainishwa", "No additional features specified")}</p>;
  }
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
      {items.map((item, idx) => <FeatureItem key={idx} {...item} />)}
    </div>
  );
}

// ============================================================
// FIX: AttributesTable — ondoa duplicate
//
// Kuna vyanzo viwili vinavyoweza kuonyesha fields zilezile:
//   1. FeaturesSection (property.bedrooms, property.bathrooms, n.k.)
//   2. AttributesTable (attrs.vyumba, attrs.bafu, n.k.)
//
// FeaturesSection haitumiki kwenye ukurasa huu kwa sasa, lakini
// tunaiweka tayari kwa siku zijazo. Kwa sasa, duplicate kubwa ni
// kati ya `description` (ina buildSummary()) na `AttributesTable`.
// stripSummary() inaondoa buildSummary() kutoka `description`,
// kwa hiyo AttributesTable inabaki chanzo kimoja cha fields.
//
// FEATURE_EXTRA_KEYS inaruka keys za extra zinazohusiana na
// FeaturesSection (kama itatumika baadaye).
// ============================================================
const FEATURE_EXTRA_KEYS = new Set([
  "vyumba",         // -> bedrooms
  "bafu",           // -> bathrooms
  "ukubwa",         // -> area (ukubwa wa kiwanja/nyumba)
  "ukubwa_nyumba",  // -> area_sqm
  "year",           // -> year
  "title",          // -> titleStatus
  "brand",          // -> make
  "mileage",        // -> mileage
  "aina",           // -> type (kwa mashine, biashara)
  "hours",          // -> hours
]);

function AttributesTable({ property, lang }) {
  const rows = useMemo(() => {
    const out = [];
    const categoryKey = property.category;
    const baseFields = CATEGORY_EXTRA?.[categoryKey] || [];
    const cfg = getPostingConfig(categoryKey) || {};
    const attrs = property.attributes && typeof property.attributes === "object" ? property.attributes : {};

    const resolveValue = (f, raw) => {
      if (raw === undefined || raw === null) return null;
      const str = String(raw).trim();
      if (str === "") return null;
      const opt = Array.isArray(f.options) ? f.options.find((op) => String(op.value) === str) : null;
      return opt ? (opt.label?.[lang] || opt.label?.sw || str) : str;
    };

    if (cfg.modes && attrs.mode) {
      const mode = cfg.modes.find((m) => m.key === attrs.mode);
      if (mode) {
        out.push({
          label: t(lang, "Aina", "Type"),
          value: mode.label?.[lang] || mode.label?.sw || attrs.mode,
        });
        (mode.extra || []).forEach((f) => {
          if (FEATURE_EXTRA_KEYS.has(f.key)) return;
          const v = resolveValue(f, attrs[f.key]);
          if (v !== null) {
            out.push({
              label: f.label?.[lang] || f.label?.sw || f.key,
              value: v,
            });
          }
        });
      }
    }

    baseFields.forEach((f) => {
      if (FEATURE_EXTRA_KEYS.has(f.key)) return;
      if (cfg.modes && cfg.modes.some((m) => (m.extra || []).some((mf) => mf.key === f.key))) {
        return;
      }
      const v = resolveValue(f, attrs[f.key]);
      if (v !== null) {
        out.push({
          label: f.label?.[lang] || f.label?.sw || f.key,
          value: v,
        });
      }
    });

    if (attrs.region) {
      out.push({ label: t(lang, "Mkoa", "Region"), value: attrs.region });
    }
    if (attrs.district) {
      out.push({ label: t(lang, "Wilaya", "District"), value: attrs.district });
    }
    if (attrs.area) {
      // `attrs.area` ni eneo (Mbezi), si ukubwa. FeaturesSection
      // inaonyesha `property.area` (ukubwa). Hizi ni tofauti.
      out.push({ label: t(lang, "Eneo", "Area"), value: attrs.area });
    }

    return out;
  }, [property, lang]);

  if (rows.length === 0) {
    return (
      <p className="text-sm text-secondary text-center py-4">
        {t(lang, "Hakuna taarifa za ziada zilizoainishwa", "No additional details specified")}
      </p>
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border border-hairline">
      <table className="w-full text-sm">
        <tbody>
          {rows.map((row, idx) => (
            <tr
              key={idx}
              className={idx % 2 === 0 ? "bg-card" : "bg-page"}
            >
              <td className="px-4 py-2.5 font-medium text-secondary w-1/2 align-top">
                {row.label}
              </td>
              <td className="px-4 py-2.5 text-primary font-semibold align-top">
                {row.value}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SellerCard({
  property,
  status,
  alreadyOnWaitlist,
  onJoinWaitlist,
  onContact,
  onReportSeller,
  lang,
  isOwner = false,
  editTo,
  contactLoading = null,
}) {
  const isReserved = status === "reserved";
  const isSold = status === "sold";
  const isUnavailable = isReserved || isSold;
  const sellerName = property.seller_name || t(lang, "Muuzaji", "Seller");
  const sellerInitial = sellerName.charAt(0).toUpperCase();
  const sellerAvatar =
    property.seller_avatar ||
    property.sellerAvatar ||
    property.seller?.avatar ||
    null;

  return (
    <div className="bg-card rounded-2xl border border-hairline p-5">
      <div className="flex items-center gap-4 mb-4">
        {sellerAvatar ? (
          <img
            src={sellerAvatar}
            alt={sellerName}
            className="w-14 h-14 rounded-full object-cover flex-shrink-0"
          />
        ) : (
          <div className="w-14 h-14 rounded-full bg-gold/10 flex items-center justify-center text-gold-ink font-bold text-xl flex-shrink-0">
            {sellerInitial}
          </div>
        )}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="font-semibold text-primary truncate">{sellerName}</h3>
            {property.verified && <CheckCircle size={16} className="text-green flex-shrink-0" />}
          </div>
          <p className="text-body-sm text-muted mt-0.5">
            {t(lang, "Muuzaji kwenye SokoMkononi", "Seller on SokoMkononi")}
          </p>
        </div>
      </div>

      {isOwner ? (
        <>
          <div className="mb-3 p-3 rounded-xl bg-sand border border-sandline">
            <p className="text-body-sm text-secondary text-center">
              {t(lang, "Hili ni tangazo lako. Wanunuzi ndio wanaokuwasiliana nawe.", "This is your listing. Buyers will contact you.")}
            </p>
          </div>
          <Link
            to={editTo}
            className="w-full bg-gold hover:bg-flame text-night py-2.5 rounded-xl font-semibold text-sm transition-colors flex items-center justify-center gap-2"
          >
            <Pencil size={16} />
            {t(lang, "Hariri Tangazo", "Edit Listing")}
          </Link>
        </>
      ) : isUnavailable ? (
        <>
          <div className="mb-3 p-3 rounded-xl bg-gold/10 border border-gold/30">
            <p className="text-body-sm font-semibold text-gold-ink flex items-center gap-1.5">
              {isSold ? <Ban size={14} /> : <Clock3 size={14} />}
              {isSold
                ? t(lang, "Mali hii tayari imeuzwa.", "This property has already been sold.")
                : t(lang, "Mali hii tayari ina Reservation.", "This property already has a Reservation.")}
            </p>
            {isReserved && reservedTimes(property.reservationCount, lang) && (
              <p className="text-body-sm text-gold-ink mt-1">
                {t(lang, "Imewekewa Reservation", "Reserved")} {reservedTimes(property.reservationCount, lang)}{t(lang, " hadi sasa.", " so far.")}
              </p>
            )}
            {isReserved && property.time_left_seconds > 0 && (
              <div className="mt-2">
                <ReservationCountdown
                  expiresInSeconds={property.time_left_seconds}
                  lang={lang}
                />
              </div>
            )}
            <p className="text-body-sm text-gold-ink/80 mt-1">
              {t(lang, "Jiunge na Waiting List ili tukutaarifu papo hapo endapo itaachiwa huru.", "Join the Waiting List so we notify you immediately if it becomes available.")}
            </p>
          </div>
          <button
            onClick={onJoinWaitlist}
            disabled={alreadyOnWaitlist || isSold}
            className={`w-full py-2.5 rounded-xl font-semibold text-sm transition-colors flex items-center justify-center gap-2 ${
              alreadyOnWaitlist || isSold ? "bg-page text-muted cursor-not-allowed" : "bg-night hover:bg-night-deep text-white"
            }`}
          >
            <BellRing size={16} />
            {isSold
              ? t(lang, "Imeuzwa Tayari", "Already Sold")
              : alreadyOnWaitlist
                ? t(lang, "Tayari Umejiunga", "Already Joined")
                : t(lang, "Jiunge na Waiting List", "Join Waiting List")}
          </button>
        </>
      ) : (
        <button
          onClick={onContact}
          disabled={!!contactLoading}
          className="w-full bg-gold hover:bg-flame text-night py-2.5 rounded-xl font-semibold text-sm transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
        >
          {contactLoading === "deal" ? <Loader2 size={16} className="animate-spin" /> : <MessageSquare size={16} />}
          {contactLoading === "deal"
            ? t(lang, "Inafungua...", "Opening...")
            : t(lang, "Wasiliana na Muuzaji", "Contact Seller")}
        </button>
      )}

      <div className="mt-4 pt-4 border-t border-hairline flex flex-col gap-2">
        {!isOwner && !isUnavailable && (
          <button
            type="button"
            onClick={onReportSeller}
            className="w-full text-xs font-semibold text-muted hover:text-rust transition-colors py-1"
          >
            {t(lang, "Ripoti Muuzaji Huyu", "Report this Seller")}
          </button>
        )}
        <p className="text-body-sm text-secondary text-center">
          {t(lang, "Muuzaji amethibitishwa na SokoMkononi", "Seller verified by SokoMkononi")}
        </p>
      </div>
    </div>
  );
}

function ListingNotFound({ lang }) {
  return (
    <div className="min-h-screen bg-page">
      <Navbar />
      <div className="max-w-2xl mx-auto px-4 py-20 text-center">
        <HomeIcon size={64} className="mx-auto text-muted mb-4" />
        <h1 className="text-2xl font-bold text-primary mb-2">
          {t(lang, "Mali haipatikani", "Listing not found")}
        </h1>
        <p className="text-secondary text-sm mb-6">
          {t(lang, "Tangazo hili huenda limefutwa au halipo. Tafuta mali nyingine.", "This listing may have been removed or does not exist. Browse other properties.")}
        </p>
        <Link
          to="/dashboard/buyer"
          className="inline-block bg-gold hover:bg-flame text-night px-6 py-2.5 rounded-xl font-semibold text-sm transition-colors"
        >
          {t(lang, "Tafuta Mali Nyingine", "Browse Other Properties")}
        </Link>
      </div>
      <Footer />
      <BottomNav />
    </div>
  );
}

export default function PropertyDetailPage() {
  const toast = useToast();
  const confirm = useConfirm();
  const [reporting, setReporting] = React.useState(false);
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { lang } = useLanguage();
  const { user } = useAuth();

  const allListings = useListings();
  const property = useMemo(
    () => allListings.find((l) => String(l.id) === String(id)),
    [allListings, id]
  );

  const ownerId =
    property?.sellerId ??
    property?.seller_id ??
    property?.seller?.id ??
    (typeof property?.seller === "number" || typeof property?.seller === "string"
      ? property.seller
      : null);
  const isOwner = Boolean(user && ownerId != null && String(ownerId) === String(user.id));

  const savedIds = useSavedIds();
  const isSaved = property ? savedIds.some((savedId) => String(savedId) === String(property.id)) : false;

  const [hydrated, setHydrated] = useState(false);
  const [contactLoading, setContactLoading] = useState(null);
  const [activeTab, setActiveTab] = useState("details");
  const [fetchedImages, setFetchedImages] = useState([]);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;

    const extractUrls = (arr) => {
      if (!Array.isArray(arr)) return [];
      return arr
        .map((img) => {
          if (!img) return null;
          if (typeof img === "string") return img;
          return (
            img.image_url ||
            img.url ||
            img.image ||
            img.src ||
            img.file ||
            null
          );
        })
        .filter(Boolean);
    };

    (async () => {
      try {
        const detailRes = await fetchListingDetailAsync(id);
        if (cancelled) return;

        if (detailRes?.ok && detailRes.listing) {
          const l = detailRes.listing;
          const urls = [
            ...extractUrls(l.photos),
            ...extractUrls(l.images),
            l.imageUrl,
          ].filter(Boolean);
          if (urls.length > 0) {
            setFetchedImages(urls);
          }
        } else {
          try {
            const imagesRes = await fetchListingImagesAsync(id);
            if (!cancelled && imagesRes?.ok) {
              const urls = extractUrls(imagesRes.images);
              if (urls.length > 0) setFetchedImages(urls);
            }
          } catch (err) {
            console.warn("[PropertyDetail] images fetch failed:", err);
          }
        }
      } catch (err) {
        console.warn("[PropertyDetail] detail fetch failed:", err);
      } finally {
        if (!cancelled) setHydrated(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [id]);

  useEffect(() => {
    if (property?.id) trackViewed(property.id);
  }, [property?.id]);

  const waitingListEntries = useWaitingList();
  const alreadyOnWaitlist = useMemo(
    () =>
      property
        ? waitingListEntries.some(
            (e) =>
              e.property === property.title &&
              (e.status === "waiting" || e.status === "notified")
          )
        : false,
    [waitingListEntries, property]
  );

  useEffect(() => {
    if (!user || !property || isOwner || !location.state) return;
    const { openContactModal, autoJoinWaitlist } = location.state;

    if (openContactModal) handleStartDealRoom();
    if (autoJoinWaitlist && !alreadyOnWaitlist) {
      joinWaitingListAsync(property.id).then((res) => {
        if (!res.ok) console.warn("[PropertyDetailPage] auto-join waiting list failed:", res.error);
      });
    }

    if (openContactModal || autoJoinWaitlist) {
      navigate(`${location.pathname}${location.search}`, { replace: true, state: {} });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, property]);

  const [similarIds, setSimilarIds] = useState(null);
  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    setSimilarIds(null);
    (async () => {
      try {
        const res = await api.get(`/listings/${id}/similar/`);
        const data = res?.data ?? res;
        const rows = Array.isArray(data) ? data : data?.results || data?.listings || [];
        const ids = rows
          .map((r) => (r && typeof r === "object" ? r.id : r))
          .filter((v) => v !== null && v !== undefined)
          .map(String);
        if (!cancelled && ids.length > 0) setSimilarIds(ids);
      } catch (err) {
        if (!cancelled) console.debug("[PropertyDetail] similar API unavailable:", err?.status || err?.message);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id]);

  const similarListings = useMemo(() => {
    if (!property) return [];

    if (similarIds && similarIds.length > 0) {
      const byId = new Map(allListings.map((l) => [String(l.id), l]));
      const fromApi = similarIds
        .map((sid) => byId.get(sid))
        .filter(
          (l) =>
            l &&
            String(l.id) !== String(property.id) &&
            (l.status === "live" || l.status === "reserved")
        )
        .slice(0, 12);
      if (fromApi.length > 0) return fromApi;
    }

    const candidates = allListings.filter(
      (l) =>
        String(l.id) !== String(property.id) &&
        l.category === property.category &&
        (l.status === "live" || l.status === "reserved")
    );
    return candidates
      .sort((a, b) => {
        const aLead = isLeadingActive(a) ? 1 : 0;
        const bLead = isLeadingActive(b) ? 1 : 0;
        if (aLead !== bLead) return bLead - aLead;
        const aViews = Number(a.views) || 0;
        const bViews = Number(b.views) || 0;
        if (aViews !== bViews) return bViews - aViews;
        return new Date(b.postedAt || 0) - new Date(a.postedAt || 0);
      })
      .slice(0, 12);
  }, [allListings, property, similarIds]);

  if (!hydrated && !property) {
    return (
      <div className="min-h-screen bg-page">
        <Navbar />
        <div className="max-w-7xl mx-auto px-3 sm:px-4 py-4 sm:py-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-6">
              <div className="aspect-square rounded-2xl skeleton" />
              <div className="bg-card rounded-2xl p-5 space-y-3">
                <div className="h-6 w-3/4 skeleton" />
                <div className="h-4 w-1/2 skeleton" />
                <div className="h-8 w-1/3 skeleton" />
              </div>
            </div>
            <div className="space-y-4">
              <div className="bg-card rounded-2xl p-5 space-y-3">
                <div className="h-14 w-14 rounded-full skeleton" />
                <div className="h-4 w-full skeleton" />
                <div className="h-10 w-full skeleton" />
              </div>
            </div>
          </div>
        </div>
        <Footer />
        <BottomNav />
      </div>
    );
  }
  if (!property) return <ListingNotFound lang={lang} />;

  const handleJoinWaitlist = () => {
    if (isOwner) return;
    if (!user) {
      navigate("/login", {
        state: { from: `${location.pathname}${location.search}`, autoJoinWaitlist: true },
      });
      return;
    }
    joinWaitingListAsync(property.id).then((res) => {
      if (!res.ok) console.warn("[PropertyDetailPage] joinWaitingList failed:", res.error);
    });
  };

  const handleSave = async () => {
    try {
      const res = await toggleSaved(property.id, property);
      if (res?.ok) {
        if (res.saved) toast.success(t(lang, "Imehifadhiwa", "Saved"));
        else toast.success(t(lang, "Imeondolewa", "Removed"));
      }
    } catch (e) {
      toast.error(t(lang, "Imeshindwa kuhifadhi.", "Failed to save."));
    }
  };

  const handleShare = async () => {
    const shareData = {
      title: property.title,
      text: property.description || property.title,
      url: window.location.href,
    };
    try {
      if (navigator.share) {
        await navigator.share(shareData);
      } else if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(window.location.href);
        toast.success(t(lang, "Link imenakiliwa!", "Link copied!"));
      }
    } catch (err) {
      if (!err || err.name !== "AbortError") {
        toast.error(t(lang, "Imeshindwa kushiriki.", "Failed to share."));
      }
    }
  };

  const handleContact = () => {
    handleStartDealRoom();
  };

  const handleStartDealRoom = async () => {
    if (isOwner || contactLoading) return;
    if (!user) {
      navigate("/login", {
        state: { from: `${location.pathname}${location.search}`, openContactModal: true },
      });
      return;
    }
    setContactLoading("deal");
    try {
      const res = await getOrCreateDealAsync({
        listingId: property.id,
        currentUserId: user.id,
        sellerName: property.seller_name || t(lang, "Muuzaji", "Seller"),
        buyerName: user.name || user.fullName || "",
      });
      if (res?.ok && res?.deal?.id) {
        const prevStatus = String(res.deal.status || "").toLowerCase();
        if (prevStatus === "cancelled" || prevStatus === "declined") {
          try {
            await reopenDealRoom(res.deal.dealRoomId || res.deal.id);
          } catch (reopenErr) {
            alert(explainApiError(reopenErr, { lang, action: "reopen_deal" }).message);
          }
        }
        navigate(`/dashboard/buyer/deals?deal=${res.deal.id}`);
      } else {
        console.error("[PropertyDetail] deal create failed:", res?.error);
        alert(
          res?.error?.data?.detail ||
            res?.error?.message ||
            t(lang, "Imeshindwa kuanzisha deal.", "Failed to start deal.")
        );
        navigate("/dashboard/buyer/deals");
      }
    } catch (err) {
      console.error("[PropertyDetail] deal handler threw:", err);
      alert(err?.message || t(lang, "Hitilafu imetokea.", "Something went wrong."));
      navigate("/dashboard/buyer/deals");
    } finally {
      setContactLoading(null);
    }
  };

  const handleReportSeller = async () => {
    if (!user) {
      navigate("/login", {
        state: { from: `${location.pathname}${location.search}` },
      });
      return;
    }
    const ok = await confirm({
      title: t(lang, "Ripoti muuzaji huyu?", "Report this seller?"),
      description: t(
        lang,
        "Tutaipitia taarifa hii na kuchukua hatua ikiwa ni ya udanganyifu.",
        "We will review this report and act if fraudulent."
      ),
      confirmLabel: t(lang, "Ripoti", "Report"),
      danger: true,
    });
    if (!ok) return;

    try {
      const res = await api.post("/tickets/", {
        subject: t(
          lang,
          `Ripoti ya muuzaji: ${property.seller_name || property.seller || "—"}`,
          `Seller report: ${property.seller_name || property.seller || "—"}`
        ),
        description: t(
          lang,
          `Mtumiaji ameripoti muuzaji kwenye tangazo "${property.title}" (ID: ${property.id}).\n` +
            `Mahali: ${property.location || "—"}\n` +
            `Bei: ${property.price || 0}\n` +
            `Muuzaji: ${property.seller_name || "—"} (ID ${property.sellerId || "—"})`,
          `User reported the seller on listing "${property.title}" (ID: ${property.id}).\n` +
            `Location: ${property.location || "—"}\n` +
            `Price: ${property.price || 0}\n` +
            `Seller: ${property.seller_name || "—"} (ID ${property.sellerId || "—"})`
        ),
        category: "DISPUTE",
        priority: "HIGH",
      });

      const ticketId = res?.id ?? res?.ticket_id;
      const ticketCode = res?.code ?? res?.ticket_code;

      toast.success(
        t(
          lang,
          `Ripoti imetumwa${ticketCode ? ` (${ticketCode})` : ""} — utaipata kwenye Usalama & Msaada.`,
          `Report submitted${ticketCode ? ` (${ticketCode})` : ""} — you'll find it in Safety & Support.`
        )
      );

      if (ticketId) {
        setTimeout(() => {
          navigate(`/dashboard/safety?ticket=${ticketId}`);
        }, 900);
      }
    } catch (err) {
      toast.error(
        err?.data?.detail ||
          err?.message ||
          t(lang, "Imeshindwa kutuma ripoti.", "Failed to submit report.")
      );
    }
  };

  const handleReport = async () => {
    if (!user) {
      navigate("/login", {
        state: { from: `${location.pathname}${location.search}` },
      });
      return;
    }
    if (reporting) return;
    const ok = await confirm({
      title: t(lang, "Ripoti tangazo hili?", "Report this listing?"),
      description: t(
        lang,
        "Tutaipitia na kuchukua hatua ikiwa ni ya udanganyifu.",
        "We will review it and take action if fraudulent."
      ),
      confirmLabel: t(lang, "Ripoti", "Report"),
      danger: true,
    });
    if (!ok) return;

    setReporting(true);
    try {
      const res = await api.post("/tickets/", {
        subject: t(
          lang,
          `Ripoti ya tangazo: ${property.title}`,
          `Listing report: ${property.title}`
        ),
        description: t(
          lang,
          `Mtumiaji ameripoti tangazo "${property.title}" (ID: ${property.id}).\n` +
            `Mahali: ${property.location || "—"}\n` +
            `Bei: ${property.price || 0}\n` +
            `Muuzaji: ${property.seller_name || "—"} (ID ${property.sellerId || "—"})\n\n` +
            `Maelezo ya tangazo:\n${property.description || "—"}`,
          `User reported listing "${property.title}" (ID: ${property.id}).\n` +
            `Location: ${property.location || "—"}\n` +
            `Price: ${property.price || 0}\n` +
            `Seller: ${property.seller_name || "—"} (ID ${property.sellerId || "—"})\n\n` +
            `Listing description:\n${property.description || "—"}`
        ),
        category: "LISTING",
        priority: "HIGH",
      });

      const ticketId = res?.id ?? res?.ticket_id;
      const ticketCode = res?.code ?? res?.ticket_code;

      toast.success(
        t(
          lang,
          `Ripoti imetumwa${ticketCode ? ` (${ticketCode})` : ""} — utaipata kwenye Usalama & Msaada.`,
          `Report submitted${ticketCode ? ` (${ticketCode})` : ""} — you'll find it in Safety & Support.`
        )
      );

      if (ticketId) {
        setTimeout(() => {
          navigate(`/dashboard/safety?ticket=${ticketId}`);
        }, 900);
      }
    } catch (err) {
      toast.error(
        err?.data?.detail ||
          err?.message ||
          t(lang, "Imeshindwa kutuma ripoti.", "Failed to submit report.")
      );
    } finally {
      setReporting(false);
    }
  };

  const categoryLabel =
    CATEGORY_LABELS[property.category]?.[lang] ||
    CATEGORY_LABELS[property.category]?.sw ||
    t(lang, "Mali", "Property");

  return (
    <div className="min-h-screen bg-page">
      <Navbar />

      <div className="max-w-7xl mx-auto px-3 sm:px-4 py-4 sm:py-6">
        <nav className="flex items-center gap-2 text-sm text-secondary mb-4 overflow-x-auto">
          <Link to="/" className="hover:text-gold-ink transition-colors whitespace-nowrap">
            {t(lang, "Nyumbani", "Home")}
          </Link>
          <ChevronRight size={14} className="flex-shrink-0" />
          <Link to={`/kategoria/${property.category}`} className="hover:text-gold-ink transition-colors whitespace-nowrap">
            {categoryLabel}
          </Link>
          <ChevronRight size={14} className="flex-shrink-0" />
          <span className="text-primary font-medium truncate">{property.title}</span>
        </nav>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-6">
            <ImageGallery
              property={{
                ...property,
                images: Array.from(
                  new Set(
                    [
                      ...(Array.isArray(property.images) ? property.images : []),
                      ...(Array.isArray(property.photos) ? property.photos : []),
                      ...(property.imageUrl ? [property.imageUrl] : []),
                      ...fetchedImages,
                    ].filter(Boolean)
                  )
                ),
              }}
              lang={lang}
            />

            <div className="bg-card rounded-2xl border border-hairline p-5">
              <div className="flex items-start justify-between gap-4">
                <div className="flex-1 min-w-0">
                  <h1 className="text-xl sm:text-2xl font-bold text-primary">{property.title}</h1>
                  <div className="flex items-center gap-2 mt-2 text-secondary text-sm">
                    <MapPin size={14} className="flex-shrink-0" />
                    <span>{property.location}</span>
                  </div>
                  <div className="flex items-center gap-3 mt-2 text-body-sm text-muted flex-wrap">
                    <span className="flex items-center gap-1">
                      <Eye size={12} /> {property.views || 0} {t(lang, "walioangalia", "views")}
                    </span>
                    <span>•</span>
                    <span>{timeAgo(property.postedAt, lang)}</span>
                  </div>
                </div>
                <div className="flex items-center gap-2 flex-shrink-0">
                  <button
                    onClick={handleSave}
                    className={`w-10 h-10 rounded-full border flex items-center justify-center transition-colors ${
                      isSaved
                        ? "bg-rust border-rust text-white"
                        : "border-hairline text-muted hover:text-rust hover:border-rust"
                    }`}
                    aria-label={t(lang, "Hifadhi", "Save")}
                  >
                    <Heart size={18} fill={isSaved ? "currentColor" : "none"} />
                  </button>
                  <button
                    onClick={handleShare}
                    className="w-10 h-10 rounded-full border border-hairline text-muted hover:text-secondary flex items-center justify-center transition-colors"
                    aria-label={t(lang, "Shiriki", "Share")}
                  >
                    <Share2 size={18} />
                  </button>
                  <button
                    onClick={handleReport}
                    disabled={reporting}
                    className="w-10 h-10 rounded-full border border-hairline text-muted hover:text-rust flex items-center justify-center transition-colors disabled:opacity-50"
                    aria-label={t(lang, "Ripoti", "Report")}
                  >
                    <Flag size={18} />
                  </button>
                </div>
              </div>

              <div className="mt-4 pt-4 border-t border-hairline">
                <div className="flex items-end gap-3 flex-wrap">
                  <p className="text-2xl sm:text-3xl font-bold text-night">
                    {formatTZS(property.price)}
                  </p>
                  {property.status === "live" && (
                    <span className="text-body-sm font-medium text-green bg-green/10 px-2.5 py-1 rounded-full mb-1">
                      {t(lang, "Inapatikana", "Available")}
                    </span>
                  )}
                  {property.status === "reserved" && (
                    <>
                      <span className="text-body-sm font-medium text-gold-ink bg-gold/20 px-2.5 py-1 rounded-full mb-1">
                        {t(lang, "Ina Reservation", "Reserved")}
                        {reservedTimes(property.reservationCount, lang)
                          ? ` · ${reservedTimes(property.reservationCount, lang)}`
                          : ""}
                      </span>
                      {property.time_left_seconds > 0 && (
                        <ReservationCountdown
                          expiresInSeconds={property.time_left_seconds}
                          lang={lang}
                        />
                      )}
                    </>
                  )}
                  {property.status === "sold" && (
                    <span className="text-body-sm font-medium text-white bg-night px-2.5 py-1 rounded-full mb-1">
                      {t(lang, "Imeuzwa", "Sold")}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="bg-card rounded-2xl border border-hairline overflow-hidden">
              <div className="flex border-b border-hairline">
                <button
                  onClick={() => setActiveTab("details")}
                  className={`flex-1 px-4 py-3 text-sm font-medium transition-colors ${
                    activeTab === "details" ? "text-gold-ink border-b-2 border-gold" : "text-secondary hover:text-primary"
                  }`}
                >
                  {t(lang, "Maelezo", "Details")}
                </button>
                <button
                  onClick={() => setActiveTab("location")}
                  className={`flex-1 px-4 py-3 text-sm font-medium transition-colors ${
                    activeTab === "location" ? "text-gold-ink border-b-2 border-gold" : "text-secondary hover:text-primary"
                  }`}
                >
                  {t(lang, "Mahali", "Location")}
                </button>
              </div>

              <div className="p-5">
                {activeTab === "details" && (
                  <div className="space-y-6">
                    <div>
                      <h3 className="font-semibold text-primary mb-3">{t(lang, "Maelezo", "Description")}</h3>
                      {/* FIX: stripSummary() inaondoa buildSummary() (fields)
                          kutoka description, ili AttributesTable isiwarudie. */}
                      <p className="text-secondary text-sm leading-relaxed whitespace-pre-line">
                        {stripSummary(property.description) || t(lang, "Hakuna maelezo yaliyotolewa.", "No description provided.")}
                      </p>
                    </div>

                    <div>
                      <h3 className="font-semibold text-primary mb-3">
                        {t(lang, "Taarifa za Kategoria", "Category Details")}
                      </h3>
                      <AttributesTable property={property} lang={lang} />
                    </div>
                  </div>
                )}
                {activeTab === "location" && (
                  <div>
                    <h3 className="font-semibold text-primary mb-4">{t(lang, "Mahali", "Location")}</h3>
                    <div className="mb-4 flex items-center gap-2 text-sm text-secondary">
                      <MapPin size={14} className="text-gold-ink shrink-0" />
                      <span>{property.location}</span>
                    </div>
                    {property.latitude != null && property.longitude != null ? (
                      <>
                        {property.address_text && (
                          <p className="mb-3 text-xs text-secondary leading-snug">
                            {property.address_text}
                          </p>
                        )}
                        <ListingMap
                          latitude={property.latitude}
                          longitude={property.longitude}
                          title={property.title}
                          location={property.location}
                        />
                        <a
                          href={`https://www.openstreetmap.org/?mlat=${property.latitude}&mlon=${property.longitude}#map=16/${property.latitude}/${property.longitude}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-3 inline-block text-xs font-semibold text-[color:rgb(var(--c-royal))] hover:underline"
                        >
                          {t(lang, "Fungua kwenye ramani →", "Open in map →")}
                        </a>
                      </>
                    ) : (
                      <div className="w-full h-64 rounded-xl border border-dashed border-[color:rgb(var(--c-hairline))] 
                                      bg-[color:rgb(var(--c-page))] flex items-center justify-center">
                        <div className="text-center px-4">
                          <MapPin size={32} className="text-muted mx-auto" />
                          <p className="mt-2 text-sm text-secondary">
                            {t(lang, "Muuzaji hajaweka eneo halisi kwenye ramani.", "Seller hasn't pinned an exact location.")}
                          </p>
                          <p className="mt-1 text-xs text-muted">
                            {property.location}
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            <BenefitTiles />
          </div>

          <div className="lg:col-span-1 space-y-4">
            <SellerCard
              property={property}
              status={property.status}
              alreadyOnWaitlist={alreadyOnWaitlist}
              onJoinWaitlist={handleJoinWaitlist}
              onContact={handleContact}
              onReportSeller={() => handleReportSeller()}
              lang={lang}
              isOwner={isOwner}
              editTo={ownerEditPath(property.id)}
              contactLoading={contactLoading}
            />

            <div className="bg-card rounded-2xl border border-hairline p-5">
              <h3 className="font-semibold text-primary mb-3 flex items-center gap-2">
                <Shield size={16} className="text-gold-ink" />
                {t(lang, "Vidokezo vya Usalama", "Safety Tips")}
              </h3>
              <ul className="space-y-2.5">
                {[
                  t(lang, "Kutana na muuzaji sehemu za wazi", "Meet the seller in open places"),
                  t(lang, "Angalia mali kabla ya kulipa", "Inspect the property before paying"),
                  t(lang, "Thibitisha hati za mali", "Verify property documents"),
                  t(lang, "Tumia Deal Room yetu kwa mazungumzo", "Use our Deal Room for conversations"),
                ].map((tip, idx) => (
                  <li key={idx} className="flex items-start gap-2 text-body-sm text-secondary">
                    <CheckCircle size={14} className="text-green mt-0.5 flex-shrink-0" />
                    {tip}
                  </li>
                ))}
              </ul>
            </div>

            <div className="bg-card rounded-2xl border border-hairline p-5">
              <h3 className="font-semibold text-primary mb-3">{t(lang, "Takwimu", "Statistics")}</h3>
              <div className="grid grid-cols-2 gap-3 text-center">
                <div>
                  <p className="text-lg font-bold text-primary">{property.views || 0}</p>
                  <p className="text-body-sm text-secondary">{t(lang, "Walioangalia", "Views")}</p>
                </div>
                <div>
                  <p className="text-lg font-bold text-primary">{property.inquiries || 0}</p>
                  <p className="text-body-sm text-secondary">{t(lang, "Maswali", "Inquiries")}</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {similarListings.length > 0 && (
        <SimilarListings listings={similarListings} lang={lang} />
      )}

      <Footer />
      <BottomNav />
    </div>
  );
}