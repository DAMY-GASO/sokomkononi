import React from "react";
import { ShieldCheck, BadgeCheck, Headphones, Lock } from "lucide-react";
import { useLanguage } from "../../context/LanguageContext.jsx";

export default function TrustBar() {
  const { lang } = useLanguage();
  const t = (sw, en) => (lang === "sw" ? sw : en);

  const items = [
    {
      Icon: ShieldCheck,
      title: t("Malipo Salama", "Secure Payment"),
      desc: t("Ulinzi wa kila muamala", "Every transaction protected"),
    },
    {
      Icon: BadgeCheck,
      title: t("Wauzaji Waliohakikiwa", "Verified Sellers"),
      desc: t("Uthibitisho kamili wa utambulisho", "Full identity verification"),
    },
    {
      Icon: Headphones,
      title: t("Msaada wa Haraka", "Fast Support"),
      desc: t("Timu yetu iko tayari saa 24/7", "Our team is available 24/7"),
    },
    {
      Icon: Lock,
      title: t("Faragha Yako", "Your Privacy"),
      desc: t("Data yako inalindwa kikamilifu", "Your data is fully protected"),
    },
  ];

  return (
    <section className="border-y border-[color:rgb(var(--c-hairline))] bg-card">
      <div className="container py-8">
        <ul className="grid grid-cols-2 gap-x-4 gap-y-7 lg:grid-cols-4">
          {items.map(({ Icon, title, desc }) => (
            <li key={title} className="flex flex-col items-center gap-2 text-center">
              <Icon size={24} strokeWidth={1.9} aria-hidden="true" className="shrink-0 text-primary" />
              <div className="min-w-0">
                <h2 className="text-base font-semibold leading-tight text-primary">{title}</h2>
                <p className="mt-1 text-sm leading-snug text-secondary">{desc}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
