import Link from "next/link";
import type { ReactNode } from "react";
import type { SupportContact } from "../data/settings";
import { buildSupportChannels } from "../../support/lib/support-channels";

/**
 * Bloque “Soporte” de `/pedido/[token]` (§5.2): email y/o WhatsApp solo desde
 * `delivery.support` (`store_settings`). `NULL` oculta; si ambos faltan, aviso.
 */
export function OrderSupportSection({
  support,
  hasSession,
  guestPanel,
}: {
  support: SupportContact;
  hasSession: boolean;
  guestPanel?: ReactNode;
}) {
  const { whatsappHref, emailHref } = buildSupportChannels(support);
  const hasChannels = Boolean(whatsappHref || emailHref);

  return (
    <section
      data-testid="pedido-soporte"
      aria-labelledby="pedido-soporte-heading"
      className="flex flex-col gap-4"
    >
      <h2
        id="pedido-soporte-heading"
        className="text-lg font-semibold text-text sm:text-xl"
      >
        Soporte
      </h2>

      <div className="rounded-xl border border-surface bg-bg px-4 py-3 text-sm">
        {hasChannels ? (
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted">
            {emailHref ? (
              <a className="underline" href={emailHref}>
                {support.email}
              </a>
            ) : null}
            {whatsappHref ? (
              <a
                className="underline"
                href={whatsappHref}
                rel="noopener noreferrer"
                target="_blank"
              >
                WhatsApp
              </a>
            ) : null}
          </p>
        ) : (
          <p className="text-muted">El canal de soporte no está configurado todavía.</p>
        )}
      </div>

      {hasSession ? (
        <Link
          href="/cuenta/soporte-garantias"
          data-testid="pedido-soporte-link-cuenta"
          className="inline-flex min-h-11 items-center text-sm font-medium text-action-text underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
        >
          Ver mis solicitudes
        </Link>
      ) : (
        guestPanel
      )}
    </section>
  );
}
