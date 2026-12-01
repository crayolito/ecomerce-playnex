"use client";

import { useState } from "react";
import type { SupportChannel } from "../../../../data/support.types";
import { toast } from "@/components/toast";
import { ChatComingSoonModal } from "./chat-coming-soon-modal";
import { SupportChannelCard } from "./support-channel-card";

type SupportChannelsSectionProps = {
  channels: SupportChannel[];
};

export function SupportChannelsSection({
  channels,
}: SupportChannelsSectionProps) {
  const [isChatOpen, setIsChatOpen] = useState(false);

  function handleOpenChat() {
    // Mock: sin proveedor de chat. Toast + modal de “próximamente”.
    toast.info("Chat en vivo — próximamente");
    setIsChatOpen(true);
  }

  return (
    <section
      aria-label="Canales de contacto"
      className="mx-auto w-full max-w-6xl px-4 pb-8 sm:px-6"
    >
      {/* 2 cols desde sm, 1 en móvil — sin hueco para una 3.ª card */}
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        {channels.map((channel) =>
          channel.variant === "external-link" ? (
            <SupportChannelCard
              key={channel.id}
              variant="external-link"
              icon={channel.icon}
              tag={channel.tag}
              title={channel.title}
              description={channel.description}
              buttonLabel={channel.buttonLabel}
              href={channel.href}
            />
          ) : (
            <SupportChannelCard
              key={channel.id}
              variant="action"
              icon={channel.icon}
              tag={channel.tag}
              title={channel.title}
              description={channel.description}
              buttonLabel={channel.buttonLabel}
              onAction={handleOpenChat}
            />
          ),
        )}
      </div>

      <ChatComingSoonModal
        open={isChatOpen}
        onClose={() => setIsChatOpen(false)}
      />
    </section>
  );
}
