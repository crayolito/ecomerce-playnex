import Image from "next/image";
import type { ReactNode } from "react";

/**
 * Imagen de producto con fallback (dirección de arte → §3, §6).
 *
 * - Con arte real: imagen a sangre en el marco (ratio de la grilla).
 * - Sin arte (`/brand/logo.jpeg`, vacía o ausente): bloque brand sólido con el
 *   nombre del producto en Sora 700 grande. NUNCA el logo de la tienda.
 *
 * El ratio lo decide quien la usa vía `aspectClassName` (grilla 4:5, PDP
 * portada, miniatura). `sizes` describe el ancho real para `next/image`.
 */
const LOGO_SRC = "/brand/logo.jpeg";

type ProductImageProps = {
  src?: string | null;
  alt: string;
  /** Nombre del producto para el fallback brand. */
  name: string;
  width?: number;
  height?: number;
  sizes?: string;
  priority?: boolean;
  aspectClassName?: string;
  imgClassName?: string;
  className?: string;
  /** Tamaño del nombre en el fallback. */
  fallbackSize?: "sm" | "md" | "lg";
  children?: ReactNode;
};

function isUsableArt(src: string | null | undefined): src is string {
  if (!src) return false;
  const trimmed = src.trim();
  if (!trimmed) return false;
  if (trimmed === LOGO_SRC) return false;
  return true;
}

const FALLBACK_TEXT: Record<NonNullable<ProductImageProps["fallbackSize"]>, string> = {
  sm: "text-lg",
  md: "text-2xl",
  lg: "text-4xl sm:text-5xl",
};

export function ProductImage({
  src,
  alt,
  name,
  width = 640,
  height = 860,
  sizes,
  priority = false,
  aspectClassName = "aspect-[4/5]",
  imgClassName = "",
  className = "",
  fallbackSize = "md",
  children,
}: ProductImageProps) {
  const hasArt = isUsableArt(src);

  return (
    <div
      data-testid="product-image"
      data-has-art={hasArt ? "true" : "false"}
      className={[
        "relative w-full overflow-hidden rounded-lg",
        aspectClassName,
        hasArt ? "bg-bg" : "bg-brand",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {hasArt ? (
        <Image
          src={src}
          alt={alt}
          width={width}
          height={height}
          sizes={sizes}
          priority={priority}
          unoptimized
          className={["h-full w-full object-contain", imgClassName].filter(Boolean).join(" ")}
        />
      ) : (
        <span
          role="img"
          aria-label={alt || name}
          data-testid="product-image-fallback"
          className={[
            "flex h-full w-full items-center justify-center p-4 text-center font-bold leading-tight tracking-tight text-text",
            FALLBACK_TEXT[fallbackSize],
          ].join(" ")}
        >
          {name}
        </span>
      )}
      {children}
    </div>
  );
}
