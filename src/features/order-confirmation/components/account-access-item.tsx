"use client";

import type { OrderConfirmationItem } from "../../../../data/order-confirmation.types";
import { AccountProductLogo } from "@/features/account/components/account-product-logo";
import { CredentialFields } from "./credential-fields";
import { ManualDeliveryPending } from "./manual-delivery-pending";
import { ChevronIcon } from "./order-confirmation-icons";

type AccountAccessItemProps = {
  item: OrderConfirmationItem;
  open: boolean;
  onToggle: () => void;
};

export function AccountAccessItem({
  item,
  open,
  onToggle,
}: AccountAccessItemProps) {
  const panelId = `access-panel-${item.id}`;
  const buttonId = `access-trigger-${item.id}`;

  return (
    <article
      data-testid={`account-access-item-${item.id}`}
      data-delivery={item.delivery}
      className="rounded-2xl border border-surface bg-surface shadow-elevate-sm transition-[box-shadow] duration-150 ease-out hover:shadow-elevate-md"
    >
      <button
        type="button"
        id={buttonId}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={onToggle}
        className={[
          "flex w-full items-center gap-3 px-4 py-3.5 text-left transition-[filter] duration-150 ease-out hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action sm:gap-4 sm:px-5",
          open ? "rounded-t-2xl" : "rounded-2xl",
        ].join(" ")}
      >
        <AccountProductLogo src={item.logoUrl} alt={item.productName} size="sm" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-text sm:text-base">
            {item.productName}
          </p>
          <p className="mt-0.5 truncate text-xs text-muted sm:text-sm">
            {item.accessTypeLabel}
          </p>
        </div>
        <ChevronIcon open={open} className="shrink-0 text-muted" />
      </button>

      {open ? (
        <div
          id={panelId}
          role="region"
          aria-labelledby={buttonId}
          className="border-t border-surface px-4 py-4 sm:px-5 motion-safe:animate-[pns-panel-in_180ms_ease-out]"
        >
          {item.delivery === "manual" || !item.credentials ? (
            <ManualDeliveryPending testId={`manual-pending-${item.id}`} />
          ) : (
            <CredentialFields
              fields={item.credentials}
              showTitle={false}
              testId={`credential-fields-${item.id}`}
            />
          )}
        </div>
      ) : null}
    </article>
  );
}
