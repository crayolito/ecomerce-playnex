import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getPool } from "@/lib/db/pool";
import { loadAccountSummary } from "@/lib/account/queries/account-summary";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/surface";
import { Skeleton } from "@/components/ui/skeleton";
import { formatWalletAmount, WALLET_RATE_MISSING_NOTICE } from "@/lib/currency/wallet-money";
import { loadWalletView } from "@/features/cuenta/lib/wallet-view";
import { getCuentaSession } from "@/features/cuenta/lib/current-session";

export const dynamic = "force-dynamic";

/**
 * Resumen de `/cuenta` (AC-P1/P2): datos propios desde `getSession()` — nunca
 * ids ni correos del request. Sin caché (`force-dynamic` + `no-store` del proxy).
 * El saldo en billetera es el dato grande de la vista (dirección de arte §4/§13).
 */
export default function CuentaResumenPage() {
  return (
    <Suspense fallback={<SummaryFallback />}>
      <ResumenBody />
    </Suspense>
  );
}

async function ResumenBody() {
  const session = await getCuentaSession();
  if (!session) redirect("/login?next=/cuenta");

  const summary = await loadAccountSummary(getPool(), session.userId);
  if (!summary) redirect("/login?next=/cuenta");
  const view = await loadWalletView(getPool());

  return (
    <main
      data-testid="cuenta-resumen"
      className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-6 sm:px-6 sm:py-10"
    >
      <header className="space-y-1">
        <h1 className="text-h2 font-bold tracking-tight text-text">
          Hola{summary.fullName ? `, ${summary.fullName}` : ""}
        </h1>
        <p className="text-sm text-muted">{summary.email}</p>
      </header>

      <section
        aria-label="Resumen de cuenta"
        className="grid grid-cols-1 gap-4 sm:grid-cols-[1.4fr_1fr]"
      >
        <Panel className="flex flex-col">
          <p className="text-sm text-muted">Saldo en billetera</p>
          <p
            data-testid="cuenta-saldo"
            className="mt-2 text-display font-bold tabular-nums leading-none tracking-tight text-text"
          >
            {formatWalletAmount(summary.balanceUsd, view)}
          </p>
          {view.rateMissing ? (
            <p role="status" className="mt-3 text-sm text-muted">
              {WALLET_RATE_MISSING_NOTICE}
            </p>
          ) : null}
          <div className="mt-4">
            <Button href="/cuenta/billetera" variant="outline" size="md">
              Ver movimientos
            </Button>
          </div>
        </Panel>

        <Panel className="flex flex-col">
          <p className="text-sm text-muted">Órdenes</p>
          <p
            data-testid="cuenta-ordenes-count"
            className="mt-2 text-h1 font-bold tabular-nums leading-none tracking-tight text-text"
          >
            {summary.ordersCount}
          </p>
          <div className="mt-4">
            <Button href="/cuenta/ordenes" variant="outline" size="md">
              Ver órdenes
            </Button>
          </div>
        </Panel>
      </section>

      <Panel aria-labelledby="cuenta-ajustes-heading" className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 id="cuenta-ajustes-heading" className="text-h3 font-semibold text-text">
            Datos de la cuenta
          </h2>
          <p className="mt-1 text-sm text-muted">
            Nombre, teléfono, métodos de acceso y contraseña.
          </p>
        </div>
        <Button href="/cuenta/ajustes" variant="outline" size="md">
          Editar perfil y contraseña
        </Button>
      </Panel>
    </main>
  );
}

function SummaryFallback() {
  return (
    <div className="mx-auto w-full max-w-4xl space-y-4 px-4 py-6 sm:px-6 sm:py-10">
      <Skeleton className="h-8 w-56" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1.4fr_1fr]">
        <Skeleton className="h-44 w-full rounded-lg" />
        <Skeleton className="h-44 w-full rounded-lg" />
      </div>
      <Skeleton className="h-24 w-full rounded-lg" />
    </div>
  );
}
