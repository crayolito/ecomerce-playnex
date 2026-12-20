import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getPool } from "@/lib/db/pool";
import { loadAccountWallet } from "@/lib/account/queries/account-wallet";
import { formatBobAmount } from "@/features/cuenta/lib/format-bob";
import { getCuentaSession } from "@/features/cuenta/lib/current-session";

export const dynamic = "force-dynamic";

type BilleteraPageProps = {
  searchParams: Promise<{ cursor?: string }>;
};

const ENTRY_TYPE_LABEL: Record<string, string> = {
  refund_credit: "Reembolso",
  purchase_debit: "Compra",
  purchase_reversal: "Reversión",
  admin_adjustment: "Ajuste",
};

/**
 * `/cuenta/billetera` (AC-P7, enmienda 2): SOLO lectura. Sin recarga, sin
 * denominaciones, sin monto manual. `balance` es string formateado en servidor.
 */
export default function CuentaBilleteraPage({ searchParams }: BilleteraPageProps) {
  return (
    <Suspense fallback={<WalletFallback />}>
      <BilleteraBody searchParams={searchParams} />
    </Suspense>
  );
}

async function BilleteraBody({ searchParams }: BilleteraPageProps) {
  const params = await searchParams;
  const session = await getCuentaSession();
  if (!session) redirect("/login?next=/cuenta/billetera");

  const wallet = await loadAccountWallet(getPool(), session.userId, params.cursor);

  return (
    <main
      data-testid="cuenta-billetera"
      className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-6 sm:px-6 sm:py-10"
    >
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-text sm:text-3xl">
          Billetera
        </h1>
        <p className="text-sm text-muted">Saldo y movimientos de tu cuenta.</p>
      </header>

      <section className="rounded-xl bg-surface p-5 shadow-elevate-sm">
        <p className="text-sm text-muted">Saldo disponible</p>
        <p data-testid="wallet-balance" className="mt-2 text-3xl font-semibold text-text">
          {formatBobAmount(wallet.balance)}
        </p>
      </section>

      <section aria-labelledby="wallet-ledger-heading" className="space-y-3">
        <h2 id="wallet-ledger-heading" className="text-base font-semibold text-text">
          Movimientos
        </h2>
        {wallet.ledger.length === 0 ? (
          <div
            data-testid="wallet-ledger-empty"
            className="rounded-xl bg-surface p-6 text-center"
          >
            <p className="text-sm font-semibold text-text">
              Tu billetera todavía no tiene movimientos
            </p>
            <p className="mx-auto mt-1 max-w-md text-sm text-muted">
              Aquí verás los reembolsos y ajustes de tus compras. Puedes pagar
              directo con QR o Binance Pay y recibir reembolsos a este saldo.
            </p>
            <Link
              href="/catalogo"
              className="mt-4 inline-flex min-h-11 items-center justify-center rounded-lg bg-action px-4 text-sm font-semibold text-text hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
            >
              Explorar catálogo
            </Link>
          </div>
        ) : (
          <ul className="flex flex-col gap-2">
            {wallet.ledger.map((entry) => (
              <li
                key={entry.id}
                data-testid="wallet-ledger-entry"
                className="flex flex-wrap items-baseline justify-between gap-2 rounded-xl bg-surface p-4"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-text">
                    {ENTRY_TYPE_LABEL[entry.type] ?? entry.type}
                  </p>
                  <p className="text-xs text-muted">
                    {new Date(entry.createdAt).toLocaleDateString("es-BO")}
                    {entry.ref ? ` · ${entry.ref}` : ""}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-semibold text-text">
                    {formatBobAmount(entry.amount)}
                  </p>
                  <p className="text-xs text-muted">
                    Saldo: {formatBobAmount(entry.balanceAfter)}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
        {wallet.nextCursor ? (
          <Link
            href={`/cuenta/billetera?cursor=${encodeURIComponent(wallet.nextCursor)}`}
            className="inline-flex min-h-11 items-center justify-center rounded-lg border border-surface px-4 text-sm font-medium text-text hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            Ver más
          </Link>
        ) : null}
      </section>
    </main>
  );
}

function WalletFallback() {
  return (
    <div className="mx-auto w-full max-w-4xl space-y-4 px-4 py-6 sm:px-6 sm:py-10">
      <div className="h-8 w-40 rounded-md bg-surface" aria-hidden="true" />
      <div className="h-28 w-full rounded-xl bg-surface" aria-hidden="true" />
    </div>
  );
}
