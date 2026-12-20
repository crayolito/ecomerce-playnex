import Link from "next/link";

type AuthBackHomeLinkProps = {
  className?: string;
};

/** Enlace visible para volver a la tienda desde login/registro. */
export function AuthBackHomeLink({ className }: AuthBackHomeLinkProps) {
  return (
    <Link
      href="/"
      data-testid="auth-back-home"
      className={[
        "inline-flex min-h-11 w-fit items-center text-sm font-medium text-muted transition-[color] duration-150 ease-out hover:text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      ← Volver al inicio
    </Link>
  );
}
