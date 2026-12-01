import Link from "next/link";

type AuthSupportFooterProps = {
  className?: string;
};

function HelpIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 9.5a2.5 2.5 0 0 1 4.6 1.2c0 1.5-2.1 2-2.1 3.3" />
      <path d="M12 17h.01" />
    </svg>
  );
}

/** Footer Help Center / Soporte — ruta existente `/soporte` (Centro de ayuda). */
export function AuthSupportFooter({ className }: AuthSupportFooterProps) {
  return (
    <nav
      aria-label="Ayuda"
      className={["flex flex-wrap items-center justify-center gap-4", className]
        .filter(Boolean)
        .join(" ")}
    >
      <Link
        href="/soporte"
        className="inline-flex min-h-11 items-center gap-1.5 text-sm text-muted transition-[filter,color] duration-150 ease-out hover:text-text hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
      >
        <HelpIcon className="shrink-0 text-muted" />
        Help Center
      </Link>
      <Link
        href="/soporte"
        className="inline-flex min-h-11 items-center gap-1.5 text-sm text-muted transition-[filter,color] duration-150 ease-out hover:text-text hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
      >
        <HelpIcon className="shrink-0 text-muted" />
        Soporte
      </Link>
    </nav>
  );
}
