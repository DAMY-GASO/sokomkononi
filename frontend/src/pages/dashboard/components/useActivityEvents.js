// ============================================================
// useActivityEvents.js  — v2 (parity na katalogi ya Recent Activity)
//
// Vyanzo:
//   • finance rows (origin "finance")        → ada / bundle (Malipo)
//   • transactions rows (origin "transactions") → lifecycle ya muamala
//   • deals, saved snapshots, listings za mtumiaji
//
// Sheria kuu:
//   - Event isiyo na tarehe haionyeshwi (inaandikwa console kwenye DEV)
//   - Muuzaji anaona wording ya muuzaji, mnunuzi ya mnunuzi
//     (id isipojulikana → event inaonyeshwa)
//   - Hakuna pending / failed / "listing imewekwa" / "recently viewed"
// ============================================================
import { useMemo } from "react";
import {
  PlusCircle, Rocket, MessagesSquare, Heart, Wallet, CreditCard,
  Package, TrendingUp, Megaphone, AlertTriangle, XCircle,
  Search, CheckCircle2, ThumbsDown, Send, Clock,
} from "lucide-react";
import { COLORS } from "./shared";
import { useLanguage } from "../../../context/LanguageContext.jsx";
import { useAuth } from "../../../config/authStore.js";
import {
  useMyListings,
  usePublicListings,
} from "../../../config/listingsStore.js";
import { useDeals } from "../../../config/dealsStore.js";
import { useTransactions } from "../../../config/transactionsStore.js";
import {
  useSavedIds,
  useSavedSnapshots,
} from "../../../config/savedStore.js";

// ============================================================
// HELPERS
// ============================================================
const BUNDLE_TYPE_META = {
  boost: { icon: Rocket, color: COLORS.gold },
  leading: { icon: TrendingUp, color: "#0062FD" },
  ads: { icon: Megaphone, color: COLORS.rust },
  listing: { icon: PlusCircle, color: COLORS.green },
  reservation: { icon: CreditCard, color: COLORS.green },
  success: { icon: Wallet, color: COLORS.green },
  premium: { icon: Package, color: COLORS.gold },
  package: { icon: Package, color: COLORS.gold },
};

function getBundleIcon(tx) {
  const credits =
    tx.credits && typeof tx.credits === "object" ? tx.credits : {};
  const creditKeys = Object.keys(credits).filter(
    (k) => Number(credits[k]) > 0
  );
  for (const k of creditKeys) {
    if (BUNDLE_TYPE_META[k]) return BUNDLE_TYPE_META[k];
  }
  const meta = BUNDLE_TYPE_META[tx.type];
  if (meta) return meta;
  return { icon: Package, color: COLORS.gold };
}

// Lifecycle ya muamala — [Kiswahili, English] kwa kila upande.
// Tab: "payment" kwa awaiting_confirmation na completed, "deal" kwa zilizobaki.
const RESERVED = {
  tab: "deal",
  icon: CreditCard,
  color: COLORS.green,
  seller: ["Mnunuzi amelipia reservation", "Buyer paid the reservation"],
  buyer: ["Reservation yako imewashwa", "Your reservation is active"],
};
const LIFECYCLE = {
  reserved: RESERVED,
  reserved_paid: RESERVED,
  inspecting: {
    tab: "deal",
    icon: Search,
    color: COLORS.gold,
    seller: ["Ukaguzi umeanza", "Inspection started"],
    buyer: ["Ukaguzi umeanza", "Inspection started"],
  },
  decided_accept: {
    tab: "deal",
    icon: CheckCircle2,
    color: COLORS.green,
    seller: ["Mnunuzi amekubali mali", "Buyer accepted the property"],
    buyer: ["Umekubali mali", "You accepted the property"],
  },
  decided_reject: {
    tab: "deal",
    icon: ThumbsDown,
    color: COLORS.rust,
    seller: ["Mnunuzi ameikataa mali", "Buyer rejected the property"],
    buyer: ["Umeikataa mali", "You rejected the property"],
  },
  awaiting_confirmation: {
    tab: "payment",
    icon: Send,
    color: COLORS.gold,
    seller: [
      "Malipo ya mwisho yametumwa, yasubiri uthibitisho wako",
      "Final payment sent, awaiting your confirmation",
    ],
    buyer: [
      "Umetuma malipo ya mwisho, yanasubiri uthibitisho",
      "You sent the final payment, awaiting confirmation",
    ],
  },
  completed: {
    tab: "payment",
    icon: Wallet,
    color: COLORS.green,
    seller: ["Umepokea malipo", "You received payment"],
    buyer: ["Ununuzi umekamilika", "Purchase completed"],
  },
  disputed: {
    tab: "deal",
    icon: AlertTriangle,
    color: COLORS.rust,
    seller: ["Mgogoro kwenye muamala", "Dispute on transaction"],
    buyer: ["Mgogoro kwenye muamala", "Dispute on transaction"],
  },
  cancelled: {
    tab: "deal",
    icon: XCircle,
    color: COLORS.night,
    seller: ["Muamala umeghairiwa", "Transaction cancelled"],
    buyer: ["Muamala umeghairiwa", "Transaction cancelled"],
  },
  expired: {
    tab: "deal",
    icon: Clock,
    color: COLORS.night,
    seller: ["Muda wa muamala umeisha", "Transaction expired"],
    buyer: ["Muda wa muamala umeisha", "Transaction expired"],
  },
};

// Backend haina status "decided_accept" wala "awaiting_confirmation":
// zote mbili ni READY_FOR_FINAL_PAYMENT. Tunazitofautisha kwa uwepo wa
// ushahidi wa malipo ya mwisho (has_final_payment_proof).
function lifecycleKey(tx) {
  if (tx.status === "ready_for_final_payment") {
    return tx.hasFinalPaymentProof ? "awaiting_confirmation" : "decided_accept";
  }
  return tx.status;
}

const isDev =
  typeof import.meta !== "undefined" && !!import.meta.env?.DEV;

// ============================================================
// MAIN HOOK
// ============================================================
export function useActivityEvents(side = "seller", onNavigate = () => {}) {
  const { lang } = useLanguage();
  const { user } = useAuth();
  const currentUserId = user?.id ?? null;
  const t = (sw, en) => (lang === "sw" ? sw : en);

  const myListings = useMyListings();
  const allListings = usePublicListings();
  const deals = useDeals(currentUserId);
  // Hook moja; tunagawanya kwa `origin` (finance vs transactions).
  const allTransactions = useTransactions();
  const savedIds = useSavedIds();
  const savedSnapshots = useSavedSnapshots();

  return useMemo(() => {
    const events = [];
    const feeRows = allTransactions.filter((tx) => tx.origin !== "transactions");
    const lifecycleRows = allTransactions.filter(
      (tx) => tx.origin === "transactions"
    );

    // Id isipojulikana (ya mtumiaji au ya muamala) → onyesha event.
    const isMine = (txUserId) =>
      currentUserId == null ||
      txUserId == null ||
      String(txUserId) === String(currentUserId);

    // ── Listing boosts (muuzaji) ──────────────────────────────
    // Tarehe = ya KUANZA boost (si ya kuisha). Isipokuwepo, event inarukwa.
    // Malipo ya boost yanaonekana hata hivyo kama ada.
    if (side === "seller") {
      const now = Date.now();
      myListings.forEach((l) => {
        const expiry = l.boostExpiresAt || l.boostedUntil;
        const start = l.boostStartedAt || l.boostedAt || l.boostStartAt;
        if (!expiry || new Date(expiry).getTime() <= now) return; // si active
        if (!start) return;
        events.push({
          id: `listing_boosted_${l.id}`,
          type: "listing",
          icon: Rocket,
          color: COLORS.gold,
          title: t(
            `Listing "${l.title}" imeboostiwa`,
            `Listing "${l.title}" was boosted`
          ),
          at: start,
          onClick: () => onNavigate("listings"),
        });
      });
    }

    // ── Saved (mnunuzi) ───────────────────────────────────────
    // Inatumia snapshot ya saved; haitegemei listing kuwa bado public.
    if (side === "buyer") {
      savedIds.forEach((id) => {
        const snap = savedSnapshots?.[id];
        const savedAt = snap?.savedAt;
        const name =
          snap?.title ||
          snap?.name ||
          allListings.find((l) => l.id === id)?.title;
        if (!name || !savedAt) return;
        events.push({
          id: `saved_${id}`,
          type: "saved",
          icon: Heart,
          color: COLORS.rust,
          title: t(`Umehifadhi "${name}"`, `You saved "${name}"`),
          at: savedAt,
          onClick: () => onNavigate("saved"),
        });
      });
    }

    // ── Lifecycle ya muamala (transactionsApi.mine pekee) ─────
    lifecycleRows.forEach((tx) => {
      const meta = LIFECYCLE[lifecycleKey(tx)];
      if (!meta) return; // pending, failed, n.k. hazitoi event

      // Muuzaji aone upande wa muuzaji, mnunuzi wa mnunuzi.
      const roleId = side === "seller" ? tx.sellerId : tx.buyerId;
      if (!isMine(roleId)) return;

      const [sw, en] = side === "seller" ? meta.seller : meta.buyer;
      const name = tx.listingTitle || tx.property;
      const at =
        lifecycleKey(tx) === "completed"
          ? tx.confirmedAt || tx.updatedAt
          : tx.updatedAt;

      events.push({
        id: `tx_${tx.id}_${lifecycleKey(tx)}`,
        type: meta.tab,
        icon: meta.icon,
        color: meta.color,
        title: t(
          name ? `${sw} — "${name}"` : sw,
          name ? `${en} — "${name}"` : en
        ),
        at,
        onClick: () => onNavigate("transactions"),
      });
    });

    // ── DEALS ─────────────────────────────────────────────────
    deals.forEach((d) => {
      const isCompleted = d.status === "completed";
      const isDisputed = d.status === "disputed";
      const isCancelled = d.status === "cancelled";
      const hasRecentMessages =
        d.messages?.length > 0 &&
        d.updatedAt &&
        new Date(d.updatedAt).getTime() >
          Date.now() - 30 * 24 * 60 * 60 * 1000; // siku 30

      if (!isCompleted && !isDisputed && !isCancelled && !hasRecentMessages) {
        return;
      }

      let icon = MessagesSquare;
      let color = COLORS.rust;
      let titleSw = "";
      let titleEn = "";
      let at = d.updatedAt;

      if (isCompleted) {
        icon = Wallet;
        color = COLORS.green;
        titleSw = `Deal imekamilika — "${d.listingTitle}"`;
        titleEn = `Deal completed — "${d.listingTitle}"`;
        at = d.agreedAt || d.updatedAt;
      } else if (isDisputed) {
        icon = AlertTriangle;
        color = COLORS.rust;
        titleSw = `Mgogoro kwenye deal — "${d.listingTitle}"`;
        titleEn = `Dispute in deal — "${d.listingTitle}"`;
      } else if (isCancelled) {
        icon = XCircle;
        color = COLORS.night;
        titleSw = `Deal imeghairiwa — "${d.listingTitle}"`;
        titleEn = `Deal cancelled — "${d.listingTitle}"`;
      } else {
        titleSw =
          side === "seller"
            ? `Ujumbe mpya kutoka kwa mnunuzi — "${d.listingTitle}"`
            : `Ujumbe mpya kutoka kwa muuzaji — "${d.listingTitle}"`;
        titleEn =
          side === "seller"
            ? `New message from buyer — "${d.listingTitle}"`
            : `New message from seller — "${d.listingTitle}"`;
      }

      events.push({
        id: `deal_${d.id}_${d.status}`,
        type: "deal",
        icon,
        color,
        title: t(titleSw, titleEn),
        at,
        onClick: () => onNavigate("deals"),
      });
    });

    // ── ADA (finance pekee, status completed) ─────────────────
    feeRows
      .filter((tx) => tx.status === "completed")
      .forEach((tx) => {
        const name = tx.property || tx.title;
        const q = name ? ` — "${name}"` : "";

        if (tx.type === "bundle_purchase") {
          const meta = getBundleIcon(tx);
          const credits =
            tx.credits && typeof tx.credits === "object" ? tx.credits : {};
          const creditsList = Object.entries(credits)
            .filter(([, v]) => Number(v) > 0)
            .map(([k, v]) => `${v}× ${k}`)
            .join(", ");
          const label =
            creditsList || `"${tx.bundleName || tx.title || "Bundle"}"`;
          events.push({
            id: `bundle_${tx.id}`,
            type: "payment",
            icon: meta.icon,
            color: meta.color,
            title: t(
              `Umenunua kifurushi — ${label}`,
              `You bought a bundle — ${label}`
            ),
            at: tx.at,
            onClick: () => onNavigate("bundles"),
          });
          return;
        }

        const FEE = {
          listing_fee: [PlusCircle, COLORS.gold, "ada ya kuchapisha", "listing fee"],
          boost: [Rocket, COLORS.gold, "ada ya boost", "boost fee"],
          reservation: [CreditCard, COLORS.green, "Reservation Fee", "Reservation Fee"],
          leading: [TrendingUp, "#0062FD", "ada ya leading", "leading fee"],
          advertisement: [Megaphone, COLORS.rust, "ada ya matangazo", "advertisement fee"],
          success_fee: [Wallet, COLORS.green, "ada ya mafanikio", "success fee"],
        }[tx.type];
        if (!FEE) return;
        const [icon, color, sw, en] = FEE;

        events.push({
          id: `fee_${tx.type}_${tx.id}`,
          type: "payment",
          icon,
          color,
          title: t(`Umefuta ${sw}${q}`, `You paid ${en}${q}`),
          at: tx.at, // paid_at → created_at → updated_at (kwenye normalizer)
          onClick: () => onNavigate("transactions"),
        });
      });

    // ── Events zisizo na tarehe hazionyeshwi (zinaandikwa DEV) ──
    const dated = events.filter((e) => {
      if (e.at) return true;
      if (isDev) console.warn("[RecentActivity] event bila tarehe:", e.id);
      return false;
    });

    return dated.sort((a, b) => new Date(b.at) - new Date(a.at));
  }, [
    side,
    myListings,
    allListings,
    savedIds,
    savedSnapshots,
    deals,
    allTransactions,
    lang,
    onNavigate,
    currentUserId,
  ]);
}
