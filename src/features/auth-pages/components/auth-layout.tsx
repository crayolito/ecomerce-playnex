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
        <div className="relative z-10">{panel}</div>
      </div>
    </div>
  );
}
