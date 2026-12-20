import Link from "next/link";
import type { SupportChannelIconId } from "../../../../data/support.types";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/surface";
import { SupportChannelIcon } from "./support-channel-icon";

type SupportChannelCardProps = {
  icon: SupportChannelIconId;
  tag: string;
  title: string;
  description: string;
  buttonLabel: string;
  href: string;
};

/** Canal de soporte real con CTA externo (solo canales de store_settings). */
export function SupportChannelCard(props: SupportChannelCardProps) {
  const { icon, tag, title, description, buttonLabel, href } = props;

  return (
    <Panel as="article" className="flex h-full flex-col gap-4">
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-h3 font-semibold tracking-tight text-text">
          {title}
        </h2>
        <span className="shrink-0 rounded-full bg-bg px-2.5 py-1 text-xs font-medium text-muted">
          {tag}
        </span>
      </div>
      <p className="max-w-prose flex-1 text-base leading-relaxed text-muted">
        {description}
      </p>
      <div className="mt-1 flex items-center gap-2">
        <SupportChannelIcon id={icon} className="shrink-0 text-muted" />
        <Button href={href} external variant="outline" size="md" className="flex-1">
          {buttonLabel}
        </Button>
      </div>
    </Panel>
  );
}
