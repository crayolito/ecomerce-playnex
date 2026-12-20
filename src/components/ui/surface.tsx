import type { ReactNode } from "react";

/**
 * Superficies del sistema (dirección de arte → §5): 3 niveles con reglas
 * distintas y nada de cards dentro de cards.
 *
 * - Panel: contenedor informativo sin hover (borde + surface + sombra sm).
 * - Selection: bloque de selección en brand sólido (paquete/método elegido).
 */

type PanelProps = {
  children: ReactNode;
  className?: string;
  as?: "section" | "div" | "aside" | "article";
  "aria-label"?: string;
  "aria-labelledby"?: string;
  "data-testid"?: string;
};

export function Panel({ children, className = "", as = "section", ...rest }: PanelProps) {
  const Tag = as;
  return (
    <Tag
      className={[
        "rounded-lg border border-white/10 bg-surface p-5 shadow-elevate-sm sm:p-6",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      {...rest}
    >
      {children}
    </Tag>
  );
}

type SelectionBlockProps = {
  children: ReactNode;
  className?: string;
};

/** Bloque brand sólido: el nivel de "seleccionado" (paquete, método de pago). */
export function SelectionBlock({ children, className = "" }: SelectionBlockProps) {
  return (
    <div
      className={[
        "rounded-md border-2 border-brand bg-brand p-3 text-text sm:p-4",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {children}
    </div>
  );
}
