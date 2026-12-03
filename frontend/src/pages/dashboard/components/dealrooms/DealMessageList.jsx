// ============================================================
// DealMessageList.jsx
//
// FIX KAMILI: `mine` inahesabiwa kwa njia NNE:
//   1. m.sender === "me"
//   2. m.senderId === currentUserId
//   3. m.sender === effectiveSide (buyer/seller)
//   4. senderId === deal.buyerId/sellerId kulingana na effectiveSide
//
// effectiveSide inahesabiwa kutoka deal.side AU kutoka
// deal.buyerId/sellerId — ili kufanya kazi hata kama deal.side
// ni null (deals zilizohifadhiwa kabla ya fix).
// ============================================================
import React from "react";
import { COLORS } from "../shared";
import MessageMeta from "./MessageMeta.jsx";
import OfferBubble from "./OfferBubble.jsx";
import TypingIndicator from "./TypingIndicator.jsx";
import { formatDayLabel, getMessageText, isSameDay } from "./messageHelpers.js";

export default function DealMessageList({
  acceptedAnchorExists,
  acceptedAnchorId,
  acceptedNotice,
  deal,
  lang,
  onRetryMessage,
  typing,
  user,
}) {
  const currentUserId = user?.id ?? null;

  // effectiveSide: kutoka deal.side AU kutoka buyerId/sellerId
  let effectiveSide = deal?.side ?? null;
  if (!effectiveSide && currentUserId != null) {
    if (
      deal?.buyerId != null &&
      String(deal.buyerId) === String(currentUserId)
    ) {
      effectiveSide = "buyer";
    } else if (
      deal?.sellerId != null &&
      String(deal.sellerId) === String(currentUserId)
    ) {
      effectiveSide = "seller";
    }
  }

  return (
    <>
      <div
        className="flex-1 overflow-y-auto p-3 sm:p-4 flex flex-col gap-2.5"
        style={{ background: COLORS.sand }}
      >
        {deal.messages.map((m, idx) => {
          const text = getMessageText(m, lang);
          const prevMsg = idx > 0 ? deal.messages[idx - 1] : null;
          const showDaySeparator =
            !!m.at && (!prevMsg || !isSameDay(prevMsg.at, m.at));

          const senderId =
            m.sender_id ?? m.senderId ?? m.user_id ?? m.userId ?? null;

          const mine =
            m.sender === "me" ||
            (currentUserId != null &&
              senderId != null &&
              String(senderId) === String(currentUserId)) ||
            (effectiveSide != null && m.sender === effectiveSide) ||
            (effectiveSide === "buyer" &&
              deal?.buyerId != null &&
              senderId != null &&
              String(senderId) === String(deal.buyerId)) ||
            (effectiveSide === "seller" &&
              deal?.sellerId != null &&
              senderId != null &&
              String(senderId) === String(deal.sellerId));

          const isAdminMessage =
            m.sender === "admin" || m.kind === "ADMIN";
          const isSystemMessage =
            m.sender === "system" || m.kind === "SYSTEM";

          const bubble = isSystemMessage ? (
            <div key={m.id} className="flex justify-center my-1">
              <div className="border border-[color:rgb(var(--c-hairline))] bg-card text-primary rounded-xl px-3.5 py-2 max-w-[90%] text-body-sm text-center font-medium">
                {text}
              </div>
            </div>
          ) : isAdminMessage ? (
            <div key={m.id} className="flex justify-center my-1">
              <div className="border border-[color:rgb(var(--c-hairline))] bg-card text-primary rounded-xl px-3.5 py-2 max-w-[90%] text-body-sm text-center font-medium">
                <span style={{ color: COLORS.rust }} className="font-bold">
                  SokoMkononi Admin:{" "}
                </span>
                {text}
              </div>
            </div>
          ) : (
            <div
              key={m.id}
              className={`flex ${mine ? "justify-end" : "justify-start"}`}
            >
              <div
                className={`flex flex-col max-w-[75%] ${
                  mine ? "items-end" : "items-start"
                }`}
              >
                {m.offerAmount ? (
                  <OfferBubble
                    amount={m.offerAmount}
                    mine={mine}
                    lang={lang}
                  />
                ) : (
                  <div
                    style={{
                      background: mine ? COLORS.night : "rgb(var(--c-card))",
                      color: mine ? COLORS.sand : COLORS.night,
                      borderColor: COLORS.sandLine,
                      opacity: m.sendStatus === "sending" ? 0.7 : 1,
                    }}
                    className="border rounded-2xl px-4 py-2.5 text-sm break-words"
                  >
                    {m.imageUrl && (
                      <a
                        href={m.imageUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="block"
                      >
                        <img
                          src={m.imageUrl}
                          alt=""
                          className={`rounded-lg max-w-full max-h-64 object-cover ${
                            text ? "mb-2" : ""
                          }`}
                        />
                      </a>
                    )}
                    {text}
                  </div>
                )}
                <MessageMeta
                  m={m}
                  mine={mine}
                  lang={lang}
                  onRetry={(msgId) => onRetryMessage?.(deal.id, msgId)}
                />
              </div>
            </div>
          );

          return (
            <React.Fragment key={m.id}>
              {showDaySeparator && (
                <div className="flex justify-center my-1">
                  <span
                    style={{
                      background: "rgba(1,25,87,0.06)",
                      color: "rgba(1,25,87,0.55)",
                    }}
                    className="text-xs font-semibold px-2.5 py-0.5 rounded-full"
                  >
                    {formatDayLabel(m.at, lang)}
                  </span>
                </div>
              )}
              {bubble}
              {acceptedAnchorExists &&
                String(m.id) === String(acceptedAnchorId) &&
                acceptedNotice}
            </React.Fragment>
          );
        })}

        {!acceptedAnchorExists && acceptedNotice}

        <TypingIndicator
          active={!!typing?.is_typing}
          name={typing?.user_name}
        />
      </div>
    </>
  );
}