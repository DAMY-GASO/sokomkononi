import { useEffect } from "react";
import { useLocation } from "react-router-dom";

export default function ScrollToHash() {
  const { pathname, hash, key } = useLocation();

  useEffect(() => {
    // Kama hakuna hash, rudi juu HARAKA (auto, si smooth).
    if (!hash) {
      window.scrollTo({ top: 0, behavior: "auto" });
      return;
    }

    const id = hash.replace("#", "");
    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    let attempts = 0;
    const maxAttempts = 20;
    let rafId;

    const scrollToElement = () => {
      const element = document.getElementById(id);
      if (element) {
        element.scrollIntoView({
          behavior: reduceMotion ? "auto" : "smooth",
          block: "start",
        });
        return;
      }
      attempts += 1;
      if (attempts < maxAttempts) {
        rafId = requestAnimationFrame(scrollToElement);
      }
    };

    // Subiri frame moja ili page ijifunue
    rafId = requestAnimationFrame(scrollToElement);

    return () => cancelAnimationFrame(rafId);
  }, [pathname, hash, key]);

  return null;
}