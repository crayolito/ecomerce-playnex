import Link from "next/link";
import type { CatalogCardProduct } from "../../../../data/shop-home.types";
import { ProductImage } from "@/components/ui/product-image";
import { priceErrorCopy } from "../../product-detail/lib/catalog-error-copy";
import { formatMoney } from "../../../lib/currency/money";
import type { ResolvedDisplayPrice } from "../data/home-view-types";
import { PriceSlot } from "./price-slot";

type ProductCardProps = {
  product: CatalogCardProduct;
  ribbon?: string | null;
  /** Badge automático (S3): Top en ventas / Nueva / Popular. El ribbon manual tiene prioridad. */
  badge?: string | null;
  /** Precio batch resuelto server-side (home). Si falta, catálogo monta `PriceSlot`. */
  displayPrice?: ResolvedDisplayPrice;
};

const PRICE_CLASS =
  "mt-auto text-2xl font-bold leading-none tracking-tight tabular-nums text-text sm:text-[1.75rem]";

function HomeCardPrice({ price }: { price: ResolvedDisplayPrice }) {
  if (!price.ok) {
    return (
      <p
        className={PRICE_CLASS}
        data-testid="home-price"
        data-state="unavailable"
      >
        {priceErrorCopy(price.code)}
      </p>
    );
  }
  return (
    <p
      className={PRICE_CLASS}
      data-testid="home-price"
      data-currency={price.currency}
    >
      {price.isFrom ? (
        <span className="block text-xs font-medium text-muted">Desde</span>
      ) : null}
      {formatMoney(price.amount, price.currency)}
    </p>
  );
}

/**
 * Tarjeta física de producto (dirección de arte §3 + S3): arte del juego a
 * sangre en 4:5, categoría y stock como metadatos, nombre y precio grande.
 * Toda la card es un único enlace al PDP. Máximo un badge por card.
 */
export function ProductCard({
  product,
  ribbon = null,
  badge = null,
  displayPrice,
}: ProductCardProps) {
  const detailHref = `/productos/${product.slug}`;
  const ribbonText = ribbon?.trim() ? ribbon.trim() : null;
  const autoBadge =
    ribbonText === null && badge?.trim() ? badge.trim() : null;
  const inStock = product.isAvailable;

  return (
    <Link
      href={detailHref}
      data-testid="product-card"
      className="flex h-full flex-col overflow-hidden rounded-lg border border-white/10 bg-surface shadow-elevate-sm transition-[border-color,box-shadow] duration-150 ease-out hover:border-white/25 hover:shadow-elevate-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action motion-reduce:transition-none"
    >
      <div className="relative w-full">
        <ProductImage
          src={product.imageSrc}
          alt={product.imageAlt || product.name}
          name={product.name}
          width={product.imageWidth}
          height={product.imageHeight}
          sizes="(max-width: 1024px) 50vw, 25vw"
          aspectClassName="aspect-[4/5] rounded-none"
          fallbackSize="md"
        />
        {ribbonText ? (
          <span
            data-testid="product-ribbon"
            className="absolute left-2 top-2 z-10 max-w-[calc(100%-1rem)] truncate rounded-sm bg-surface px-2 py-1 text-xs font-semibold text-text shadow-elevate-sm"
          >
            {ribbonText}
          </span>
        ) : autoBadge ? (
          <span
            data-testid="product-auto-badge"
            className="absolute left-2 top-2 z-10 max-w-[calc(100%-1rem)] truncate rounded-sm bg-action px-2 py-1 text-xs font-semibold text-text shadow-elevate-sm"
          >
            {autoBadge}
          </span>
        ) : null}
      </div>

      <div className="flex flex-1 flex-col gap-1 p-3 sm:p-4">
        <div className="flex items-center justify-between gap-2">
          {product.categoryName ? (
            <p className="min-w-0 truncate text-xs text-muted">
              {product.categoryName}
            </p>
          ) : (
            <span />
          )}
          <span className="inline-flex shrink-0 items-center gap-1.5">
            <span
              aria-hidden="true"
              className={`h-1.5 w-1.5 rounded-full ${
                inStock ? "bg-success" : "bg-muted/60"
              }`}
            />
            <span
              data-testid="product-stock"
              data-state={inStock ? "in" : "out"}
              className={`text-xs font-medium ${
                inStock ? "text-success" : "text-muted"
              }`}
            >
              {inStock ? "En stock" : "Sin stock"}
            </span>
          </span>
        </div>
        <h3 className="line-clamp-2 text-base font-semibold leading-tight text-text">
          {product.name}
        </h3>
        <div className="mt-2 flex-1">
          {displayPrice ? (
            <HomeCardPrice price={displayPrice} />
          ) : (
            <PriceSlot variantIds={product.variantIds} />
          )}
        </div>
      </div>
    </Link>
  );
}
