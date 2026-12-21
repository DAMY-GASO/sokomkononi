import React, { useState, useCallback } from "react";
import { Megaphone, MapPin, ChevronRight } from "lucide-react";
import { COLORS, getCategory, formatTZS } from "./shared";
import { useActiveBannerAds } from "../../../config/bannerAdsStore.js";
import { getCategoryIcon } from "../../../config/categoriesStore.js";
import { useLanguage } from "../../../context/LanguageContext.jsx";
import MarqueeText from "../../../components/MarqueeText.jsx";

// ============================================================
// PromotedBannerStrip
// Banner inayozunguka (baada ya kichwa kusomeka) kwenye Dashboard.
// KILA KITU CENTERED + bilingual kamili.
// ============================================================
export default function PromotedBannerStrip({ onOpenListing = () => {} }) {
  const { lang } = useLanguage();
  const banners = useActiveBannerAds();
  const [index, setIndex] = useState(0);

  // Banner inayofuata huja baada ya kichwa cha hii kumaliza kuonekana
  const nextBanner = useCallback(() => setIndex((i) => i + 1), []);

  if (banners.length === 0) return null;

  const banner = banners[index % banners.length];
  const category = getCategory(banner.category);
  const Icon = getCategoryIcon(category?.iconKey);

  const t = (sw, en) => (lang === "sw" ? sw : en);

  return (
    <button
      onClick={() => onOpenListing(banner.listingId)}
      style={{
        background: `linear-gradient(90deg, ${COLORS.night} 0%, ${COLORS.nightSoft} 100%)`,
      }}
      className="w-full flex flex-col sm:flex-row items-center justify-center gap-2 sm:gap-3 px-4 py-3 text-center sm:text-left transition-opacity hover:opacity-95"
      aria-label={t("Tangazo lililolipiwa", "Sponsored listing")}
    >
      {/* Badge + Icon — centered kwenye mobile, inline kwenye desktop */}
      <div className="flex items-center gap-2 shrink-0">
        <span
          style={{ background: "rgba(254,164,6,0.18)", color: COLORS.gold }}
          className="flex items-center gap-1 text-body-sm font-bold px-2 py-1 rounded-full uppercase tracking-wide"
        >
          <Megaphone size={12} /> {t("Tangazo", "Sponsored")}
        </span>

        <div
          style={{ background: COLORS.gold }}
          className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
        >
          {Icon && <Icon size={16} color={COLORS.night} />}
        </div>
      </div>

      {/* Title + Location/Price — centered */}
      <div className="w-full sm:w-auto sm:flex-1 min-w-0 text-center sm:text-left">
        <div style={{ color: COLORS.sand }} className="text-sm font-semibold">
          <MarqueeText
            key={index % banners.length}
            className="sm:!text-left"
            onDone={nextBanner}
          >
            {banner.listingTitle}
          </MarqueeText>
        </div>
        <p
          style={{ color: "rgba(244,247,252,0.6)" }}
          className="flex items-center flex-wrap justify-center sm:justify-start gap-1 text-body-sm"
        >
          <MapPin size={10} className="shrink-0" /> {banner.location}
          <span className="mx-1">•</span>
          {formatTZS(banner.price)}
        </p>
      </div>

      {/* Dots — centered */}
      {banners.length > 1 && (
        <div className="flex items-center justify-center gap-1 shrink-0">
          {banners.map((_, i) => (
            <span
              key={i}
              style={{
                background:
                  i === index % banners.length
                    ? COLORS.gold
                    : "rgba(244,247,252,0.25)",
              }}
              className="w-1.5 h-1.5 rounded-full"
            />
          ))}
        </div>
      )}

      {/* Chevron — centered kwenye mobile, inline kwenye desktop */}
      <ChevronRight
        size={16}
        color="rgba(244,247,252,0.5)"
        className="shrink-0 hidden sm:block"
      />
    </button>
  );
}
