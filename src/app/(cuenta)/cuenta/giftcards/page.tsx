import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getPool } from "@/lib/db/pool";
import { loadAccountGiftcards } from "@/lib/account/queries/account-giftcards";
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
        <h1 className="text-2xl font-bold tracking-tight text-text sm:text-3xl">Giftcards</h1>
        <p className="text-sm text-muted">
          Códigos y claves de lo que ya te entregamos. El contenido se abre solo cuando lo pides.
        </p>
      </header>

      {giftcards.length === 0 ? (
        <div className="rounded-xl bg-surface p-6 text-center">
          <p className="text-sm font-semibold text-text">Todavía no hay entregas digitales</p>
          <p className="mt-1 text-sm text-muted">
            Cuando compres un producto con entrega inmediata, sus datos van a aparecer acá.
          </p>
          <Link
            href="/catalogo"
            className="mt-4 inline-flex min-h-11 items-center rounded-lg bg-action px-4 text-sm font-semibold text-text hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            Explorar catálogo
          </Link>
        </div>
      ) : (
        <GiftcardsList giftcards={giftcards} />
      )}
    </main>
  );
}

function GiftcardsFallback() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-6 sm:px-6 sm:py-10">
      <div className="h-8 w-40 rounded-md bg-surface" aria-hidden="true" />
      <div className="h-24 w-full rounded-xl bg-surface" aria-hidden="true" />
    </div>
  );
}
