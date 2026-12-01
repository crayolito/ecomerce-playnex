import type { CategoryIconId } from "../../../../data/shop-home.types";

type CategoryIconProps = {
  id: CategoryIconId;
  className?: string;
  title?: string;
};

const strokeProps = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.75,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

/** Íconos SVG inline de un solo stroke — sin emoji ni icon pack. */
export function CategoryIcon({ id, className, title }: CategoryIconProps) {
  const common = {
    className,
    viewBox: "0 0 24 24",
    width: 20,
    height: 20,
    "aria-hidden": title ? undefined : true,
    role: title ? ("img" as const) : undefined,
  };

  switch (id) {
    case "gift":
      return (
        <svg {...common} {...strokeProps}>
          {title ? <title>{title}</title> : null}
          <rect x="3" y="8" width="18" height="13" rx="2" />
          <path d="M12 8v13" />
          <path d="M3 12h18" />
          <path d="M12 8c-2 0-3.5-1.5-3.5-3S11 3 12 5.5 15.5 2 15.5 5 14 8 12 8z" />
        </svg>
      );
    case "stream":
      return (
        <svg {...common} {...strokeProps}>
          {title ? <title>{title}</title> : null}
          <rect x="3" y="5" width="18" height="14" rx="2" />
          <path d="M10 9l6 3-6 3V9z" />
        </svg>
      );
    case "phone":
      return (
        <svg {...common} {...strokeProps}>
          {title ? <title>{title}</title> : null}
          <rect x="7" y="2" width="10" height="20" rx="2" />
          <path d="M11 18h2" />
        </svg>
      );
    case "game":
      return (
        <svg {...common} {...strokeProps}>
          {title ? <title>{title}</title> : null}
          <path d="M6 10h12a4 4 0 0 1 4 4v2a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4v-2a4 4 0 0 1 4-4z" />
          <path d="M8 14h4M10 12v4" />
          <path d="M16 13h.01M18 15h.01" />
        </svg>
      );
    case "wallet":
      return (
        <svg {...common} {...strokeProps}>
          {title ? <title>{title}</title> : null}
          <rect x="2" y="6" width="20" height="14" rx="2" />
          <path d="M16 12h4v4h-4a2 2 0 0 1 0-4z" />
        </svg>
      );
    case "shield":
      return (
        <svg {...common} {...strokeProps}>
          {title ? <title>{title}</title> : null}
          <path d="M12 3l8 4v5c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V7l8-4z" />
          <path d="M9 12l2 2 4-4" />
        </svg>
      );
    default: {
      const _exhaustive: never = id;
      return _exhaustive;
    }
  }
}
