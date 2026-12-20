/**
 * Módulo único de íconos de tienda (dirección de arte → §8).
 * Un solo grosor (1.75), tamaños 16 / 20 / 24, currentColor.
 * No mezclar con emojis ni con set externos.
 */
export type IconSize = 16 | 20 | 24;

type IconBaseProps = {
  size?: IconSize;
  className?: string;
  title?: string;
};

const STROKE = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.75,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

function baseProps({ size = 20, className, title }: IconBaseProps) {
  return {
    className,
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    "aria-hidden": title ? undefined : true,
    role: title ? ("img" as const) : undefined,
  };
}

function Title({ title }: { title?: string }) {
  return title ? <title>{title}</title> : null;
}

export function SearchIcon(props: IconBaseProps) {
  return (
    <svg {...baseProps(props)} {...STROKE}>
      <Title title={props.title} />
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.2-3.2" />
    </svg>
  );
}

export function CartIcon(props: IconBaseProps) {
  return (
    <svg {...baseProps(props)} {...STROKE}>
      <Title title={props.title} />
      <path d="M3 4h2l2.4 11.2a1 1 0 0 0 1 .8h8.7a1 1 0 0 0 1-.8L20 8H6" />
      <circle cx="9.5" cy="19.5" r="1.2" />
      <circle cx="17" cy="19.5" r="1.2" />
    </svg>
  );
}

export function UserIcon(props: IconBaseProps) {
  return (
    <svg {...baseProps(props)} {...STROKE}>
      <Title title={props.title} />
      <circle cx="12" cy="8" r="4" />
      <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
    </svg>
  );
}

export function MenuIcon(props: IconBaseProps) {
  return (
    <svg {...baseProps(props)} {...STROKE}>
      <Title title={props.title} />
      <path d="M4 7h16M4 12h16M4 17h16" />
    </svg>
  );
}

export function CloseIcon(props: IconBaseProps) {
  return (
    <svg {...baseProps(props)} {...STROKE}>
      <Title title={props.title} />
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  );
}

export function ChevronRightIcon(props: IconBaseProps) {
  return (
    <svg {...baseProps(props)} {...STROKE}>
      <Title title={props.title} />
      <path d="m9 5 7 7-7 7" />
    </svg>
  );
}

export function ChevronLeftIcon(props: IconBaseProps) {
  return (
    <svg {...baseProps(props)} {...STROKE}>
      <Title title={props.title} />
      <path d="m15 5-7 7 7 7" />
    </svg>
  );
}

export function CopyIcon(props: IconBaseProps) {
  return (
    <svg {...baseProps(props)} {...STROKE}>
      <Title title={props.title} />
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15V6a2 2 0 0 1 2-2h9" />
    </svg>
  );
}

export function CheckIcon(props: IconBaseProps) {
  return (
    <svg {...baseProps(props)} {...STROKE}>
      <Title title={props.title} />
      <path d="m5 12 4.5 4.5L19 7" />
    </svg>
  );
}

export function TrashIcon(props: IconBaseProps) {
  return (
    <svg {...baseProps(props)} {...STROKE}>
      <Title title={props.title} />
      <path d="M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13" />
    </svg>
  );
}

export function HelpIcon(props: IconBaseProps) {
  return (
    <svg {...baseProps(props)} {...STROKE}>
      <Title title={props.title} />
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7" />
      <path d="M12 17h.01" />
    </svg>
  );
}

export function ExternalLinkIcon(props: IconBaseProps) {
  return (
    <svg {...baseProps(props)} {...STROKE}>
      <Title title={props.title} />
      <path d="M14 5h5v5M19 5l-8 8" />
      <path d="M19 14v4a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h4" />
    </svg>
  );
}

export function PackageIcon(props: IconBaseProps) {
  return (
    <svg {...baseProps(props)} {...STROKE}>
      <Title title={props.title} />
      <path d="M12 3 4 7v10l8 4 8-4V7l-8-4z" />
      <path d="M4 7l8 4 8-4M12 11v10" />
    </svg>
  );
}

export function ClockIcon(props: IconBaseProps) {
  return (
    <svg {...baseProps(props)} {...STROKE}>
      <Title title={props.title} />
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3.5 2" />
    </svg>
  );
}

export function AlertIcon(props: IconBaseProps) {
  return (
    <svg {...baseProps(props)} {...STROKE}>
      <Title title={props.title} />
      <path d="M12 4 3 20h18L12 4z" />
      <path d="M12 10v4M12 17h.01" />
    </svg>
  );
}

export function ShieldIcon(props: IconBaseProps) {
  return (
    <svg {...baseProps(props)} {...STROKE}>
      <Title title={props.title} />
      <path d="M12 3l8 4v5c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V7l8-4z" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}

export function GridIcon(props: IconBaseProps) {
  return (
    <svg {...baseProps(props)} {...STROKE}>
      <Title title={props.title} />
      <rect x="4" y="4" width="6.5" height="6.5" rx="1" />
      <rect x="13.5" y="4" width="6.5" height="6.5" rx="1" />
      <rect x="4" y="13.5" width="6.5" height="6.5" rx="1" />
      <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1" />
    </svg>
  );
}

export function ArrowRightIcon(props: IconBaseProps) {
  return (
    <svg {...baseProps(props)} {...STROKE}>
      <Title title={props.title} />
      <path d="M4 12h16M13 5l7 7-7 7" />
    </svg>
  );
}

export function BinanceIcon(props: IconBaseProps) {
  return (
    <svg {...baseProps(props)} {...STROKE}>
      <Title title={props.title} />
      <path d="M12 3l3 3-3 3-3-3 3-3z" />
      <path d="M6.5 8.5l3 3-3 3-3-3 3-3z" />
      <path d="M17.5 8.5l3 3-3 3-3-3 3-3z" />
      <path d="M12 14l3 3-3 3-3-3 3-3z" />
      <path d="M9.5 12l2.5-2.5L14.5 12 12 14.5 9.5 12z" />
    </svg>
  );
}

export function QrIcon(props: IconBaseProps) {
  return (
    <svg {...baseProps(props)} {...STROKE}>
      <Title title={props.title} />
      <rect x="3" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="3" width="7" height="7" rx="1" />
      <rect x="3" y="14" width="7" height="7" rx="1" />
      <path d="M14 14h3v3h-3z" />
      <path d="M20 14v3M14 20h3M20 20h1" />
    </svg>
  );
}

export function WalletIcon(props: IconBaseProps) {
  return (
    <svg {...baseProps(props)} {...STROKE}>
      <Title title={props.title} />
      <rect x="3" y="6" width="18" height="13" rx="2" />
      <path d="M3 10h18" />
      <path d="M16 14h2" />
    </svg>
  );
}


export function CreditCardIcon(props: IconBaseProps) {
  return (
    <svg {...baseProps(props)} {...STROKE}>
      <Title title={props.title} />
      <rect x="2.5" y="5" width="19" height="14" rx="2" />
      <path d="M2.5 10h19" />
    </svg>
  );
}
