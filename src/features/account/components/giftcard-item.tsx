"use client";

import { useState } from "react";
import type { AccountGiftcard } from "../../../../data/account.types";
import { giftcardEstadoLabel } from "../lib/account-labels";
import { formatAccountDate } from "../lib/format-account-date";
import { formatUsdFace } from "../lib/format-usd-face";
import { ACCOUNT_LINK_CLASS } from "../lib/account-ui";
import { AccountProductLogo } from "./account-product-logo";
import { StatusBadge } from "./status-badge";
import { BadgeCheckIcon, BadgeDotIcon } from "./status-badge-icons";

type GiftcardItemProps = {
  giftcard: AccountGiftcard;
};

export function GiftcardItem({ giftcard }: GiftcardItemProps) {
  const [revealed, setRevealed] = useState(false);
  const masked = "••••-••••-••••";

  return (
    <article
      data-testid="giftcard-item"
      data-giftcard-id={giftcard.id}
      className="elevate-interactive flex flex-col gap-4 rounded-2xl border border-surface bg-surface p-4 sm:flex-row sm:items-center sm:gap-5"
    >
      <AccountProductLogo src={giftcard.logoUrl} alt={giftcard.producto} size="sm" />

      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h2 className="min-w-0 break-words text-base font-semibold text-text">
            {giftcard.producto} — {formatUsdFace(giftcard.denominacionCentavos)}
          </h2>
          <StatusBadge
            label={giftcardEstadoLabel(giftcard.estado)}
            tone={giftcard.estado === "activa" ? "success" : "muted"}
            icon={
              giftcard.estado === "activa" ? (
                <BadgeDotIcon />
              ) : (
                <BadgeCheckIcon />
              )
            }
          />
        </div>

        <p className="text-sm text-muted">
          Compra{" "}
          <span className="text-text tabular-nums">
            {formatAccountDate(giftcard.fechaCompra)}
          </span>
        </p>

        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <p
            className="min-w-0 break-all font-mono text-sm tabular-nums text-text"
            aria-live="polite"
          >
            {revealed ? giftcard.codigo : masked}
          </p>
          <button
            type="button"
            className={`${ACCOUNT_LINK_CLASS} min-h-11 shrink-0 px-1`}
            aria-pressed={revealed}
            data-testid={`giftcard-reveal-${giftcard.id}`}
            onClick={() => setRevealed((current) => !current)}
          >
            {revealed ? "Ocultar" : "Ver código"}
          </button>
        </div>
      </div>
    </article>
  );
}
