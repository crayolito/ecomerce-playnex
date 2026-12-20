import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getPool } from "@/lib/db/pool";
import { loadAccountGiftcards } from "@/lib/account/queries/account-giftcards";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/surface";
import { Skeleton } from "@/components/ui/skeleton";
import { getCuentaSession } from "@/features/cuenta/lib/current-session";
import { GiftcardsList } from "@/features/cuenta/components/giftcards-list";

export const dynamic = "force-dynamic";

/**
 * `/cuenta/giftcards` (AC-P5/AC-P6 de Cuenta, AC-E19 de Entrega): lista el
 * contenido digital entregado del usuario. La lista NO trae contenido — se
 * revela ítem por ítem contra `/api/account/deliveries/:id/content`, que delega
 * en el `DeliveryContentPort` de Entrega (Cuenta no descifra ni filtra).
 */
export default function CuentaGiftcardsPage() {
  return (
    <Suspense fallback={<GiftcardsFallback />}>
      <GiftcardsBody />
    </Suspense>
  );
}

async function GiftcardsBody() {
  const session = await getCuentaSession();
  if (!session) redirect("/login?next=/cuenta/giftcards");

  const { giftcards } = await loadAccountGiftcards(getPool(), session.userId);

  return (
    <main
      data-testid="cuenta-giftcards-page"
      className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6 sm:px-6 sm:py-10"
    >
      <header className="space-y-1">
        <h1 className="text-h2 font-bold tracking-tight text-text">Gift cards</h1>
        <p className="text-sm text-muted">
          Códigos y claves de lo que ya te entregamos. El contenido se abre solo
          cuando lo pides.
        </p>
      </header>

      {giftcards.length === 0 ? (
        <Panel className="flex flex-col items-start gap-3">
          <div>
            <p className="text-base font-semibold text-text">
              Todavía no hay entregas digitales
            </p>
            <p className="mt-1 text-sm text-muted">
              Cuando compres un producto con entrega inmediata, sus datos van a
              aparecer aquí.
            </p>
          </div>
          <Button href="/catalogo" variant="primary" size="md">
            Explorar catálogo
          </Button>
        </Panel>
      ) : (
        <GiftcardsList giftcards={giftcards} />
      )}
    </main>
  );
}

function GiftcardsFallback() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-6 sm:px-6 sm:py-10">
      <Skeleton className="h-8 w-40" />
      <Skeleton className="h-28 w-full rounded-lg" />
      <Skeleton className="h-28 w-full rounded-lg" />
    </div>
  );
}
