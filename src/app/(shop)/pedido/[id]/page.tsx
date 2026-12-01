import { Suspense } from "react";
import Link from "next/link";
import { shopHomeMocks } from "../../../../../data/shop-home";
import { StoreFooter } from "@/features/shop-home/components/store-footer";
import { StoreHeader } from "@/features/shop-home/components/store-header";

type PedidoStubPageProps = {
  params: Promise<{ id: string }>;
};

/**
 * Stub mock del destino CTA "Continuar" de la PDP.
 * La vista de pedido real se define aparte — acá solo hay navegación simulada.
 * Suspense alrededor de `params` es requisito de cacheComponents (mismo patrón que PDP).
 */
export default function PedidoStubPage({ params }: PedidoStubPageProps) {
  const {
    cartCount,
    currencyLabel,
    walletBalanceCentavos,
    categories,
    activePromo,
    footerGroups,
    footerDescription,
    copyright,
  } = shopHomeMocks;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <StoreHeader
        categories={categories}
        currencyLabel={currencyLabel}
        walletBalanceCentavos={walletBalanceCentavos}
        cartCount={cartCount}
        activePromo={activePromo}
      />

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-4 py-10 sm:px-6">
        <Suspense fallback={<PedidoStubFallback />}>
          <PedidoStubBody params={params} />
        </Suspense>
      </main>

      <StoreFooter
        description={footerDescription}
        groups={footerGroups}
        copyright={copyright}
      />
    </div>
  );
}

async function PedidoStubBody({ params }: PedidoStubPageProps) {
  const { id } = await params;

  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-5 rounded-2xl border border-surface bg-surface p-6 shadow-elevate-md sm:p-8">
      <h1 className="text-xl font-bold text-text">Pedido (mock)</h1>
      <p className="text-sm leading-relaxed text-muted">
        Destino simulado del CTA Continuar. Id de referencia:{" "}
        <span className="font-medium tabular-nums text-text">{id}</span>
      </p>
      <Link
        href={`/productos/${id}`}
        className="elevate-interactive inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-action px-4 text-sm font-medium text-text hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action sm:w-fit sm:px-5"
      >
        Volver al producto
      </Link>
    </div>
  );
}

function PedidoStubFallback() {
  return (
    <div className="flex flex-col gap-3" aria-busy="true" aria-live="polite">
      <div className="h-7 w-40 rounded bg-surface" />
      <div className="h-4 w-72 max-w-full rounded bg-surface" />
      <div className="h-4 w-36 rounded bg-surface" />
    </div>
  );
}
