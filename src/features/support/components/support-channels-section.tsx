import Link from "next/link";
import type { SupportChannel } from "../../../../data/support.types";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/surface";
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
        <Panel data-testid="support-channels-empty" className="text-center">
          <p className="text-h3 font-semibold text-text">
            Estamos habilitando los canales de atención
          </p>
          <p className="mx-auto mt-2 max-w-md text-base leading-relaxed text-muted">
            Mientras terminamos de configurar WhatsApp y correo, puedes revisar
            tus pedidos o abrir un reclamo desde la orden correspondiente.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            <Button href="/cuenta/ordenes" variant="primary">
              Ver mis órdenes
            </Button>
            <Button href="/catalogo" variant="outline">
              Ir al catálogo
            </Button>
          </div>
        </Panel>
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
