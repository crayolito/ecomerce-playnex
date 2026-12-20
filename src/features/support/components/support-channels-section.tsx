import Link from "next/link";
import type { SupportChannel } from "../../../../data/support.types";
import { SupportChannelCard } from "./support-channel-card";

type SupportChannelsSectionProps = {
  channels: SupportChannel[];
};

export function SupportChannelsSection({
  channels,
}: SupportChannelsSectionProps) {
  if (channels.length === 0) {
    return (
      <section
        aria-label="Canales de contacto"
        className="mx-auto w-full max-w-6xl px-4 pb-8 sm:px-6"
      >
        <div
          data-testid="support-channels-empty"
          className="rounded-xl bg-surface p-6 text-center shadow-elevate-md sm:p-8"
        >
          <p className="text-base font-semibold text-text">
            Estamos habilitando los canales de atención
          </p>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted">
            Mientras terminamos de configurar WhatsApp y correo, puedes revisar
            tus pedidos o abrir un reclamo desde la orden correspondiente.
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <Link
              href="/cuenta/ordenes"
              className="inline-flex min-h-11 items-center justify-center rounded-lg bg-action px-4 text-sm font-semibold text-text hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
            >
              Ver mis órdenes
            </Link>
            <Link
              href="/catalogo"
              className="inline-flex min-h-11 items-center justify-center rounded-lg border border-surface px-4 text-sm font-medium text-text hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
            >
              Ir al catálogo
            </Link>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label="Canales de contacto"
      className="mx-auto w-full max-w-6xl px-4 pb-8 sm:px-6"
    >
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        {channels.map((channel) => (
          <SupportChannelCard
            key={channel.id}
            icon={channel.icon}
            tag={channel.tag}
            title={channel.title}
            description={channel.description}
            buttonLabel={channel.buttonLabel}
            href={channel.href}
          />
        ))}
      </div>
    </section>
  );
}
