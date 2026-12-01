import Image from "next/image";
import Link from "next/link";
import { getProductById } from "../../../../data/product-detail";
import type { Badge, Product } from "../../../../data/shop-home.types";
import { formatPrice } from "../lib/format-price";
import { CategoryIcon } from "./category-icon";

type ProductCardProps = {
  product: Product;
};

const BADGE_LABEL: Record<Badge, string> = {
  "top-ventas": "Top ventas",
  popular: "Popular",
  nuevo: "Nuevo",
  oferta: "Oferta",
  "mas-vendido": "Más vendido",
};

const CTA_CLASS =
  "min-h-10 rounded-lg bg-action px-4 py-2 text-sm font-medium text-text transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:brightness-100";

export function ProductCard({ product }: ProductCardProps) {
  const isSoldOut = product.stock === "agotado";
  const hasDetail = Boolean(getProductById(product.id));
  const canNavigate = !isSoldOut && hasDetail;
  const detailHref = `/productos/${product.id}`;

  return (
    <article className="flex h-full flex-col overflow-hidden rounded-xl bg-surface">
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-bg">
        {product.badge ? (
          <span className="absolute left-3 top-3 z-10 rounded-md bg-brand px-2 py-1 text-xs font-medium text-text">
            {BADGE_LABEL[product.badge]}
          </span>
        ) : null}
        {canNavigate ? (
          <Link href={detailHref} className="block h-full w-full">
            <Image
              src={product.imageSrc}
              alt={product.imageAlt}
              width={product.imageWidth}
              height={product.imageHeight}
              unoptimized
              className="h-full w-full object-cover"
            />
          </Link>
        ) : (
          <Image
            src={product.imageSrc}
            alt={product.imageAlt}
            width={product.imageWidth}
            height={product.imageHeight}
            unoptimized
            className="h-full w-full object-cover"
          />
        )}
      </div>

      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex items-center gap-2 text-sm text-muted">
          <CategoryIcon id={product.categoryIcon} className="shrink-0 text-muted" />
          <span>{product.category}</span>
        </div>

        {canNavigate ? (
          <h3 className="text-base font-semibold text-text">
            <Link
              href={detailHref}
              className="transition-[filter] duration-150 ease-out hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
            >
              {product.name}
            </Link>
          </h3>
        ) : (
          <h3 className="text-base font-semibold text-text">{product.name}</h3>
        )}

        <p className="truncate text-sm text-muted">{product.description}</p>

        <p className="mt-auto font-medium tabular-nums text-text">
          {formatPrice(product.price)}
        </p>

        <p className="text-xs text-muted">
          {isSoldOut ? "Agotado" : "En stock"}
        </p>

        {canNavigate ? (
          <Link
            href={detailHref}
            className={[CTA_CLASS, "inline-flex items-center justify-center"].join(
              " ",
            )}
          >
            Comprar
          </Link>
        ) : (
          <button type="button" disabled className={CTA_CLASS}>
            Comprar
          </button>
        )}
      </div>
    </article>
  );
}
