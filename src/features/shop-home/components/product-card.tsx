import Image from "next/image";
import Link from "next/link";
import type { CatalogCardProduct } from "../../../../data/shop-home.types";
import { priceErrorCopy } from "../../product-detail/lib/catalog-error-copy";
import { formatMoney } from "../../../lib/currency/money";
import type { ResolvedDisplayPrice } from "../data/home-view-types";
import { PriceSlot } from "./price-slot";

type ProductCardProps = {
  product: CatalogCardProduct;
  ribbon?: string | null;
  /** Precio batch resuelto server-side (home). Si falta, catálogo monta `PriceSlot`. */
  displayPrice?: ResolvedDisplayPrice;
};

const CTA_CLASS =
  "min-h-11 rounded-lg bg-action px-3 py-2 text-sm font-medium text-text transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:brightness-100 sm:px-4";

const PRICE_CLASS = "mt-auto font-medium tabular-nums text-text";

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
  const prefix = price.isFrom ? "Desde " : "";
  return (
    <p
      className={PRICE_CLASS}
      data-testid="home-price"
      data-currency={price.currency}
    >
      {prefix}
      {formatMoney(price.amount, price.currency)}
    </p>
  );
}

/** Server Component: shell sin importes; precio por `PriceSlot` o batch precomputado. */
export function ProductCard({
  product,
  ribbon = null,
  displayPrice,
}: ProductCardProps) {
  const isSoldOut = !product.isAvailable;
  const detailHref = `/productos/${product.slug}`;
  const ribbonText = ribbon?.trim() ? ribbon.trim() : null;

  return (
    <article
      data-testid="product-card"
      className="elevate-interactive flex h-full flex-col overflow-hidden rounded-xl bg-surface"
    >
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-bg">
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
        {ribbonText ? (
          <span
            data-testid="product-ribbon"
            className="pointer-events-none absolute left-2 top-2 z-10 max-w-[calc(100%-1rem)] truncate rounded-md bg-action px-2 py-1 text-xs font-semibold text-text shadow-elevate-sm"
          >
            {ribbonText}
          </span>
        ) : null}
      </div>

      <div className="flex flex-1 flex-col gap-2 p-3 sm:gap-3 sm:p-4">
        {product.categoryName ? (
          <p className="truncate text-xs text-muted sm:text-sm">{product.categoryName}</p>
        ) : null}

        <h3 className="text-sm font-semibold text-text sm:text-base">
          <Link
            href={detailHref}
            className="transition-[filter] duration-150 ease-out hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            {product.name}
          </Link>
        </h3>

        {product.description ? (
          <p className="hidden truncate text-sm text-muted sm:block">{product.description}</p>
        ) : null}

        {displayPrice ? (
          <HomeCardPrice price={displayPrice} />
        ) : (
          <PriceSlot variantIds={product.variantIds} />
        )}

        <p className="text-xs text-muted">{isSoldOut ? "Agotado" : "En stock"}</p>

        {/* Ver detalle, no compra: el pedido se crea en otra feature (spec/catalogo: CTA sin create order). */}
        <Link
          href={detailHref}
          className={[CTA_CLASS, "inline-flex items-center justify-center"].join(" ")}
        >
          {isSoldOut ? "Ver producto" : "Ver detalle"}
        </Link>
      </div>
    </article>
  );
}
