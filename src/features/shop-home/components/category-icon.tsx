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

  const glyph = () => {
    switch (id) {
      case "gift":
        return (
          <>
            <rect x="3" y="8" width="18" height="13" rx="2" />
            <path d="M12 8v13" />
            <path d="M3 12h18" />
            <path d="M12 8c-2 0-3.5-1.5-3.5-3S11 3 12 5.5 15.5 2 15.5 5 14 8 12 8z" />
          </>
        );
      case "stream":
        return (
          <>
            <rect x="3" y="5" width="18" height="14" rx="2" />
            <path d="M10 9l6 3-6 3V9z" />
          </>
        );
      case "phone":
        return (
          <>
            <rect x="7" y="2" width="10" height="20" rx="2" />
            <path d="M11 18h2" />
          </>
        );
      case "game":
        return (
          <>
            <path d="M6 10h12a4 4 0 0 1 4 4v2a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4v-2a4 4 0 0 1 4-4z" />
            <path d="M8 14h4M10 12v4" />
            <path d="M16 13h.01M18 15h.01" />
          </>
        );
      case "wallet":
        return (
          <>
            <rect x="2" y="6" width="20" height="14" rx="2" />
            <path d="M16 12h4v4h-4a2 2 0 0 1 0-4z" />
          </>
        );
      case "shield":
        return (
          <>
            <path d="M12 3l8 4v5c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V7l8-4z" />
            <path d="M9 12l2 2 4-4" />
          </>
        );
      case "movie":
        return (
          <>
            <rect x="3" y="5" width="18" height="15" rx="2" />
            <path d="M3 10h18" />
            <path d="M8 5l2 5M14 5l2 5" />
            <path d="M8 15h4" />
          </>
        );
      case "music":
        return (
          <>
            <path d="M9 18V5l11-2v13" />
            <circle cx="6" cy="18" r="3" />
            <circle cx="17" cy="16" r="3" />
          </>
        );
      case "software":
        return (
          <>
            <rect x="3" y="4" width="18" height="14" rx="2" />
            <path d="M8 21h8M12 18v3" />
            <path d="M9 9l-2 2 2 2M15 9l2 2-2 2" />
          </>
        );
      case "license":
        return (
          <>
            <rect x="4" y="3" width="16" height="18" rx="2" />
            <path d="M8 8h8M8 12h8M8 16h5" />
          </>
        );
      case "cloud":
        return (
          <>
            <path d="M7 18a4 4 0 0 1-.5-7.97A6 6 0 0 1 18 10a4 4 0 0 1 0 8H7z" />
          </>
        );
      case "ticket":
        return (
          <>
            <path d="M3 8a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4V8z" />
            <path d="M14 6v12" />
          </>
        );
      case "book":
        return (
          <>
            <path d="M4 5a2 2 0 0 1 2-2h13v18H6a2 2 0 0 1-2-2V5z" />
            <path d="M8 3v18M11 8h5M11 12h5" />
          </>
        );
      case "support":
        return (
          <>
            <path d="M4 13v-1a8 8 0 0 1 16 0v1" />
            <rect x="2" y="13" width="4" height="6" rx="1" />
            <rect x="18" y="13" width="4" height="6" rx="1" />
            <path d="M20 19a2 2 0 0 1-2 2h-4" />
          </>
        );
      default: {
        const _exhaustive: never = id;
        return _exhaustive;
      }
    }
  };

  return (
    <svg {...common} {...strokeProps}>
      {title ? <title>{title}</title> : null}
      {glyph()}
    </svg>
  );
}
