import type { ReactNode } from "react";

type AuthLayoutProps = {
  marketing: ReactNode;
  panel: ReactNode;
};

/**
 * Grid auth: marketing 1.2fr + form 1fr en lg+.
 * En móvil solo se ve el panel (el marketing se oculta en su propio componente).
 * El panel scrollea con overflow para no quedar cortado por el teclado virtual.
 */
export function AuthLayout({ marketing, panel }: AuthLayoutProps) {
  return (
    <div
      className="grid min-h-dvh grid-cols-1 lg:grid-cols-[1.2fr_1fr]"
      data-testid="auth-layout"
    >
      {marketing}
      <div className="relative min-h-dvh min-w-0 overflow-y-auto overscroll-contain">
        {/* Ancla visual mobile: MarketingPanel está lg:hidden; franja compacta sin carrusel. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-44 lg:hidden"
          style={{
            backgroundImage:
              "radial-gradient(ellipse 90% 80% at 15% 0%, color-mix(in srgb, var(--color-brand) 45%, transparent), transparent 70%), radial-gradient(ellipse 70% 55% at 95% 15%, color-mix(in srgb, var(--color-action) 28%, transparent), transparent 65%), linear-gradient(180deg, color-mix(in srgb, var(--color-brand) 18%, var(--color-bg)) 0%, var(--color-bg) 100%)",
          }}
        />
        <div className="relative z-10">{panel}</div>
      </div>
    </div>
  );
}
