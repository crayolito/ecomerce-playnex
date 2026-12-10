type IconProps = {
  className?: string;
};

const stroke = {
  fill: "none" as const,
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

function base(className: string | undefined, size: number) {
  return {
    className,
    viewBox: "0 0 24 24",
    width: size,
    height: size,
    "aria-hidden": true as const,
    ...stroke,
  };
}

export function BannerCheckIcon({ className }: IconProps) {
  return (
    <svg {...base(className, 28)}>
      <circle cx="12" cy="12" r="9" />
      <path d="M8 12.5l2.5 2.5L16 9" />
    </svg>
  );
}

export function BannerClockIcon({ className }: IconProps) {
  return (
    <svg {...base(className, 28)}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}

export function BannerAlertIcon({ className }: IconProps) {
  return (
    <svg {...base(className, 28)}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8v5" />
      <path d="M12 16.5v.01" />
    </svg>
  );
}

export function TipCheckIcon({ className }: IconProps) {
  return (
    <svg {...base(className, 18)}>
      <circle cx="12" cy="12" r="8" />
      <path d="M8.5 12.2l2.2 2.2L15.5 9.5" />
    </svg>
  );
}

export function ChevronIcon({
  className,
  open,
}: IconProps & { open?: boolean }) {
  const rotation = open ? "rotate-180" : "rotate-0";
  return (
    <svg
      {...base(
        [className, rotation, "transition-transform duration-150 ease-out"]
          .filter(Boolean)
          .join(" "),
        20,
      )}
    >
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

export function CopyIcon({ className }: IconProps) {
  return (
    <svg {...base(className, 16)}>
      <rect x="8" y="8" width="10" height="12" rx="1.5" />
      <path d="M6 16H5a1.5 1.5 0 0 1-1.5-1.5v-11A1.5 1.5 0 0 1 5 2h11A1.5 1.5 0 0 1 17.5 3.5V5" />
    </svg>
  );
}
