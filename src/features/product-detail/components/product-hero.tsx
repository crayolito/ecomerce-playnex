import Image from "next/image";
import type { Product } from "../../../../data/product-detail.types";

type ProductHeroProps = {
  product: Product;
};

const LOGO_SRC = "/brand/logo.jpeg";

function usableArt(src: string | null | undefined): src is string {
  if (!src) return false;
  const trimmed = src.trim();
  return trimmed !== "" && trimmed !== LOGO_SRC;
}

function ProductCover({ product }: { product: Product }) {
  const src = product.imageSrc;
  const alt = product.imageAlt || product.name;
  const art = usableArt(src);

  return (
    <div
      data-testid="product-cover"
      data-has-art={art ? "true" : "false"}
      className={[
        "relative mx-auto w-full aspect-[4/5] max-w-md overflow-hidden rounded-lg",
        art ? "bg-bg" : "bg-brand",
      ].join(" ")}
    >
      {art ? (
        <Image
          src={src}
          alt={alt}
          width={product.imageWidth || 800}
          height={product.imageHeight || 1000}
          priority
          unoptimized
          sizes="(max-width: 1024px) 100vw, 420px"
          className="h-full w-full object-contain"
        />
      ) : (
        <span
          data-testid="product-cover-fallback"
          className="flex h-full w-full items-center justify-center p-6 text-center text-3xl font-bold leading-tight tracking-tight text-text sm:text-4xl"
        >
          {product.name}
        </span>
      )}
    </div>
  );
}

/**
 * Portada del PDP (dirección de arte → §3): arte real del juego en 4:5 a sangre
 * o fallback brand con el nombre grande. Sin logo estirado, sin marca de agua,
 * sin gradientes. El nombre del juego es lo más grande de la vista; la
 * categoría es metadato en oración (sin mayúsculas forzadas).
 */
export function ProductHero({ product }: ProductHeroProps) {
  const categoryArt = usableArt(product.categoryImageSrc) ? product.categoryImageSrc.trim() : null;
  return (
    <header
      className="relative isolate mx-auto w-full max-w-6xl overflow-hidden px-4 pt-6 sm:px-6 sm:pt-10"
      data-testid="product-hero"
      data-has-category-art={categoryArt ? "true" : "false"}
    >
      {categoryArt ? (
        <div aria-hidden="true" data-testid="product-category-backdrop" className="pointer-events-none absolute inset-0 -z-10">
          <Image
            src={categoryArt}
            alt=""
            fill
            unoptimized
            sizes="(max-width: 1024px) 100vw, 1152px"
            className="h-full w-full object-cover opacity-40"
          />
          <div className="absolute inset-0 bg-bg/75" />
        </div>
      ) : null}
      <div className="relative flex flex-col items-start gap-4 sm:flex-row sm:gap-6">
        <div className="w-full sm:w-64 sm:shrink-0 lg:w-80">
          <ProductCover product={product} />
        </div>
        <div className="min-w-0 flex-1 sm:pt-1">
          <p data-testid="product-category" className="text-sm text-muted">
            {product.category}
          </p>
          <h1 className="mt-1 text-h1 font-bold leading-tight tracking-tight text-text">
            {product.name}
          </h1>
        </div>
      </div>
    </header>
  );
}
