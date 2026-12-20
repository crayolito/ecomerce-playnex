import type { CSSProperties } from "react";

/**
 * Skeleton del sistema (dirección de arte → §11 revisión): misma forma y
 * cantidad que el contenido final. Sin shimmer constante ni animación
 * decorativa; el pulso solo se activa si el usuario no pidió reduced-motion.
 */

type SkeletonProps = {
  className?: string;
  style?: CSSProperties;
};

export function Skeleton({ className = "", style }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={["animate-pulse rounded-md bg-surface motion-reduce:animate-none", className]
        .filter(Boolean)
        .join(" ")}
      style={style}
    />
  );
}

/**
 * Grilla de skeletons con la forma final de las cards de producto:
 * 2 columnas en móvil y 4 en desktop (ratio 4:5 + 2 líneas de texto).
 */
export function ProductGridSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div
      data-testid="product-grid-skeleton"
      aria-busy="true"
      aria-label="Cargando productos"
      className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4"
    >
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="flex flex-col gap-2">
          <Skeleton className="aspect-[4/5] w-full rounded-lg" />
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-6 w-1/2" />
        </div>
      ))}
    </div>
  );
}
