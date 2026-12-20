import type { SupportChannelIconId } from "../../../../data/support.types";
import { ExternalLinkIcon } from "@/components/ui/icons";

type SupportChannelIconProps = {
  id: SupportChannelIconId;
  className?: string;
};

/** Íconos de canales desde el set único de la tienda (stroke 1.75). */
export function SupportChannelIcon({
  id,
  className,
}: SupportChannelIconProps) {
  if (id === "mail") return <ExternalLinkIcon size={24} className={className} />;
  return <ExternalLinkIcon size={24} className={className} />;
}
