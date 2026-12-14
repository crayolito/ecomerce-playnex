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
          className="rounded-xl bg-surface p-6 text-center shadow-elevate-md"
        >
          <p className="text-sm font-medium text-text">
            Todavía no hay canales configurados.
          </p>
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
