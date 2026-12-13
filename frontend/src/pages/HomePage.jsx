import React, { useEffect, useMemo, useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { ArrowRight, Search, MessageSquare, KeyRound, Flame, Star } from "lucide-react";

import { useLanguage } from "../context/LanguageContext.jsx";
import { useAuth } from "../config/authStore.js";
import Navbar from "../components/Navbar.jsx";
import Footer from "../components/Footer.jsx";
import BottomNav from "../components/BottomNav.jsx";
import BannerHero from "../components/BannerHero.jsx";
import NewsletterStrip from "../components/NewsletterStrip.jsx";
import HeroSection from "../components/shop/HeroSection.jsx";
import TrustBar from "../components/shop/TrustBar.jsx";
import FeaturedSection from "../components/shop/FeaturedSection.jsx";
import AdvertisedSection from "../components/shop/AdvertisedSection.jsx";
import CategoryBento from "../components/shop/CategoryBento.jsx";
import TestimonialsSection from "../components/shop/TestimonialsSection.jsx";

import { usePublicListings, mergeListingsFromApi } from "../config/listingsStore.js";
// FIX 1: Tumia useActiveCategories badala ya Popular, ili kama admin hajaweka popular, categories zisionekane tupu
import { useActiveCategories } from "../config/categoriesStore.js"; 
import { useContent } from "../config/contentStore.js";
import { useSavedIds, toggleSaved } from "../config/savedStore.js";
import { useActiveBannerAds } from "../config/bannerAdsStore.js";
import { Section, SectionHeader, Card } from "../components/ui";
import {
  ROTATION_WINDOW_MS,
  isLeadingListing,
  leadingTier,
  boostTier,
  rotateByTier,
} from "../config/listingRanking.js";
import { COLORS } from "./dashboard/components/shared.js";

// ============================================================
// RANGI ZA BADGE (kila section ina rangi yake)
//   Featured   → navy + dhahabu   (Imependekezwa)
//   Advertised → bluu + nyeupe    (Imetangazwa)  [kwenye AdvertisedSection]
//   Trending   → machungwa meusi  (Inavuma)      [sawa na badge ya kadi]
//
// ✅ CONTRAST: trending bg ilikuwa #E8590C (nyeupe juu yake haikutosha).
//    Sasa #C2410C (contrast 5:1+).
// ============================================================
const BADGE_COLORS = {
  featured: { bg: "#011957", ink: COLORS.gold },
  trending: { bg: "#C2410C", ink: "#FFFFFF" },
};

// ============================================================
// HELPERS
// ============================================================
function listingCategoryKeys(l) {
  const c = l?.category ?? l?.categoryId ?? l?.category_id ?? l?.categorySlug;
  const out = [];
  const push = (v) => {
    if (v === null || v === undefined || v === "") return;
    out.push(String(v).toLowerCase());
  };
  if (c && typeof c === "object") {
    push(c.id);
    push(c.slug);
    push(c.name);
  } else {
    push(c);
  }
  push(l?.categorySlug);
  return out;
}

function categoryKeys(cat) {
  const out = [];
  [cat?.id, cat?.slug, cat?.key, cat?.name].forEach((v) => {
    if (v !== null && v !== undefined && v !== "") out.push(String(v).toLowerCase());
  });
  return out;
}

const DEDUPE_SECTIONS = true;

// "Load More" ya New Arrivals
const NEW_STEP = 8;
const NEW_API_PAGE_SIZE = 24;
const NEW_MAX_PAGES_PER_CLICK = 5;

function ViewAllCategories({ lang }) {
  return (
    <div className="mx-auto flex max-w-7xl justify-center px-4 pb-10 pt-2 sm:px-6">
      <Link
        to="/kategoria"
        className="inline-flex items-center gap-2 rounded-full bg-gold px-6 py-3 text-sm font-bold text-night shadow-sm transition-transform hover:scale-[1.02]"
      >
        {lang === "sw" ? "Ona Kategoria Zote" : "View All Categories"}
        <ArrowRight size={16} />
      </Link>
    </div>
  );
}

function HowItWorks() {
  const { lang } = useLanguage();
  const t = (sw, en) => (lang === "sw" ? sw : en);
  const steps = [
    { Icon: Search, title: t("Tafuta", "Search"), body: t("Chagua mali inayokufaa kwa kutumia vichujio — kategoria, mkoa, bei.", "Find the right property using filters — category, region, price.") },
    { Icon: MessageSquare, title: t("Wasiliana", "Connect"), body: t("Zungumza na muuzaji moja kwa moja kwenye Deal Room salama.", "Talk to the seller directly inside a secure Deal Room.") },
    { Icon: KeyRound, title: t("Kamilisha", "Complete"), body: t("Fanya ukaguzi, lipa kwa usalama, na pokea mali yako.", "Inspect, pay securely, and receive your property.") },
  ];
  return (
    <Section>
      <SectionHeader
        align="center"
        eyebrow={t("Jinsi Inavyofanya Kazi", "How it works")}
        title={t("Hatua Tatu Rahisi", "Three simple steps")}
        subtitle={t("Mchakato mzima umebuniwa uwe rahisi na salama.", "The entire process is designed to be simple and safe.")}
      />
      <div className="grid gap-4 lg:grid-cols-3">
        {steps.map(({ Icon, title, body }, idx) => (
          <Card key={title} className="relative p-7">
            <div className="mb-5 flex items-start justify-between">
              <span className="grid h-12 w-12 place-items-center rounded-2xl bg-[rgba(1,25,87,0.06)] text-primary dark:bg-white/[0.06]"><Icon size={22} /></span>
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-gold text-night text-sm font-black tabular-nums shadow-sm">0{idx + 1}</span>
            </div>
            <h3 className="mb-2 text-section">{title}</h3>
            <p className="text-body-sm leading-relaxed text-secondary">{body}</p>
          </Card>
        ))}
      </div>
    </Section>
  );
}

export default function HomePage() {
  const navigate = useNavigate();
  const { lang } = useLanguage();
  const { user } = useAuth();
  const publicListings = usePublicListings();
  
  // FIX: Badilisha kuwa activeCategories
  const activeCategories = useActiveCategories(); 
  
  const content = useContent();
  const savedIds = useSavedIds();
  const activeBanners = useActiveBannerAds();
  const [rotationSeed] = useState(() => Math.floor(Date.now() / ROTATION_WINDOW_MS));
  const [newLimit, setNewLimit] = useState(NEW_STEP);
  const [loadingMore, setLoadingMore] = useState(false);
  const [apiPage, setApiPage] = useState(1);
  const [apiExhausted, setApiExhausted] = useState(false);

  // Trending: hakikisha mali zilizoboostiwa (backend: ?is_boosted=true) zipo
  // hata kama ziko nje ya mali 200 za kwanza za hydrate.
  useEffect(() => {
    mergeListingsFromApi({ is_boosted: true, page_size: 24, ordering: "-created_at" });
  }, []);

  // Chunguza mara moja kama kuna mali zaidi kwenye seva. Kama hakuna,
  // kitufe cha "Ona Zaidi" hakionyeshwi (hakuna cha kupakia).
  useEffect(() => {
    let cancelled = false;
    mergeListingsFromApi({
      page: 1,
      page_size: NEW_API_PAGE_SIZE,
      ordering: "-created_at",
    })
      .then((res) => {
        if (!cancelled && res?.ok && res.hasNext === false) {
          setApiExhausted(true);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const handleBuyNow = () => { if (user) navigate("/dashboard/buyer"); else navigate("/register?intent=buy"); };
  const handleSellNow = () => { if (user) navigate("/dashboard/post"); else navigate("/register?intent=sell"); };
  const handleSearch = (q) => { const trimmed = String(q || "").trim(); navigate(trimmed ? `/tafuta?tafuta=${encodeURIComponent(trimmed)}` : "/tafuta"); };
  const handleToggleSave = (id, listing) => toggleSaved(id, listing);

  const liveListings = useMemo(() => publicListings.filter((l) => l.status === "live"), [publicListings]);

  // 1) FEATURED (Leading)
  const featured = useMemo(
    () => rotateByTier(liveListings.filter(isLeadingListing), leadingTier, rotationSeed, 8),
    [liveListings, rotationSeed]
  );

  // 2) ADVERTISED (kutoka banners)
  const advertised = useMemo(() => {
    // FIX: Tumia String(l.id) ili kuunganisha vizuri na Set
    const used = new Set(featured.map((l) => String(l.id)));
    
    // FIX: Tengeneza Set ya listing IDs zilizopo kwenye banners kwa ufanisi zaidi
    const bannerListingIds = new Set(
      activeBanners.filter((b) => b.listingId).map((b) => String(b.listingId))
    );

    const pool = liveListings.filter(
      (l) => bannerListingIds.has(String(l.id)) && (!DEDUPE_SECTIONS || !used.has(String(l.id)))
    );
    
    return pool
      .sort((a, b) => {
        // FIX: Kosa la Typo hapa nilirekebisha. Nilikuwa nakagua String(b.id) badala ya listing id.
        const aBanner = activeBanners.find((bn) => String(bn.listingId) === String(a.id));
        const bBanner = activeBanners.find((bn) => String(bn.listingId) === String(b.id));
        const aExp = aBanner?.expiresAt ? new Date(aBanner.expiresAt).getTime() : 0;
        const bExp = bBanner?.expiresAt ? new Date(bBanner.expiresAt).getTime() : 0;
        return aExp - bExp;
      })
      .slice(0, 8);
  }, [liveListings, featured, activeBanners]);

  // 3) TRENDING (Boost)
  const boosted = useMemo(() => {
    // FIX: Tumia String IDs kwenye Set
    const used = new Set();
    if (DEDUPE_SECTIONS) {
      featured.forEach((l) => used.add(String(l.id)));
      advertised.forEach((l) => used.add(String(l.id)));
    }
    const pool = liveListings.filter(
      (l) => (l.isBoosted || l.boostedUntil || l.boostExpiresAt) && (!DEDUPE_SECTIONS || !used.has(String(l.id)))
    );
    return rotateByTier(pool, boostTier, rotationSeed + 1, 8);
  }, [liveListings, featured, advertised, rotationSeed]);

  // 4) NEW ARRIVALS (pool nzima, kisha tunakata kwa newLimit)
  const newArrivalsPool = useMemo(() => {
    // FIX: Tumia String IDs kwenye Set
    const used = new Set();
    if (DEDUPE_SECTIONS) {
      featured.forEach((l) => used.add(String(l.id)));
      advertised.forEach((l) => used.add(String(l.id)));
      boosted.forEach((l) => used.add(String(l.id)));
    }
    return liveListings
      .filter((l) => !used.has(String(l.id)))
      .sort((a, b) => new Date(b.postedAt || 0) - new Date(a.postedAt || 0));
  }, [liveListings, featured, advertised, boosted]);

  const newArrivals = useMemo(
    () => newArrivalsPool.slice(0, newLimit),
    [newArrivalsPool, newLimit]
  );
  const hasMoreNew = newArrivalsPool.length > newLimit || !apiExhausted;

  const handleLoadMoreNew = async () => {
    if (loadingMore) return;
    // 1) Bado tuna mali kwenye store → onyesha zaidi bila network
    if (newArrivalsPool.length > newLimit) {
      setNewLimit((n) => n + NEW_STEP);
      return;
    }
    // 2) Vinginevyo vuta ukurasa unaofuata kutoka API
    setLoadingMore(true);
    let page = apiPage;
    let exhausted = apiExhausted;
    let added = 0;
    let tries = 0;
    while (!exhausted && added === 0 && tries < NEW_MAX_PAGES_PER_CLICK) {
      tries += 1;
      const res = await mergeListingsFromApi({
        page: page + 1,
        page_size: NEW_API_PAGE_SIZE,
        ordering: "-created_at",
      });
      if (!res.ok) break; // kosa: usisogeze ukurasa, mtumiaji anaweza kujaribu tena
      page += 1;
      added += res.added;
      exhausted = !res.hasNext;
    }
    setApiPage(page);
    setApiExhausted(exhausted);
    setNewLimit((n) => n + NEW_STEP);
    setLoadingMore(false);
  };

  // 5) Categories
  const categoriesWithListings = useMemo(() => {
    const counts = new Map();
    (activeCategories || []).forEach((c, idx) => {
      const keys = new Set(categoryKeys(c));
      let n = 0;
      liveListings.forEach((l) => {
        if (listingCategoryKeys(l).some((k) => keys.has(k))) n += 1;
      });
      if (n > 0) counts.set(c, { n, idx });
    });
    return Array.from(counts.entries())
      .sort((a, b) => b[1].n - a[1].n || a[1].idx - b[1].idx)
      .map(([c]) => c);
  }, [activeCategories, liveListings]);

  const testimonials = content?.testimonials || [];

  return (
    <div className="page-clip min-h-screen bg-page">
      {/* FIX: Navbar sasa inapokea activeCategories */}
      <Navbar categories={activeCategories} />
      <main>
        <BannerHero />
        <HeroSection onBuyNow={handleBuyNow} onSellNow={handleSellNow} onSearch={handleSearch} />
        <TrustBar />

        {/* 1. FEATURED LISTINGS */}
        {featured.length > 0 && (
          <FeaturedSection
            badge={lang === "sw" ? "Zinazopendekezwa" : "Featured"}
            title={lang === "sw" ? "Mali Zinazopendekezwa" : "Featured Listings"}
            subtitle={lang === "sw" ? "Mali zenye kipaumbele cha utafutaji kutoka kwa wauzaji wetu." : "Priority listings from our sellers."}
            listings={featured} viewAllTo="/mali-zote?featured=1" savedIds={savedIds} onToggleSave={handleToggleSave}
            cardBadge={{
              icon: <Star size={10} />,
              label: lang === "sw" ? "Imependekezwa" : "Featured",
              bg: BADGE_COLORS.featured.bg,
              ink: BADGE_COLORS.featured.ink,
            }}
          />
        )}

        {/* 2. CATEGORIES */}
        {categoriesWithListings.length > 0 && (
          <>
            <CategoryBento categories={categoriesWithListings} listings={liveListings} />
            <ViewAllCategories lang={lang} />
          </>
        )}

        {/* 3. ADVERTISED LISTINGS */}
        {advertised.length > 0 && (
          <AdvertisedSection
            badge={lang === "sw" ? "Matangazo" : "Advertised"}
            title={lang === "sw" ? "Matangazo ya Washirika" : "Sponsored Listings"}
            subtitle={lang === "sw" ? "Mali zilizolipiwa kuonekana hapa." : "Promoted listings from our partners."}
            listings={advertised}
            viewAllTo="/mali-zote?aina=tangazo"
            savedIds={savedIds}
            onToggleSave={handleToggleSave}
            banners={activeBanners}
          />
        )}

        {/* 4. HOW IT WORKS */}
        <HowItWorks />

        {/* 5. TRENDING */}
        {boosted.length > 0 && (
          <FeaturedSection
            badge={lang === "sw" ? "Inavuma" : "Trending"}
            title={lang === "sw" ? "Mali Zinazovuma" : "Trending Listings"}
            subtitle={lang === "sw" ? "Mali zinazopata umaarufu sasa hivi." : "Listings gaining popularity right now."}
            listings={boosted} viewAllTo="/mali-zote?aina=inavuma" savedIds={savedIds} onToggleSave={handleToggleSave}
            cardBadge={{
              icon: <Flame size={10} />,
              label: lang === "sw" ? "Inavuma" : "Trending",
              bg: BADGE_COLORS.trending.bg,
              ink: BADGE_COLORS.trending.ink,
            }}
          />
        )}

        {/* 6. NEW ARRIVALS */}
        <FeaturedSection
          gridCols="grid-cols-2 sm:grid-cols-3 lg:grid-cols-4"
          badge={lang === "sw" ? "Mali Mpya" : "Just Added"}
          title={lang === "sw" ? "Mali Zilizoongezwa Hivi Karibuni" : "New Arrivals"}
          subtitle={lang === "sw" ? "Mali zilizowekwa hivi karibuni na wauzaji wetu." : "Fresh listings from our trusted sellers."}
          listings={newArrivals} viewAllTo="/mali-zote"
          viewAllLabel={lang === "sw" ? "Ona Zote" : "See All"}
          savedIds={savedIds} onToggleSave={handleToggleSave}
          onLoadMore={handleLoadMoreNew}
          loadingMore={loadingMore}
          hasMore={hasMoreNew}
          loadMoreLabel={lang === "sw" ? "Ona Zaidi" : "Load More"}
        />

        {/* 7. TESTIMONIALS & NEWSLETTER */}
        <TestimonialsSection testimonials={testimonials} />
        <NewsletterStrip variant="compact" />
      </main>
      <Footer selectedLang={lang} />
      <BottomNav />
    </div>
  );
}
