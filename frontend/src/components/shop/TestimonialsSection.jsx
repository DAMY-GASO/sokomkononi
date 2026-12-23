import React from "react";
import { useLanguage } from "../../context/LanguageContext.jsx";
import { Section, SectionHeader } from "../ui";

export default function TestimonialsSection({ testimonials }) {
  const { lang } = useLanguage();
  const t = (sw, en) => (lang === "sw" ? sw : en);
  // Ushuhuda halisi tu. Hakuna data = sehemu haionekani.
  const list = Array.isArray(testimonials) ? testimonials.slice(0, 3) : [];
  if (!list.length) return null;

  return (
    <Section>
      <SectionHeader title={t("Maoni ya wateja", "Customer feedback")} />
      <div className="grid grid-cols-1 gap-8 md:grid-cols-3">
        {list.map((item, i) => {
          const quote = typeof item.quote === "string" ? item.quote : (item.quote?.[lang] || item.quote?.sw || "");
          const region = item.region || item.location || "";
          return (
            <figure key={i} className="flex flex-col gap-3 border-t border-[color:rgb(var(--c-hairline))] pt-5">
              <blockquote className="flex-1 text-sm leading-relaxed text-secondary">“{quote}”</blockquote>
              <figcaption className="text-sm">
                <span className="font-semibold text-primary">{item.name}</span>
                {region && <span className="text-muted">, {region}</span>}
              </figcaption>
            </figure>
          );
        })}
      </div>
    </Section>
  );
}
