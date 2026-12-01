import type { SupportChannelIconId } from "../../../../data/support.types";

type SupportChannelIconProps = {
  id: SupportChannelIconId;
  className?: string;
};

const strokeProps = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.75,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

/** Íconos SVG inline de un solo stroke — mismo oficio que CategoryIcon. */
export function SupportChannelIcon({
  id,
  className,
}: SupportChannelIconProps) {
  const common = {
    className,
    viewBox: "0 0 24 24",
    width: 24,
    height: 24,
    "aria-hidden": true as const,
  };

  switch (id) {
    case "whatsapp":
      return (
        <svg {...common} {...strokeProps}>
          <path d="M12 3.5a8.5 8.5 0 0 0-7.3 12.8L3.5 20.5l4.4-1.1A8.5 8.5 0 1 0 12 3.5z" />
          <path d="M9.2 9.6c.2-.5.5-.5.8-.5h.6c.2 0 .4.1.5.4l.7 1.7c.1.2 0 .5-.2.6l-.5.4c-.2.1-.2.4 0 .6.5.7 1.2 1.3 2 1.7.2.1.5.1.6-.1l.5-.6c.1-.2.4-.3.6-.2l1.7.7c.3.1.4.3.4.5v.6c0 .3 0 .6-.5.8-.7.3-1.6.4-2.5.1-1.5-.5-2.9-1.6-3.9-3-.7-1-1.1-2.1-1.1-3.2 0-.4.1-.7.3-.9z" />
        </svg>
      );
    case "chat":
      return (
        <svg {...common} {...strokeProps}>
          <path d="M5 6.5h14a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5H11l-4 3v-3H5A1.5 1.5 0 0 1 3.5 15V8A1.5 1.5 0 0 1 5 6.5z" />
          <path d="M8 11h8M8 13.5h5" />
        </svg>
      );
    default: {
      const _exhaustive: never = id;
      return _exhaustive;
    }
  }
}
