import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from "react";
import Link from "next/link";

/**
 * Botón del sistema (dirección de arte → §5 superficies, §2 color).
 *
 * Variantes:
 * - primary: fondo `action` (#2563EB), único CTA azul por vista.
 * - outline: borde neutro y fondo surface; acción secundaria.
 * - ghost: sin fondo; acciones terciarias o dentro de filas.
 * - danger: fondo `danger`; acción destructiva.
 *
 * Sin glow, sin gradientes, sin levantar al hover en botones informativos.
 */
export type ButtonVariant = "primary" | "outline" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

const BASE =
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md font-medium transition-[filter,background-color,border-color] duration-150 ease-out focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:cursor-not-allowed disabled:opacity-40";

const VARIANT: Record<ButtonVariant, string> = {
  primary:
    "bg-action text-text hover:brightness-110 active:brightness-90 disabled:hover:brightness-100",
  outline:
    "border border-white/15 bg-surface text-text hover:border-white/30 active:bg-bg",
  ghost: "bg-transparent text-text hover:bg-surface active:bg-surface",
  danger:
    "bg-danger text-bg hover:brightness-110 active:brightness-90 disabled:hover:brightness-100",
};

const SIZE: Record<ButtonSize, string> = {
  sm: "min-h-9 px-3 py-1.5 text-sm",
  md: "min-h-11 px-4 py-2 text-sm",
  lg: "min-h-12 px-5 py-2.5 text-base",
};

export function buttonClassName(
  variant: ButtonVariant = "primary",
  size: ButtonSize = "md",
  extra?: string,
): string {
  return [BASE, VARIANT[variant], SIZE[size], extra].filter(Boolean).join(" ");
}

type ButtonAsButton = ButtonHTMLAttributes<HTMLButtonElement> & {
  href?: undefined;
};

type ButtonAsLink = AnchorHTMLAttributes<HTMLAnchorElement> & {
  href: string;
  /** Enlace externo (abre en nueva pestaña con rel seguro). */
  external?: boolean;
};

export type ButtonProps = (ButtonAsButton | ButtonAsLink) & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  children?: ReactNode;
  className?: string;
};

/**
 * Server-safe: cuando recibe `href` renderiza un `next/link`; si no, un `<button>`.
 * Los consumidores que necesiten estado client lo envuelven o usan `buttonClassName`.
 */
export function Button(props: ButtonProps) {
  const { variant = "primary", size = "md", className, children } = props;
  const cls = buttonClassName(variant, size, className);

  if (typeof props.href === "string") {
    const { href, external, variant: _v, size: _s, className: _c, children: _ch, ...rest } = props;
    void _v;
    void _s;
    void _c;
    void _ch;
    if (external) {
      return (
        <a href={href} target="_blank" rel="noopener noreferrer" className={cls} {...rest}>
          {children}
        </a>
      );
    }
    return (
      <Link href={href} className={cls} {...(rest as Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href">)}>
        {children}
      </Link>
    );
  }

  const { variant: _v, size: _s, className: _c, children: _ch, href: _h, ...rest } = props;
  void _v;
  void _s;
  void _c;
  void _ch;
  void _h;
  return (
    <button type="button" className={cls} {...(rest as ButtonHTMLAttributes<HTMLButtonElement>)}>
      {children}
    </button>
  );
}
