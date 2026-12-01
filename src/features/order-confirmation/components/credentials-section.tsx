"use client";

import { useState } from "react";
import type { OrderConfirmationItem } from "../../../../data/order-confirmation.types";
import { AccountAccessItem } from "./account-access-item";
import { CredentialFields } from "./credential-fields";
import { ManualDeliveryPending } from "./manual-delivery-pending";

type CredentialsSectionProps = {
  items: OrderConfirmationItem[];
};

export function CredentialsSection({ items }: CredentialsSectionProps) {
  if (items.length === 1) {
    return <SingleItemCredentials item={items[0]} />;
  }

  return <MultiItemCredentials items={items} />;
}

function SingleItemCredentials({ item }: { item: OrderConfirmationItem }) {
  return (
    <section
      data-testid="credentials-section-single"
      aria-labelledby="credentials-heading"
      className="rounded-2xl border border-surface bg-surface p-4 shadow-elevate-md sm:p-6"
    >
      {item.delivery === "manual" || !item.credentials ? (
        <div className="flex flex-col gap-4">
          <h2
            id="credentials-heading"
            className="text-base font-semibold text-text sm:text-lg"
          >
            Credenciales entregadas
          </h2>
          <ManualDeliveryPending />
        </div>
      ) : (
        <CredentialFields
          fields={item.credentials}
          showTitle
          testId="credential-fields-single"
        />
      )}
    </section>
  );
}

function MultiItemCredentials({ items }: { items: OrderConfirmationItem[] }) {
  const firstAutomaticId =
    items.find((item) => item.delivery === "automatico")?.id ?? null;

  const [openIds, setOpenIds] = useState<Set<string>>(() => {
    const initial = new Set<string>();
    if (firstAutomaticId) initial.add(firstAutomaticId);
    return initial;
  });

  function toggle(id: string) {
    setOpenIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <section
      data-testid="credentials-section-multi"
      aria-labelledby="credentials-heading"
      className="flex flex-col gap-3"
    >
      <h2
        id="credentials-heading"
        className="text-base font-semibold text-text sm:text-lg"
      >
        Accesos de tu pedido
      </h2>
      <ul className="flex flex-col gap-3">
        {items.map((item) => (
          <li key={item.id}>
            <AccountAccessItem
              item={item}
              open={openIds.has(item.id)}
              onToggle={() => toggle(item.id)}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
