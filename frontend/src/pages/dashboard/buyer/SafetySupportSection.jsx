// ============================================================
// SafetySupportSection.jsx — B.9 FINAL
// ============================================================

import React, { useState, useEffect, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Shield, Flag, MessageSquare, BookOpen, Phone, Mail,
  CheckCircle, ChevronDown, ChevronUp, Loader2, Send,
  Clock, Inbox, RotateCcw,
} from "lucide-react";
import { COLORS, timeAgo } from "../components/shared";
import { useLanguage } from "../../../context/LanguageContext.jsx";
import { api } from "../../../api/client.js";
import {
  useTickets,
  addTicketMessageAsync,
  hydrateTicketsFromApi,
  updateTicketStatusAsync,
  TICKET_CATEGORIES,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
} from "../../../config/ticketsStore.js";
import SlaCountdown from "../components/SlaCountdown.jsx";

// ============================================================
// Icon halisi ya WhatsApp (SVG, 24x24) — lucide haina brand icons
// ============================================================
function WhatsAppIcon({ size = 16, className = "" }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
    </svg>
  );
}

// ============================================================
// FAQ
// ============================================================
const BUYER_FAQ = [
  {
    q: { sw: "Je, SokoMkononi ni salama?", en: "Is SokoMkononi safe?" },
    a: {
      sw: "Ndio. Tuna mfumo wa uthibitishaji wa wauzaji na wanunuzi, pamoja na Deal Rooms zinazolindwa.",
      en: "Yes. We have a verification system for sellers and buyers, plus protected Deal Rooms.",
    },
  },
  {
    q: { sw: "Ninawezaje kuripoti tangazo la udanganyifu?", en: "How do I report a fraudulent listing?" },
    a: {
      sw: "Bofya 'Ripoti Tatizo' hapa chini, kisha chagua Tangazo na eleza tatizo. Timu yetu itachukua hatua ndani ya saa 24.",
      en: "Click 'Report an Issue' below, select Listing, and describe the issue. Our team will act within 24 hours.",
    },
  },
  {
    q: { sw: "Ninawezaje kuwasiliana na muuzaji?", en: "How do I contact a seller?" },
    a: {
      sw: "Tumia Deal Room ndani ya jukwaa. Usitoe namba yako ya simu kwa mtu usiyemjua.",
      en: "Use the Deal Room inside the platform. Never share your phone number with strangers.",
    },
  },
  {
    q: { sw: "Nifanye nini nikikutana na muuzaji?", en: "What should I do when meeting a seller?" },
    a: {
      sw: "Kutana sehemu za wazi, wakati wa mchana, na uende na mtu mwingine. Usilipe kabla ya kuona mali.",
      en: "Meet in public places, during daylight, and bring someone with you. Never pay before viewing the property.",
    },
  },
];

const SELLER_FAQ = [
  {
    q: { sw: "Ninawezaje kulinda tangazo langu dhidi ya wanunuzi wa uongo?", en: "How do I protect my listing from fake buyers?" },
    a: {
      sw: "Thibitisha akaunti yako, tumia Deal Room kwa mazungumzo yote, na usikubali malipo nje ya jukwaa. Wanunuzi wa uongo mara nyingi wanakataa kutumia Deal Room.",
      en: "Verify your account, use the Deal Room for all conversations, and never accept payments outside the platform. Fake buyers often refuse to use the Deal Room.",
    },
  },
  {
    q: { sw: "Nifanye nini mnunuzi akinipa malipo ya uongo?", en: "What should I do if a buyer gives me a fake payment?" },
    a: {
      sw: "Ripoti mara moja kupitia 'Ripoti Mnunuzi' hapa chini. Usikabidhi mali hadi malipo yathibitishwe. Hifadhi screenshot zote za mazungumzo.",
      en: "Report immediately via 'Report a Buyer' below. Do not hand over the property until payment is confirmed. Keep all screenshots of the conversation.",
    },
  },
  {
    q: { sw: "Ninawezaje kuepuka mashtaka ya udanganyifu?", en: "How do I avoid fraud accusations?" },
    a: {
      sw: "Weka picha za kweli, eleza hali halisi ya mali, na usikubali malipo ya nje. Onyesha hati zote ikiwa mnunuzi anaomba.",
      en: "Use real photos, describe the property accurately, and never accept off-platform payments. Show all documents if the buyer asks.",
    },
  },
  {
    q: { sw: "Je, ni salama kukutana na mnunuzi peke yangu?", en: "Is it safe to meet a buyer alone?" },
    a: {
      sw: "Hapana. Kutana sehemu za wazi, wakati wa mchana, na uende na mtu mwingine. Mwambie mtu unayemwamini unakoenda.",
      en: "No. Meet in public places, during daylight, and bring someone with you. Tell someone you trust where you are going.",
    },
  },
];

const BUYER_TIPS = [
  { sw: "Thibitisha akaunti ya muuzaji kabla ya kuendelea.", en: "Verify the seller's account before proceeding." },
  { sw: "Kutana sehemu za wazi, wakati wa mchana.", en: "Meet in public places, during daylight." },
  { sw: "Usilipe kabla ya kuona mali na hati zake.", en: "Never pay before viewing the property and its documents." },
  { sw: "Tumia Deal Room yetu — mazungumzo yote yanahifadhiwa.", en: "Use our Deal Room — all conversations are recorded." },
  { sw: "Kuwa makini na bei ndogo kupita kiasi au muuzaji anayekuharakisha.", en: "Be careful with prices that look too low or a seller who rushes you." },
];

const SELLER_TIPS = [
  { sw: "Thibitisha akaunti yako ili kupata wanunuzi wa kuaminika.", en: "Verify your account to attract trusted buyers." },
  { sw: "Tumia Deal Room kwa mazungumzo yote — usihamie WhatsApp haraka.", en: "Use the Deal Room for all conversations — don't move to WhatsApp too quickly." },
  { sw: "Usikabidhi mali hadi malipo yathibitishwe rasmi.", en: "Never hand over the property until payment is officially confirmed." },
  { sw: "Ripoti mnunuzi yeyote anayekataa kutumia jukwaa au kutoa malipo ya nje.", en: "Report any buyer who refuses to use the platform or offers off-platform payments." },
  { sw: "Usitume pesa kwa mnunuzi kwa sababu yoyote ('kurudishiwa', 'ada ya usafiri').", en: "Never send money to a buyer for any reason ('refunds', 'transport fees')." },
];

// ============================================================
// COLOR MAP
// ============================================================
const COLOR_MAP = {
  gray: { bg: "rgba(1,25,87,0.08)", fg: COLORS.night },
  gold: { bg: "rgba(254,164,6,0.16)", fg: COLORS.goldText },
  rust: { bg: "rgba(193,80,46,0.12)", fg: COLORS.rust },
  green: { bg: "rgba(47,109,79,0.12)", fg: COLORS.green },
  blue: { bg: "rgba(0,98,253,0.12)", fg: COLORS.royal },
  night: { bg: "rgba(1,25,87,0.08)", fg: COLORS.night },
};

// ============================================================
// TICKET CARD
// ============================================================
function MyTicketCard({ ticket, lang, defaultExpanded = false, onRefresh }) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [replyText, setReplyText] = useState("");
  const [sending, setSending] = useState(false);
  const [reopening, setReopening] = useState(false);
  const [error, setError] = useState("");

  const t = (sw, en) => (lang === "sw" ? sw : en);

  useEffect(() => {
    if (defaultExpanded) setExpanded(true);
  }, [defaultExpanded]);

  const category = TICKET_CATEGORIES.find((c) => c.key === ticket.category);
  const priority = TICKET_PRIORITIES.find((p) => p.key === ticket.priority);
  const status = TICKET_STATUSES.find((s) => s.key === ticket.status);

  const catColors = COLOR_MAP[category?.color] || COLOR_MAP.night;
  const statusColors = COLOR_MAP[status?.color] || COLOR_MAP.rust;

  const handleSendReply = async () => {
    if (!replyText.trim() || sending) return;
    if (ticket.status === "closed") {
      setError(
        t(
          "Ticket imefungwa. Fungua tena kwanza.",
          "Ticket is closed. Reopen first."
        )
      );
      return;
    }

    setSending(true);
    setError("");

    const res = await addTicketMessageAsync(ticket.id, {
      text: replyText.trim(),
    });

    setSending(false);

    if (res.ok) {
      setReplyText("");
    } else {
      setError(
        res.error?.message ||
          t("Imeshindwa kutuma jibu.", "Failed to send reply.")
      );
    }
  };

  // Reopen
  const handleReopen = async () => {
    if (reopening) return;
    setReopening(true);
    setError("");
    try {
      const res = await updateTicketStatusAsync(ticket.id, "open");
      if (!res?.ok) {
        throw new Error(
          res?.error?.message ||
            t("Imeshindwa kufungua ticket.", "Failed to reopen ticket.")
        );
      }
      await hydrateTicketsFromApi();
      onRefresh?.();
    } catch (err) {
      setError(
        err?.message ||
          t("Imeshindwa kufungua ticket.", "Failed to reopen ticket.")
      );
    } finally {
      setReopening(false);
    }
  };

  const isClosed = ticket.status === "closed";

  return (
    <div
      id={`ticket-${ticket.id}`}
      style={{ borderColor: COLORS.sandLine, background: "rgb(var(--c-card))" }}
      className="rounded-xl border overflow-hidden w-full"
    >
      <div className="p-3 sm:p-4 w-full">
        <div className="flex items-start gap-2 sm:gap-3 w-full">
          <div
            style={{ background: catColors.bg }}
            className="w-9 h-9 sm:w-10 sm:h-10 rounded-lg flex items-center justify-center shrink-0"
          >
            <MessageSquare size={16} color={catColors.fg} />
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap mb-1">
              <span className="text-xs font-bold text-muted">
                {ticket.code || ticket.id}
              </span>
              <span
                style={{ background: catColors.bg, color: catColors.fg }}
                className="text-xs font-bold px-2 py-0.5 rounded-full"
              >
                {category?.label?.[lang] || ticket.category}
              </span>
              <span
                style={{ background: statusColors.bg, color: statusColors.fg }}
                className="text-xs font-bold px-2 py-0.5 rounded-full"
              >
                {status?.label?.[lang] || ticket.status}
              </span>
            </div>

            <p className="text-sm font-semibold text-primary truncate">
              {ticket.subject}
            </p>

            <div className="flex items-center gap-2 mt-1 text-xs text-secondary flex-wrap">
              <span className="flex items-center gap-1">
                <Clock size={12} />
                {timeAgo(ticket.updatedAt || ticket.createdAt, lang)}
              </span>
              {ticket.messages?.length > 0 && (
                <>
                  <span className="text-muted">•</span>
                  <span>
                    {ticket.messages.length}{" "}
                    {ticket.messages.length === 1
                      ? t("ujumbe", "message")
                      : t("ujumbe", "messages")}
                  </span>
                </>
              )}
              {/* SLA Countdown */}
              <SlaCountdown
                deadline={ticket.slaDeadline}
                status={ticket.status}
                overdue={ticket.slaOverdue}
                lang={lang}
              />
            </div>
          </div>

          <button
            onClick={() => setExpanded((v) => !v)}
            className="p-1.5 text-muted hover:text-secondary shrink-0"
          >
            {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>
        </div>
      </div>

      {expanded && (
        <div
          style={{ borderColor: COLORS.sandLine, background: COLORS.sand }}
          className="border-t p-3 sm:p-4 flex flex-col gap-3 w-full"
        >
          {error && (
            <div
              style={{ background: "rgba(193,80,46,0.1)", color: COLORS.rust }}
              className="text-xs font-semibold px-3 py-2 rounded-lg"
            >
              {error}
            </div>
          )}

          <div>
            <p className="text-xs font-semibold text-secondary uppercase mb-2">
              {t("Mazungumzo", "Conversation")}
            </p>
            <div className="flex flex-col gap-2 max-h-72 overflow-y-auto pr-1">
              {(!ticket.messages || ticket.messages.length === 0) && (
                <p className="text-xs text-muted text-center py-3">
                  {t(
                    "Hakuna ujumbe bado. Subiri majibu ya timu yetu.",
                    "No messages yet. Wait for our team's reply."
                  )}
                </p>
              )}
              {ticket.messages?.map((msg) => {
                const isAdmin = msg.from === "admin";
                return (
                  <div
                    key={msg.id}
                    className={`flex ${isAdmin ? "justify-start" : "justify-end"}`}
                  >
                    <div
                      style={{
                        background: isAdmin ? "white" : COLORS.night,
                        color: isAdmin ? COLORS.night : COLORS.sand,
                        borderColor: COLORS.sandLine,
                      }}
                      className="border rounded-2xl px-3 py-2 max-w-[85%] text-xs"
                    >
                      <p
                        className="font-semibold mb-0.5 text-xs uppercase"
                        style={{
                          color: isAdmin ? COLORS.rust : "rgba(244,247,252,0.6)",
                        }}
                      >
                        {isAdmin
                          ? t("SokoMkononi Support", "SokoMkononi Support")
                          : t("Wewe", "You")}
                      </p>
                      <p className="leading-relaxed break-words">{msg.text}</p>
                      <p
                        className="text-xs mt-1"
                        style={{
                          color: isAdmin
                            ? "var(--text-muted)"
                            : "rgba(244,247,252,0.5)",
                        }}
                      >
                        {timeAgo(msg.at, lang)}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Reply (kama haijafungwa) */}
          {!isClosed && (
            <div className="flex items-center gap-2">
              <input
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                onKeyDown={(e) =>
                  e.key === "Enter" && !sending && handleSendReply()
                }
                placeholder={t("Andika jibu...", "Type a reply...")}
                disabled={sending}
                style={{ borderColor: COLORS.sandLine }}
                className="flex-1 rounded-full border px-3 py-2 text-xs outline-none bg-card disabled:opacity-50"
              />
              <button
                onClick={handleSendReply}
                disabled={!replyText.trim() || sending}
                style={{
                  background:
                    replyText.trim() && !sending ? COLORS.gold : COLORS.sandLine,
                  color:
                    replyText.trim() && !sending
                      ? COLORS.night
                      : "var(--text-muted)",
                }}
                className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 disabled:cursor-not-allowed"
              >
                {sending ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <Send size={14} />
                )}
              </button>
            </div>
          )}

          {/* Reopen (kama imefungwa) */}
          {isClosed && (
            <div className="flex flex-col items-center gap-2">
              <p className="text-xs text-muted text-center">
                {t(
                  "Ticket hii imefungwa. Kama unahitaji msaada zaidi, fungua tena.",
                  "This ticket is closed. If you need more help, reopen it."
                )}
              </p>
              <button
                onClick={handleReopen}
                disabled={reopening}
                className="inline-flex items-center gap-1.5 text-xs font-semibold px-4 py-2 rounded-lg border disabled:opacity-50"
                style={{
                  borderColor: COLORS.rust,
                  color: COLORS.rust,
                  background: "rgb(var(--c-card))",
                }}
              >
                {reopening ? (
                  <Loader2 size={12} className="animate-spin" />
                ) : (
                  <RotateCcw size={12} />
                )}
                {t("Fungua Tena", "Reopen Ticket")}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ============================================================
// MAIN COMPONENT
// ============================================================
export default function SafetySupportSection({ side = "buyer" }) {
  const { lang } = useLanguage();
  const tickets = useTickets();
  const [searchParams] = useSearchParams();

  const ticketIdParam = searchParams.get("ticket");
  const focusedTicketId = ticketIdParam ? Number(ticketIdParam) : null;

  const isSeller = side === "seller";
  const FAQ_ITEMS = isSeller ? SELLER_FAQ : BUYER_FAQ;
  const SAFETY_TIPS = isSeller ? SELLER_TIPS : BUYER_TIPS;

  const [showReportForm, setShowReportForm] = useState(false);
  const [reportType, setReportType] = useState(isSeller ? "buyer" : "listing");
  const [reportSubject, setReportSubject] = useState("");
  const [reportDetails, setReportDetails] = useState("");
  const [reportSent, setReportSent] = useState(false);
  const [openFaq, setOpenFaq] = useState(null);
  const [sendingReport, setSendingReport] = useState(false);
  const [reportError, setReportError] = useState("");

  const t = (sw, en) => (lang === "sw" ? sw : en);

  // Hydrate tickets kwenye mount
  useEffect(() => {
    hydrateTicketsFromApi();
  }, []);

  // Scroll kwenda kwenye ticket iliyochaguliwa
  useEffect(() => {
    if (!focusedTicketId) return;
    const timer = setTimeout(() => {
      const el = document.getElementById(`ticket-${focusedTicketId}`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }, 600);
    return () => clearTimeout(timer);
  }, [focusedTicketId, tickets.length]);

  // Panga tickets — ile iliyochaguliwa iwe juu
  const sortedTickets = useMemo(() => {
    if (!focusedTicketId) return tickets;
    return [...tickets].sort((a, b) => {
      if (String(a.id) === String(focusedTicketId)) return -1;
      if (String(b.id) === String(focusedTicketId)) return 1;
      return new Date(b.updatedAt || b.createdAt) - new Date(a.updatedAt || a.createdAt);
    });
  }, [tickets, focusedTicketId]);

  const content = isSeller
    ? {
        headerTitle: t("Usalama & Msaada", "Safety & Support"),
        headerSubtitle: t(
          "Ripoti mnunuzi, soma vidokezo vya usalama wa muuzaji, au wasiliana nasi.",
          "Report a buyer, read seller safety tips, or contact us."
        ),
        tipsTitle: t("Vidokezo vya Usalama", "Safety Tips"),
        tipsSubtitle: t(
          "Fuata vidokezo hivi ili kulinda biashara yako.",
          "Follow these tips to protect your business."
        ),
        reportTitle: t("Ripoti Mnunuzi", "Report a Buyer"),
        reportSubtitle: t(
          "Mnunuzi anakukatisha tamaa, anakataa kutumia Deal Room, au ana tabia ya kutiliwa shaka?",
          "A buyer is giving you trouble, refusing to use the Deal Room, or acting suspiciously?"
        ),
        reportStartLabel: t("Anza Ripoti ya Mnunuzi", "Start Buyer Report"),
        reportDetailsPlaceholder: t(
          "Eleza tatizo la mnunuzi kwa ufupi (lazima)...",
          "Describe the buyer's issue briefly (required)..."
        ),
        myReportsTitle: t("Ripoti Zangu za Wanunuzi", "My Buyer Reports"),
        myReportsSubtitle: t(
          "Fuatilia majibu ya timu yetu kwa ripoti zako za wanunuzi.",
          "Track our team's replies to your buyer reports."
        ),
        contactSubtitle: t(
          "Timu yetu ya wauzaji iko tayari kukusaidia.",
          "Our seller support team is ready to help."
        ),
        reportTypeOptions: [
          { key: "buyer", label: t("Mnunuzi", "Buyer") },
          { key: "listing", label: t("Tangazo", "Listing") },
          { key: "platform", label: t("Jukwaa", "Platform") },
        ],
        defaultCategory: (type) =>
          type === "buyer" ? "DISPUTE" : "LISTING",
        defaultSubject: (type) =>
          type === "buyer"
            ? t("Ripoti ya mnunuzi", "Buyer report")
            : type === "platform"
            ? t("Ripoti ya jukwaa", "Platform report")
            : t("Ripoti ya tangazo", "Listing report"),
      }
    : {
        headerTitle: t("Usalama & Msaada", "Safety & Support"),
        headerSubtitle: t(
          "Ripoti tatizo, soma vidokezo vya usalama, au wasiliana nasi.",
          "Report an issue, read safety tips, or contact us."
        ),
        tipsTitle: t("Vidokezo vya Usalama", "Safety Tips"),
        tipsSubtitle: t(
          "Fuata vidokezo hivi ili kulinda pesa zako.",
          "Follow these tips to protect your money."
        ),
        reportTitle: t("Ripoti Muuzaji", "Report a Seller"),
        reportSubtitle: t(
          "Unaona tangazo la udanganyifu au mtumiaji mwenye tabia ya kutiliwa shaka?",
          "See a fraudulent listing or suspicious user?"
        ),
        reportStartLabel: t("Anza Ripoti", "Start Report"),
        reportDetailsPlaceholder: t(
          "Eleza tatizo kwa ufupi (lazima)...",
          "Describe the issue briefly (required)..."
        ),
        myReportsTitle: t("Ripoti Zangu", "My Reports"),
        myReportsSubtitle: t(
          "Fuatilia majibu ya timu yetu kwa ripoti zako.",
          "Track our team's replies to your reports."
        ),
        contactSubtitle: t(
          "Timu yetu iko tayari kukusaidia.",
          "Our support team is ready to help."
        ),
        reportTypeOptions: [
          { key: "listing", label: t("Tangazo", "Listing") },
          { key: "user", label: t("Mtumiaji", "User") },
        ],
        defaultCategory: (type) =>
          type === "listing" ? "LISTING" : "DISPUTE",
        defaultSubject: (type) =>
          type === "listing"
            ? t("Ripoti ya tangazo", "Listing report")
            : t("Ripoti ya mtumiaji", "User report"),
      };

  const handleReportSubmit = async () => {
    if (!reportDetails.trim()) {
      setReportError(t("Tafadhali eleza tatizo.", "Please describe the issue."));
      return;
    }

    setSendingReport(true);
    setReportError("");

    try {
      const category =
        reportType === "listing" ? "LISTING"
        : reportType === "user" ? "DISPUTE"
        : "OTHER";
      const defaultSubject = content.defaultSubject(reportType);

      await api.post("/tickets/", {
        subject: reportSubject.trim() || defaultSubject,
        description: reportDetails.trim(),
        category,
        priority: "HIGH",
      });

      await hydrateTicketsFromApi();

      setReportSent(true);
      setReportSubject("");
      setReportDetails("");
      setTimeout(() => {
        setReportSent(false);
        setShowReportForm(false);
      }, 3000);
    } catch (err) {
      setReportError(
        err?.data?.detail ||
          err?.message ||
          t("Imeshindwa kutuma ripoti.", "Failed to submit report.")
      );
    } finally {
      setSendingReport(false);
    }
  };

  return (
    <div
      style={{ background: COLORS.sand, minHeight: "100%" }}
      className="w-full p-4 sm:p-6"
    >
      <div className="max-w-3xl mx-auto">
        {/* HEADER */}
        <div className="mb-6 text-center">
          <h1 className="h-title">{content.headerTitle}</h1>
          <p className="text-secondary text-body-sm mt-2 max-w-xl mx-auto">
            {content.headerSubtitle}
          </p>
        </div>

        {/* SAFETY TIPS */}
        <div
          style={{
            background: "rgba(47,109,79,0.08)",
            borderColor: COLORS.green,
            borderWidth: "2px",
          }}
          className="rounded-2xl border p-4 sm:p-5 mb-4"
        >
          <div className="flex flex-col items-center text-center gap-2 mb-4">
            <div
              style={{ background: COLORS.green }}
              className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
            >
              <Shield size={18} color="white" />
            </div>
            <div>
              <p style={{ color: COLORS.green }} className="h-card">
                {content.tipsTitle}
              </p>
              <p className="text-secondary text-body-sm mt-0.5">
                {content.tipsSubtitle}
              </p>
            </div>
          </div>

          <ul className="space-y-2 text-body-sm text-secondary max-w-md mx-auto">
            {SAFETY_TIPS.map((tip, i) => (
              <li key={i} className="flex items-start gap-2 text-left">
                <CheckCircle size={14} className="text-green-600 shrink-0 mt-0.5" />
                <span>{lang === "sw" ? tip.sw : tip.en}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* REPORT FORM */}
        <div
          style={{ borderColor: COLORS.sandLine, background: "rgb(var(--c-card))" }}
          className="rounded-2xl border p-4 sm:p-5 mb-4"
        >
          <div className="flex flex-col items-center text-center gap-2 mb-4">
            <div
              style={{ background: `${COLORS.rust}15` }}
              className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
            >
              <Flag size={18} color={COLORS.rust} />
            </div>
            <div>
              <p className="text-primary h-card">{content.reportTitle}</p>
              <p className="text-secondary text-body-sm mt-0.5 max-w-md mx-auto">
                {content.reportSubtitle}
              </p>
            </div>
          </div>

          {reportSent ? (
            <div
              style={{ background: "rgba(47,109,79,0.1)", color: COLORS.green }}
              className="flex items-center justify-center gap-2 text-body-sm font-semibold rounded-lg px-3 py-2.5 max-w-md mx-auto text-center"
            >
              <CheckCircle size={14} />
              {t(
                "Ripoti yako imetumwa. Timu yetu itachukua hatua ndani ya saa 24.",
                "Your report was sent. Our team will act within 24 hours."
              )}
            </div>
          ) : !showReportForm ? (
            <div className="flex justify-center">
              <button
                onClick={() => setShowReportForm(true)}
                style={{ background: COLORS.rust, color: "white" }}
                className="flex items-center gap-1.5 text-btn font-semibold px-4 py-2.5 rounded-lg"
              >
                <Flag size={14} />
                {content.reportStartLabel}
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-3 max-w-md mx-auto">
              {reportError && (
                <div
                  style={{ background: "rgba(193,80,46,0.1)", color: COLORS.rust }}
                  className="text-xs font-semibold px-3 py-2 rounded-lg"
                >
                  {reportError}
                </div>
              )}

              <div className="flex gap-2">
                {content.reportTypeOptions.map((opt) => (
                  <button
                    key={opt.key}
                    onClick={() => setReportType(opt.key)}
                    style={{
                      background:
                        reportType === opt.key ? COLORS.night : "transparent",
                      color:
                        reportType === opt.key ? COLORS.sand : COLORS.night,
                      borderColor: COLORS.sandLine,
                    }}
                    className="flex-1 text-btn font-semibold px-3 py-2 rounded-lg border"
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <input
                value={reportSubject}
                onChange={(e) => setReportSubject(e.target.value)}
                placeholder={t("Kichwa (hiari)...", "Subject (optional)...")}
                style={{ borderColor: COLORS.sandLine }}
                className="border rounded-lg px-3 py-2 text-sm outline-none bg-card"
              />

              <textarea
                value={reportDetails}
                onChange={(e) => setReportDetails(e.target.value)}
                placeholder={content.reportDetailsPlaceholder}
                rows={4}
                style={{ borderColor: COLORS.sandLine }}
                className="border rounded-lg px-3 py-2 text-sm outline-none resize-none bg-card"
              />

              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    setShowReportForm(false);
                    setReportDetails("");
                    setReportSubject("");
                    setReportError("");
                  }}
                  disabled={sendingReport}
                  style={{ borderColor: COLORS.sandLine }}
                  className="text-btn font-semibold px-3 py-2 rounded-lg border text-secondary disabled:opacity-50"
                >
                  {t("Ghairi", "Cancel")}
                </button>
                <button
                  onClick={handleReportSubmit}
                  disabled={!reportDetails.trim() || sendingReport}
                  style={{
                    background:
                      reportDetails.trim() && !sendingReport
                        ? COLORS.rust
                        : COLORS.sandLine,
                    color:
                      reportDetails.trim() && !sendingReport
                        ? "white"
                        : "rgba(1,25,87,0.4)",
                  }}
                  className="flex-1 flex items-center justify-center gap-2 text-btn font-semibold px-3 py-2 rounded-lg disabled:cursor-not-allowed"
                >
                  {sendingReport && <Loader2 size={14} className="animate-spin" />}
                  {t("Tuma Ripoti", "Submit Report")}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* MY REPORTS */}
        {tickets.length > 0 && (
          <div
            style={{ borderColor: COLORS.sandLine, background: "rgb(var(--c-card))" }}
            className="rounded-2xl border p-4 sm:p-5 mb-4"
          >
            <div className="flex flex-col items-center text-center gap-2 mb-4">
              <div
                style={{ background: `${COLORS.night}10` }}
                className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
              >
                <Inbox size={18} color={COLORS.night} />
              </div>
              <div>
                <p className="text-primary h-card">{content.myReportsTitle}</p>
                <p className="text-secondary text-body-sm mt-0.5 max-w-md mx-auto">
                  {content.myReportsSubtitle}
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-3">
              {sortedTickets.map((ticket) => (
                <MyTicketCard
                  key={ticket.id}
                  ticket={ticket}
                  lang={lang}
                  onRefresh={hydrateTicketsFromApi}
                  defaultExpanded={
                    focusedTicketId != null &&
                    String(ticket.id) === String(focusedTicketId)
                  }
                />
              ))}
            </div>
          </div>
        )}

        {/* FAQ */}
        <div
          style={{ borderColor: COLORS.sandLine, background: "rgb(var(--c-card))" }}
          className="rounded-2xl border p-4 sm:p-5 mb-4"
        >
          <div className="flex flex-col items-center text-center gap-2 mb-4">
            <div
              style={{ background: `${COLORS.gold}15` }}
              className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
            >
              <BookOpen size={18} color={COLORS.goldText} />
            </div>
            <div>
              <p className="text-primary h-card">
                {t("Maswali Yanayoulizwa Sana", "Frequently Asked Questions")}
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            {FAQ_ITEMS.map((item, i) => {
              const isOpen = openFaq === i;
              return (
                <div
                  key={i}
                  style={{ borderColor: COLORS.sandLine }}
                  className="border rounded-lg overflow-hidden"
                >
                  <button
                    onClick={() => setOpenFaq(isOpen ? null : i)}
                    className="w-full flex items-center justify-between gap-3 px-3 py-3 text-left hover:bg-page transition-colors"
                  >
                    <span className="text-primary h-card">
                      {item.q?.[lang] || item.q?.sw}
                    </span>
                    {isOpen ? (
                      <ChevronUp size={16} className="text-muted shrink-0" />
                    ) : (
                      <ChevronDown size={16} className="text-muted shrink-0" />
                    )}
                  </button>
                  {isOpen && (
                    <div
                      style={{ borderColor: COLORS.sandLine }}
                      className="px-3 py-3 border-t text-body-sm text-secondary leading-relaxed"
                    >
                      {item.a?.[lang] || item.a?.sw}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* CONTACT */}
        <div
          style={{ borderColor: COLORS.sandLine, background: "rgb(var(--c-card))" }}
          className="rounded-2xl border p-4 sm:p-5"
        >
          <div className="flex flex-col items-center text-center gap-2 mb-4">
            <div
              style={{ background: `${COLORS.night}10` }}
              className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
            >
              <MessageSquare size={18} color={COLORS.night} />
            </div>
            <div>
              <p className="text-primary h-card">
                {t("Wasiliana Nasi", "Contact Us")}
              </p>
              <p className="text-secondary text-body-sm mt-0.5">
                {content.contactSubtitle}
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-2 max-w-md mx-auto">
            <a
              href="mailto:support@sokomkononi.co.tz"
              className="flex items-center justify-center gap-3 px-3 py-2.5 rounded-lg hover:bg-page transition-colors"
            >
              <Mail size={16} className="text-muted" />
              <span className="text-body-sm text-secondary">
                support@sokomkononi.co.tz
              </span>
            </a>
            <div className="flex items-center justify-center gap-3 px-3 py-2.5 rounded-lg hover:bg-page transition-colors">
              <Phone size={16} className="text-muted" />
              <a
                href="tel:+255743895038"
                className="text-body-sm text-secondary hover:underline"
              >
                +255 743 895 038
              </a>
              <a
                href="https://wa.me/255743895038"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="WhatsApp"
                className="ml-1 flex h-7 w-7 items-center justify-center rounded-full bg-[#25D366] text-white transition-transform hover:scale-110"
              >
                <WhatsAppIcon size={16} />
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}