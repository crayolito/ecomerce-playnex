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

function base(className?: string) {
  return {
    className,
    viewBox: "0 0 14 14",
    width: 14,
    height: 14,
    "aria-hidden": true as const,
    ...stroke,
  };
}

export function BadgeCheckIcon({ className }: IconProps) {
  return (
    <svg {...base(className)}>
      <path d="M3 7.5l2.5 2.5L11 4" />
    </svg>
  );
}

export function BadgeDotIcon({ className }: IconProps) {
  return (
    <svg {...base(className)} fill="currentColor" stroke="none">
      <circle cx="7" cy="7" r="2.5" />
    </svg>
  );
}

export function BadgeClockIcon({ className }: IconProps) {
  return (
    <svg {...base(className)}>
      <circle cx="7" cy="7" r="5" />
      <path d="M7 4.5V7l2 1.5" />
    </svg>
  );
}

export function BadgeXIcon({ className }: IconProps) {
  return (
    <svg {...base(className)}>
      <path d="M4 4l6 6M10 4l-6 6" />
    </svg>
  );
}

export function BadgeShieldIcon({ className }: IconProps) {
  return (
    <svg {...base(className)}>
      <path d="M7 2.5l4 1.5v3.5c0 2.5-1.7 4.2-4 5-2.3-.8-4-2.5-4-5V4L7 2.5z" />
    </svg>
  );
}
