type IconProps = {
  className?: string;
};

const stroke = {
  fill: "none" as const,
  stroke: "currentColor",
  strokeWidth: 1.75,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

function base(className?: string) {
  return {
    className,
    viewBox: "0 0 64 64",
    width: 64,
    height: 64,
    "aria-hidden": true as const,
  };
}

/** Timeline vacía — Actividad reciente. */
export function EmptyActivityIllustration({ className }: IconProps) {
  return (
    <svg {...base(className)}>
      <circle cx="18" cy="16" r="4" className="text-action-text" fill="currentColor" stroke="none" />
      <circle cx="18" cy="32" r="4" {...stroke} />
      <circle cx="18" cy="48" r="4" {...stroke} />
      <path d="M18 20v8M18 36v8" {...stroke} />
      <path d="M28 16h22M28 32h18M28 48h14" {...stroke} />
    </svg>
  );
}

/** Caja abierta — Mis Órdenes. */
export function EmptyOrdersIllustration({ className }: IconProps) {
  return (
    <svg {...base(className)}>
      <path
        d="M12 26l20-10 20 10v22a4 4 0 0 1-4 4H16a4 4 0 0 1-4-4V26z"
        {...stroke}
      />
      <path d="M12 26l20 10 20-10" {...stroke} />
      <path d="M32 36v16" {...stroke} />
      <path d="M22 20l10-5 10 5" className="text-action-text" {...stroke} stroke="currentColor" />
    </svg>
  );
}

/** Tarjeta — Mis Giftcards. */
export function EmptyGiftcardsIllustration({ className }: IconProps) {
  return (
    <svg {...base(className)}>
      <rect x="8" y="18" width="48" height="30" rx="4" {...stroke} />
      <path d="M8 28h48" {...stroke} />
      <path
        d="M32 18c-3 0-5-2.2-5-4.5S29.5 10 32 13.5 37 9 37 13.5 35 18 32 18z"
        className="text-action-text"
        {...stroke}
        stroke="currentColor"
      />
      <path d="M32 18v30" {...stroke} />
      <rect x="14" y="34" width="14" height="6" rx="1.5" className="text-action-text" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** Ticket — Soporte. */
export function EmptySupportIllustration({ className }: IconProps) {
  return (
    <svg {...base(className)}>
      <path
        d="M14 14h36a4 4 0 0 1 4 4v8a6 6 0 0 0 0 12v8a4 4 0 0 1-4 4H14a4 4 0 0 1-4-4v-8a6 6 0 0 0 0-12v-8a4 4 0 0 1 4-4z"
        {...stroke}
      />
      <path d="M24 26h16M24 34h12M24 42h10" {...stroke} />
      <circle cx="44" cy="34" r="3" className="text-action-text" fill="currentColor" stroke="none" />
    </svg>
  );
}
