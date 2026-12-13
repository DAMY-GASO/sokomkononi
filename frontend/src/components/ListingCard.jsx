import React, { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { Heart, MapPin, Camera, Clock } from "lucide-react";
import ListingImage from "./ListingImage.jsx";
import { isBoostActive } from "../utils/listings.js";
import { Badge, cx } from "./ui";

// SAFE: hakikisha ni string kila mara
function safeStr(v) {
  if (v == null) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return "";
  if (typeof v === "object") {
    if (typeof v.sw === "string") return v.sw;
    if (typeof v.en === "string") return v.en;
    if (typeof v.name === "string") return v.name;
    if (typeof v.label === "string") return v.label;
    if (typeof v.slug === "string") return v.slug;
    if (typeof v.key === "string") return v.key;
  }
  return "";
}

export function formatTZS(amount) {
  return "TZS " + Math.round(amount || 0).toLocaleString("en-US");
}

// ✅ PERFORMANCE: kwa picha ambazo ni object, tunarudisha object NZIMA
// (si URL tu) ili ListingImage/pickVariant ichague variant ndogo + srcset.
function pickFirst(first) {
  if (!first) return null;
  if (typeof first === "string") return first;
  if (typeof first === "object") {
    const hasUrl = first.card || first.thumb || first.image_url || first.url;
    return hasUrl ? first : null;
  }
  return null;
}

// Helper: Pata picha ya tangazo (inashughulikia formats zote)
function getListingPhoto(l) {
  if (!l) return null;

  // 1. `photos` (array ya strings au objects)
  if (Array.isArray(l.photos) && l.photos.length > 0) {
    const p = pickFirst(l.photos[0]);
    if (p) return p;
  }

  // 2. `images` (array ya objects)
  if (Array.isArray(l.images) && l.images.length > 0) {
    const p = pickFirst(l.images[0]);
    if (p) return p;
  }

  // 3. `cover_image` / `imageUrl` / `image`
  return l.cover_image || l.imageUrl || l.image_url || l.image || null;
}

const STATUS = {
  reserved: { sw: "Imehifadhiwa", en: "Reserved", variant: "gold" },
  pending_payment: { sw: "Haijalipwa", en: "Unpaid", variant: "night" },
  sold: { sw: "Imeuzwa", en: "Sold", variant: "night" },
};

// MPYA: Reservation Countdown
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
      <span className="text-xs font-bold text-red-700 bg-red-100 px-2 py-0.5 rounded-full flex items-center gap-1 shadow-sm">
        <Clock size={10} />
        {lang === "sw" ? "Imeisha" : "Expired"}
      </span>
    );
  }

  const hours = Math.floor(timeLeft / 3600);
  const minutes = Math.floor((timeLeft % 3600) / 60);
  const seconds = timeLeft % 60;

  return (
    <span className="text-xs font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full flex items-center gap-1 shadow-sm">
      <Clock size={10} />
      {hours}h {String(minutes).padStart(2, "0")}m {String(seconds).padStart(2, "0")}s
    </span>
  );
}

export default function ListingCard({
  listing,
  category: rawCategory,
  Icon,
  lang = "sw",
  to,
  viewMode = "grid",
  isSaved = false,
  onToggleSave,
}) {
  const categoryImageUrl = (() => {
    if (!rawCategory) return null;
    if (typeof rawCategory === "string") return null;
    if (typeof rawCategory === "object") {
      const url = rawCategory.imageUrl || rawCategory.image_url;
      return typeof url === "string" ? url : null;
    }
    return null;
  })();

  // Tumia helper ya picha
  const photo = getListingPhoto(listing) || categoryImageUrl || null;
  const extraPhotosCount = (() => {
    const photos = Array.isArray(listing?.photos) ? listing.photos : [];
    const images = Array.isArray(listing?.images) ? listing.images : [];
    return Math.max(photos.length, images.length) - 1;
  })();
  const extra = extraPhotosCount > 0 ? extraPhotosCount : 0;
  const chip = STATUS[listing.status];
  const featured = isBoostActive(listing);
  const sold = listing.status === "sold";
  const href = to || `/mali/${listing.id}`;
  const location = safeStr(listing.region) || safeStr(listing.location);

  const HeartBtn = onToggleSave ? (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onToggleSave(listing.id, listing);
      }}
      aria-label={isSaved ? "Remove from saved" : "Save"}
      className={cx(
        "absolute right-2.5 top-2.5 z-10 grid h-9 w-9 place-items-center rounded-full transition-all",
        isSaved
          ? "bg-rust text-white shadow-md"
          : "bg-white/95 text-night backdrop-blur-sm hover:bg-card shadow-sm dark:bg-[rgb(8,24,68)]/90 dark:text-white"
      )}
    >
      <Heart size={16} fill={isSaved ? "currentColor" : "none"} />
    </button>
  ) : null;

  if (viewMode === "list") {
    return (
      <Link
        to={href}
        className={cx(
          "group relative flex gap-3 rounded-2xl bg-card p-2 hover-lift border",
          featured
            ? "border-[color:rgb(var(--c-gold)/0.6)]"
            : "border-[color:rgb(var(--c-hairline))]",
          sold && "opacity-80"
        )}
      >
        <div className="relative shrink-0 overflow-hidden rounded-xl w-28 h-28 sm:w-36 sm:h-36">
          <ListingImage
            src={photo}
            variant="card"
            alt={safeStr(listing.title)}
            ratio="aspect-square"
            fallback={Icon ? <Icon size={32} strokeWidth={1.5} /> : null}
          />
        </div>
        <div className="flex min-w-0 flex-1 flex-col py-1.5 pr-1.5">
          <p className="text-[17px] font-bold leading-tight tabular-nums text-primary">
            {formatTZS(listing.price)}
          </p>
          <h3 className="mt-1 line-clamp-2 text-sm leading-snug text-primary">
            {safeStr(listing.title)}
          </h3>
          <p className="mt-auto flex items-center gap-1 truncate pt-2 text-xs text-secondary">
            <MapPin size={12} className="shrink-0" />
            <span className="truncate">{location}</span>
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {featured && !sold && (
              <Badge variant="gold">
                {lang === "sw" ? "Imeangaziwa" : "Featured"}
              </Badge>
            )}
            {chip && (
              <Badge variant={chip.variant}>
                {chip[lang] || chip.sw}
              </Badge>
            )}
            {listing.status === "reserved" && listing.time_left_seconds > 0 && (
              <ReservationCountdown
                expiresInSeconds={listing.time_left_seconds}
                lang={lang}
              />
            )}
          </div>
        </div>
        {HeartBtn}
      </Link>
    );
  }

  return (
    <Link
      to={href}
      className={cx(
        "group relative flex h-full flex-col rounded-2xl bg-card p-1.5 hover-lift border focus-visible:outline-offset-4",
        featured
          ? "border-[color:rgb(var(--c-gold)/0.6)]"
          : "border-[color:rgb(var(--c-hairline))]",
        sold && "opacity-80"
      )}
    >
      <div className="relative overflow-hidden rounded-xl">
        <ListingImage
          src={photo}
          variant="card"
          alt={safeStr(listing.title)}
          ratio="aspect-square"
          fallback={Icon ? <Icon size={44} strokeWidth={1.5} /> : null}
        />
        <div className="absolute left-2.5 top-2.5 flex flex-col items-start gap-1 z-10">
          {featured && !sold && (
            <Badge variant="gold" className="shadow-sm">
              {lang === "sw" ? "Imeangaziwa" : "Featured"}
            </Badge>
          )}
          {chip && (
            <Badge variant={chip.variant} className="shadow-sm">
              {chip[lang] || chip.sw}
            </Badge>
          )}
          {listing.status === "reserved" && listing.time_left_seconds > 0 && (
            <ReservationCountdown
              expiresInSeconds={listing.time_left_seconds}
              lang={lang}
            />
          )}
        </div>
        {extra > 0 && (
          <span className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1 rounded-full bg-black/55 px-2 py-0.5 text-xs font-medium text-white backdrop-blur-sm">
            <Camera size={12} /> {extra}
          </span>
        )}
        {HeartBtn}
      </div>
      <div className="flex flex-1 flex-col px-1.5 pb-1.5 pt-3">
        <p className="text-[17px] font-bold leading-tight tabular-nums text-primary sm:text-lg">
          {formatTZS(listing.price)}
        </p>
        <h3
          className="mt-1 min-h-[2.4rem] text-sm leading-snug text-primary"
          style={{
            display: "-webkit-box",
            WebkitLineClamp: 2,
            WebkitBoxOrient: "vertical",
            overflow: "hidden",
          }}
        >
          {safeStr(listing.title)}
        </h3>
        <p className="mt-auto flex items-center gap-1 truncate pt-1.5 text-xs text-secondary">
          <MapPin size={12} className="shrink-0" />
          <span className="truncate">{location}</span>
        </p>
      </div>
    </Link>
  );
}
