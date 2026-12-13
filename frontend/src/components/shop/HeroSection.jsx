import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Search, ArrowRight, ShieldCheck, TrendingUp, Star, MapPin,
  Sparkles, ChevronRight, Eye, Users, Home, Smartphone,
} from "lucide-react";
import { useLanguage } from "../../context/LanguageContext.jsx";
import SearchBar from "../ui/SearchBar.jsx";
import { usePublicListings } from "../../config/listingsStore.js";
import { useAppStoreLinks } from "../../config/systemSettingsStore.js";
import { api } from "../../api/client.js";
import { pickVariantUrl } from "../../utils/imageVariants.js";
import { COLORS } from "../../pages/dashboard/components/shared.js";

/* ── Safe color constants (always visible on the navy hero) ── */
const HERO_TEXT   = "#FFFFFF";
const HERO_SUB    = "#FFFFFF";
const HERO_MUTED  = "rgba(255,255,255,0.80)"; // iliongezwa kutoka 0.65 kwa contrast
const HERO_ACCENT = COLORS.gold;

/* ✅ PERFORMANCE:
   - Simu (< 768px) na reduced-motion: maandishi yanaonekana mara moja
     (LCP nzuri, hakuna kuandika herufi kwa herufi).
   - Desktop: typewriter inabaki, lakini nafasi ya maandishi YOTE
     inahifadhiwa tangu mwanzo (hakuna layout shift / CLS).
*/
function Typewriter({ text, speed = 22 }) {
  const skip =
    typeof window !== "undefined" &&
    (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ||
      window.matchMedia?.("(max-width: 767px)").matches);

  const [shown, setShown] = useState(skip ? text : "");
  const [done, setDone] = useState(!!skip);
  const iRef = useRef(0);

  useEffect(() => {
    if (skip) { setShown(text); setDone(true); return undefined; }
    setShown(""); setDone(false); iRef.current = 0;
    const id = setInterval(() => {
      if (iRef.current >= text.length) { clearInterval(id); setDone(true); return; }
      iRef.current += 1;
      setShown(text.slice(0, iRef.current));
    }, speed);
    return () => clearInterval(id);
  }, [text, speed, skip]);

  return (
    <span className="grid" style={{ color: HERO_SUB }}>
      {/* huhifadhi nafasi ya maandishi yote tangu mwanzo */}
      <span aria-hidden="true" className="invisible col-start-1 row-start-1">
        {text}{"\u00A0"}
      </span>
      <span className="col-start-1 row-start-1">
        {shown}
        <span
          aria-hidden="true"
          className={`ml-0.5 inline-block h-[1em] w-[2px] align-middle ${done ? "animate-pulse opacity-60" : "opacity-100"}`}
          style={{ background: HERO_ACCENT }}
        />
      </span>
    </span>
  );
}

function Stat({ value, label, icon }) {
  return (
    <div className="flex items-center gap-2.5">
      {icon && (
        <span
          className="grid h-8 w-8 place-items-center rounded-lg"
          style={{ background: "rgba(255,255,255,0.08)", color: HERO_ACCENT }}
        >
          {icon}
        </span>
      )}
      <div className="leading-tight">
        <div className="text-lg font-bold tabular-nums sm:text-xl" style={{ color: "#FFFFFF" }}>
          {value}
        </div>
        <div className="text-xs font-medium uppercase tracking-wider" style={{ color: HERO_MUTED }}>
          {label}
        </div>
      </div>
    </div>
  );
}

function FloatCard({ icon, title, desc, delay = "0ms" }) {
  return (
    <div
      className="flex items-center gap-3 rounded-xl p-3 backdrop-blur-xl"
      style={{
        animationDelay: delay,
        background: "linear-gradient(135deg, rgba(255,255,255,0.10) 0%, rgba(10,15,30,0.62) 100%)",
        border: "1px solid rgba(255,255,255,0.15)",
        boxShadow: "0 10px 36px rgba(0,0,0,0.28), inset 0 1px 0 rgba(255,255,255,0.10)",
      }}
    >
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg" style={{ background: "rgba(254,164,6,0.15)", color: HERO_ACCENT }}>
        {icon}
      </span>
      <div className="min-w-0">
        <p className="text-xs font-semibold leading-tight" style={{ color: "#FFFFFF" }}>{title}</p>
        <p className="truncate text-xs leading-tight" style={{ color: HERO_MUTED }}>{desc}</p>
      </div>
    </div>
  );
}

function TrendingCard({ listing, fallbackLabel }) {
  if (!listing) {
    return (
      <div className="overflow-hidden rounded-3xl p-2 shadow-2xl"
           style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.10)" }}>
        <div className="relative aspect-[4/3] overflow-hidden rounded-2xl skeleton" style={{ aspectRatio: "4 / 3" }} />
        <div className="px-3 pb-1 pt-3 space-y-2">
          <div className="h-4 rounded skeleton w-3/4" />
          <div className="h-3 rounded skeleton w-1/2" />
        </div>
      </div>
    );
  }

  const imgUrl = pickVariantUrl(listing.photos?.[0], "card") || listing.imageUrl;
  const price = Number(listing.price) || 0;
  const priceLabel = price > 0
    ? "TZS " + (price >= 1_000_000
        ? (price / 1_000_000).toFixed(price >= 10_000_000 ? 0 : 1).replace(/\.0$/, "") + "M"
        : price.toLocaleString("en-US"))
    : "";

  return (
    <Link
      to={`/mali/${listing.id}`}
      className="group block overflow-hidden rounded-3xl p-2 shadow-2xl backdrop-blur-md transition-transform hover:-translate-y-0.5"
      style={{ background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.12)" }}
    >
      <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-white/5" style={{ aspectRatio: "4 / 3" }}>
        {imgUrl ? (
          /* ✅ PERFORMANCE: kontena hii ni `hidden lg:block`. `loading="eager"` na
             `fetchPriority="high"` zilifanya simu ipakue picha hii bila kuiona,
             ikishindana na picha ya hero. Sasa ni lazy: haipakuliwi mahali ilipofichwa. */
          <img
            src={imgUrl}
            alt={listing.title}
            width="400"
            height="300"
            decoding="async"
            loading="lazy"
            className="absolute inset-0 h-full w-full object-cover transition-transform duration-700 group-hover:scale-105"
          />
        ) : (
          <div className="absolute inset-0 grid place-items-center" style={{ color: "rgba(255,255,255,0.30)" }}>
            <Sparkles size={56} strokeWidth={1.2} />
          </div>
        )}
        <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold uppercase tracking-wider"
              style={{ background: HERO_ACCENT, color: "#011957" }}>
          <Sparkles size={10} />
          {fallbackLabel}
        </span>
        {listing.views > 0 && (
          <span className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full bg-black/55 px-2 py-0.5 text-xs font-medium backdrop-blur-sm"
                style={{ color: "#FFFFFF" }}>
            <Eye size={10} /> {listing.views}
          </span>
        )}
      </div>

      <div className="flex items-start justify-between gap-3 px-3 pb-1 pt-3">
        <div className="min-w-0">
          <p className="truncate text-base font-semibold" style={{ color: "#FFFFFF" }}>
            {listing.title}
          </p>
          <p className="mt-0.5 flex items-center gap-1.5 text-xs" style={{ color: HERO_SUB }}>
            <MapPin size={12} /> {listing.location || listing.region || "Tanzania"}
          </p>
        </div>
        {priceLabel && (
          <div className="text-right shrink-0">
            <div className="text-base font-bold tabular-nums" style={{ color: HERO_ACCENT }}>
              {priceLabel}
            </div>
          </div>
        )}
      </div>
    </Link>
  );
}

function AppDownloadButtons({ lang }) {
  const [appLinks] = useAppStoreLinks();
  const playUrl = (appLinks?.play || "").trim();
  const appStoreUrl = (appLinks?.appstore || "").trim();
  
  if (!playUrl && !appStoreUrl) return null;

  const t = (sw, en) => (lang === "sw" ? sw : en);

  return (
    <div className="mt-8 flex flex-wrap items-center justify-center gap-3 sm:justify-start">
      <span className="text-xs font-medium uppercase tracking-wider" style={{ color: HERO_MUTED }}>
        {t("Pakua App:", "Get the App:")}
      </span>
      <div className="flex flex-wrap gap-2">
        {playUrl && (
          <a
            href={playUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-lg border border-white/20 bg-white/[0.06] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-white/[0.12]"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" aria-hidden="true">
              <path d="M4.5 3.5c-.3.3-.5.7-.5 1.2v14.6c0 .5.2.9.5 1.2l.1.1L13 12.1v-.2L4.6 3.4l-.1.1z" fill="#00D2FF" />
              <path d="M15.9 15L13 12.1v-.2l2.9-2.9 6.5 3.7c.8.5.8 1.3 0 1.8l-6.5 3.7z" fill="#FFCE00" />
              <path d="M15.9 15L13 12l-8.4 8.5c.4.4 1 .4 1.7.1L15.9 15" fill="#FF3A44" />
              <path d="M15.9 9.1L6.3 3.6c-.7-.4-1.3-.3-1.7.1L13 12l2.9-2.9z" fill="#00F076" />
            </svg>
            Google Play
          </a>
        )}
        {appStoreUrl && (
          <a
            href={appStoreUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-lg border border-white/20 bg-white/[0.06] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-white/[0.12]"
          >
            <svg viewBox="0 0 384 512" className="h-5 w-5 shrink-0 fill-white" aria-hidden="true">
              <path d="M318.7 268.7c-.2-36.7 16.4-64.4 50-84.8-18.8-26.9-47.2-41.7-84.7-44.6-35.5-2.8-74.3 20.7-88.5 20.7-15 0-49.4-19.7-76.4-19.7C63.3 141 4 184.8 4 273.3c0 26.2 4.8 53.3 14.4 81.3 12.8 36.7 59 126.7 107.2 125.2 25.2-.6 43-17.9 75.8-17.9 31.8 0 48.3 17.9 76.4 17.9 48.6-.7 90.4-82.5 102.6-119.3-65.2-30.7-61.7-90-61.7-91.8zm-56.6-164.2c27.3-32.4 24.8-61.9 24-72.5-24.1 1.4-52 16.4-67.9 34.9-17.5 19.8-27.8 44.3-25.6 71.9 26.1 2 49.9-11.4 69.5-34.3z" />
            </svg>
            App Store
          </a>
        )}
      </div>
    </div>
  );
}

export default function HeroSection({ stats = {}, onBuyNow, onSellNow, onSearch }) {
  const { lang } = useLanguage();
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const t = (sw, en) => (lang === "sw" ? sw : en);

  const listings = usePublicListings();

  const [publicStats, setPublicStats] = useState({
    users: 0,
    properties: 0,
    rating: 4.7,
  });

  useEffect(() => {
    let cancelled = false;

    api
      .get("/stats/public/")
      .then((res) => {
        if (cancelled) return;
        setPublicStats({
          users: Number(res?.users) || 0,
          properties: Number(res?.properties) || 0,
          rating: Number(res?.rating) || 4.7,
        });
      })
      .catch((err) => {
        if (cancelled) return;
        console.warn("Imeshindwa kupata stats za umma:", err);
        setPublicStats((s) => ({
          ...s,
          properties: listings.filter((l) => l.status === "live").length,
        }));
      });

    return () => {
      cancelled = true;
    };
  }, [listings]);

  const trending = useMemo(() => {
    if (!Array.isArray(listings) || listings.length === 0) return [];
    const live = listings.filter((l) => l.status === "live");
    const boosted = live.filter((l) => l.isBoosted || l.boostedUntil || l.boostExpiresAt);
    const pool = boosted.length > 0 ? boosted : live;
    return pool
      .slice()
      .sort((a, b) => {
        const aB = a.isBoosted ? 1 : 0;
        const bB = b.isBoosted ? 1 : 0;
        if (aB !== bB) return bB - aB;
        return (b.views || 0) - (a.views || 0);
      })
      .slice(0, 5);
  }, [listings]);

  const featuredListing = trending[0] || null;

  const subtitle =
    lang === "sw"
      ? "SokoMkononi ni jukwaa salama linalowaunganisha wanunuzi na wauzaji Tanzania — nyumba, viwanja, magari, biashara na zaidi."
      : "SokoMkononi is a safe platform connecting buyers and sellers across Tanzania — houses, land, cars, businesses and more.";

  const submit = (e) => {
    e.preventDefault();
    const trimmed = q.trim();
    if (onSearch) onSearch(trimmed);
    else navigate(trimmed ? `/tafuta?tafuta=${encodeURIComponent(trimmed)}` : "/tafuta");
  };

  const liveCount = publicStats.properties || listings.filter((l) => l.status === "live").length;

  return (
    <section
      className="surface-night relative isolate overflow-hidden"
      style={{ background: "linear-gradient(90deg, #010F3A 0%, #011957 55%, #042475 100%)" }}
    >
      <img
        src="/bahati.webp"
        alt=""
        aria-hidden="true"
        width="1920"
        height="1080"
        fetchPriority="high"
        decoding="async"
        className="absolute inset-0 -z-20 h-full w-full object-cover"
        loading="eager"
        onError={(e) => { e.currentTarget.style.display = "none"; }}
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-10"
        style={{
          background:
            "linear-gradient(90deg, rgba(1,15,58,0.97) 0%, rgba(1,25,87,0.90) 30%, rgba(1,25,87,0.70) 60%, rgba(1,25,87,0.36) 100%)",
        }}
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-10 opacity-[0.05]"
        style={{
          backgroundImage:
            "linear-gradient(rgba(255,255,255,0.5) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.5) 1px, transparent 1px)",
          backgroundSize: "64px 64px",
          maskImage: "radial-gradient(ellipse at center, black 40%, transparent 80%)",
          WebkitMaskImage: "radial-gradient(ellipse at center, black 40%, transparent 80%)",
        }}
      />
      {/* ✅ PERFORMANCE: `blur-[...]` imeondolewa — radial-gradient tayari inafifia
          yenyewe, na blur ya 130–150px ni ghali sana kwenye simu. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-32 -top-40 -z-10 h-[520px] w-[520px] rounded-full opacity-20"
        style={{ background: "radial-gradient(circle, #FEA406 0%, transparent 70%)" }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-40 -right-40 -z-10 h-[620px] w-[620px] rounded-full opacity-25"
        style={{ background: "radial-gradient(circle, #0062FD 0%, transparent 70%)" }}
      />

      <div className="container relative">
        <div className="grid items-center gap-10 py-16 sm:py-20 lg:grid-cols-12 lg:gap-12 lg:py-28">
          <div className="animate-fade-in-up lg:col-span-7 xl:col-span-6">
            <span
              className="inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 backdrop-blur-sm"
              style={{ background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.12)" }}
            >
              <span className="relative flex h-1.5 w-1.5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-75" style={{ background: HERO_ACCENT }} />
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full" style={{ background: HERO_ACCENT }} />
              </span>
             
            </span>

            <h1
              className="mt-5 max-w-[18ch] font-bold leading-[1.05] tracking-[-0.028em] text-[clamp(2rem,5.5vw,3.75rem)]"
              style={{ color: "#FFFFFF" }}
            >
              {t("Nunua na uza ", "Buy and sell ")}
              <span
                style={{
                  background: "linear-gradient(135deg, #FEA406 0%, #FD8706 100%)",
                  WebkitBackgroundClip: "text",
                  backgroundClip: "text",
                  color: "transparent",
                }}
              >
                {t("mali", "property")}
              </span>
              {t(" kwa urahisi na uhakika.", " easily and with confidence.")}
            </h1>

            {/* ✅ minHeight imeondolewa: Typewriter yenyewe sasa inahifadhi nafasi sahihi */}
            <p
              className="mt-5 max-w-xl text-base leading-relaxed sm:text-base"
              style={{ color: "#FFFFFF" }}
              aria-label={subtitle}
            >
              <Typewriter text={subtitle} speed={22} />
            </p>

            <div className="mt-8 max-w-2xl">
              <SearchBar
                value={q}
                onChange={setQ}
                onSubmit={(v) => {
                  const trimmed = v.trim();
                  if (onSearch) onSearch(trimmed);
                  else navigate(trimmed ? `/tafuta?tafuta=${encodeURIComponent(trimmed)}` : "/tafuta");
                }}
                placeholder={t("Tafuta nyumba, kiwanja, gari…", "Search houses, land, cars…")}
                size="md"
                variant="navy"
              />
            </div>

            {/* MAARUFU (POPULAR) */}
            <div className="mt-4 w-full">
              <div className="flex items-center gap-2 mb-2">
                <span className="text-xs font-medium uppercase tracking-wider shrink-0" style={{ color: HERO_MUTED }}>
                  {t("Maarufu:", "Popular:")}
                </span>
              </div>
              <div className="flex gap-2 overflow-x-auto pb-2 scrollbar-thin scrollbar-thumb-white/20 scrollbar-track-transparent">
                {[
                  { slug: "nyumba", label: t("Nyumba", "Houses") },
                  { slug: "viwanja", label: t("Viwanja", "Land") },
                  { slug: "magari", label: t("Magari", "Cars") },
                  { slug: "biashara", label: t("Biashara", "Business") },
                ].map((c) => (
                  <Link
                    key={c.slug}
                    to={`/kategoria/${c.slug}`}
                    className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
                    style={{
                      background: "rgba(255,255,255,0.05)",
                      border: "1px solid rgba(255,255,255,0.14)",
                      color: HERO_TEXT,
                    }}
                  >
                    {c.label}
                    <ChevronRight size={12} className="opacity-60" />
                  </Link>
                ))}
              </div>
            </div>

            {/* CTAs — Nunua Sasa / Uza Sasa */}
            <div className="mt-8 flex flex-col items-center gap-3 sm:flex-row sm:justify-center">
              <button
                type="button"
                onClick={onBuyNow}
                className="group relative inline-flex h-14 w-full max-w-[280px] items-center justify-center gap-2.5 overflow-hidden rounded-full pl-2 pr-6 text-lg sm:text-xl font-extrabold transition-transform hover:-translate-y-0.5 active:translate-y-0 sm:w-auto sm:min-w-[200px]"
                style={{
                  background: "linear-gradient(135deg, #FEA406 0%, #FD8706 100%)",
                  color: "#011957",
                  boxShadow: "0 12px 36px -12px rgba(254,164,6,0.7)",
                }}
              >
                <span className="grid h-10 w-10 place-items-center rounded-full" style={{ background: "rgba(1,25,87,0.10)" }}>
                  <Search size={18} />
                </span>
                {t("Nunua Sasa", "Buy Now")}
                <span className="absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/40 to-transparent transition-transform duration-[1200ms] group-hover:translate-x-full" />
              </button>
              <button
                type="button"
                onClick={onSellNow}
                className="group relative inline-flex h-14 w-full max-w-[280px] items-center justify-center gap-2.5 overflow-hidden rounded-full pl-2 pr-6 text-lg sm:text-xl font-extrabold transition-transform hover:-translate-y-0.5 active:translate-y-0 sm:w-auto sm:min-w-[200px]"
                style={{
                  background: "linear-gradient(135deg, #0062FD 0%, #0050D0 100%)",
                  color: "#FFFFFF",
                  boxShadow: "0 12px 36px -12px rgba(0,98,253,0.7)",
                }}
              >
                <span className="grid h-10 w-10 place-items-center rounded-full" style={{ background: "rgba(255,255,255,0.15)" }}>
                  <TrendingUp size={18} />
                </span>
                {t("Uza Sasa", "Sell Now")}
                <span className="absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/25 to-transparent transition-transform duration-[1200ms] group-hover:translate-x-full" />
              </button>
            </div>

            <AppDownloadButtons lang={lang} />

            {/* Stats — Users, Properties, Rated */}
            <div className="mt-10 flex flex-wrap items-center justify-center gap-x-8 gap-y-4 sm:justify-start">
              <Stat
                icon={<Users size={16} />}
                value={(publicStats.users || 0).toLocaleString()}
                label={t("Watumiaji", "Users")}
              />
              <span aria-hidden="true" className="hidden h-8 w-px sm:block" style={{ background: "rgba(255,255,255,0.14)" }} />
              <Stat
                icon={<Home size={16} />}
                value={(publicStats.properties || 0).toLocaleString()}
                label={t("Mali", "Properties")}
              />
              <span aria-hidden="true" className="hidden h-8 w-px sm:block" style={{ background: "rgba(255,255,255,0.14)" }} />
              <Stat
                icon={<Star size={14} style={{ fill: HERO_ACCENT }} />}
                value={publicStats.rating || "4.7"}
                label={t("Rated", "Rated")}
              />
            </div>
          </div>

          <div className="relative hidden lg:col-span-5 lg:block xl:col-span-6">
            <div className="relative mx-auto max-w-md">
              <TrendingCard listing={featuredListing} fallbackLabel={t("Inayotrendi", "Trending")} />

              <div className="absolute -left-6 top-14 animate-float">
                <FloatCard icon={<ShieldCheck size={16} />} title={t("Imethibitishwa", "Verified")} desc={t("Muuzaji halisi", "Real seller")} />
              </div>
              <div className="absolute -right-4 bottom-16 animate-float-slow" style={{ animationDelay: "240ms" }}>
                <FloatCard icon={<TrendingUp size={16} />} title={`+${liveCount || 0}`} desc={t("Mali hai", "Live listings")} />
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
