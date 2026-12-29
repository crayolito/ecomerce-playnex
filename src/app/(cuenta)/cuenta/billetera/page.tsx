import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getPool } from "@/lib/db/pool";
import { loadAccountWallet } from "@/lib/account/queries/account-wallet";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClassName } from "@/components/ui/button";
import { Panel } from "@/components/ui/surface";
import { Skeleton } from "@/components/ui/skeleton";
import {
  formatWalletAmount,
  formatWalletEntry,
  WALLET_RATE_MISSING_NOTICE,
} from "@/lib/currency/wallet-money";
import { loadWalletView } from "@/features/cuenta/lib/wallet-view";
import { walletEntryTypeLabel } from "@/features/cuenta/lib/wallet-topup-presentation";
import { getCuentaSession } from "@/features/cuenta/lib/current-session";
import { getOpenWalletTopupForUser } from "@/features/payments/lib/wallet-topup";
import { WalletTopupPanel } from "./wallet-topup-panel";

export const dynamic = "force-dynamic";

type BilleteraPageProps = {
  searchParams: Promise<{ cursor?: string }>;
};

/**
 * `/cuenta/billetera`: saldo, recarga Binance (solo sesión) y movimientos.
 * `balanceUsd` es string formateado en servidor. El token de una recarga abierta
 * no se persiste: la tarjeta pendiente lo reemite con el refresh del servidor.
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

  const pool = getPool();
  const [wallet, openTopup, view] = await Promise.all([
    loadAccountWallet(pool, session.userId, params.cursor),
    getOpenWalletTopupForUser(pool, session.userId),
    loadWalletView(pool),
  ]);

  return (
    <main
      data-testid="cuenta-billetera"
      className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-6 sm:px-6 sm:py-10"
    >
      <header className="space-y-1">
        <h1 className="text-h2 font-bold tracking-tight text-text">Billetera</h1>
        <p className="text-sm text-muted">Saldo y movimientos de tu cuenta.</p>
      </header>

      <Panel className="flex flex-col">
        <p className="text-sm text-muted">Saldo disponible</p>
        <p
          data-testid="wallet-balance"
          className="mt-2 text-display font-bold tabular-nums leading-none tracking-tight text-text"
        >
          {formatWalletAmount(wallet.balanceUsd, view)}
        </p>
        {view.rateMissing ? (
          <p role="status" className="mt-3 text-sm text-muted">
            {WALLET_RATE_MISSING_NOTICE}
          </p>
        ) : null}
      </Panel>

      <WalletTopupPanel
        view={view}
        openTopup={
          openTopup
            ? { amountBob: openTopup.amountBob, baseUsdt: openTopup.baseUsdt, status: openTopup.status }
            : null
        }
      />

      <section aria-labelledby="wallet-ledger-heading" className="space-y-3">
        <h2 id="wallet-ledger-heading" className="text-h3 font-semibold text-text">
          Movimientos
        </h2>
        {wallet.ledger.length === 0 ? (
          <div data-testid="wallet-ledger-empty">
            <Panel className="flex flex-col items-start gap-3">
              <div>
                <p className="text-base font-semibold text-text">
                  Tu billetera todavía no tiene movimientos
                </p>
                <p className="mt-1 max-w-md text-sm text-muted">
                  Aquí verás tus recargas, reembolsos y ajustes de tus compras. Puedes
                  pagar directo con QR o Binance Pay y recibir reembolsos a este saldo.
                </p>
              </div>
              <Button href="/catalogo" variant="primary" size="md">
                Explorar catálogo
              </Button>
            </Panel>
          </div>
        ) : (
          <ul className="flex flex-col gap-2">
            {wallet.ledger.map((entry) => {
              const money = formatWalletEntry(entry, view);
              return (
                <li
                  key={entry.id}
                  data-testid="wallet-ledger-entry"
                  className="flex flex-wrap items-baseline justify-between gap-2 rounded-md border border-white/10 bg-surface px-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-text">
                      {walletEntryTypeLabel(entry.type)}
                      {money.historical ? (
                        <Badge className="ml-2">Histórico</Badge>
                      ) : null}
                    </p>
                    <p className="text-xs text-muted">
                      {new Date(entry.createdAt).toLocaleDateString("es-BO")}
                      {entry.ref ? ` · ${entry.ref}` : ""}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-semibold tabular-nums text-text">
                      {money.amount}
                    </p>
                    <p className="text-xs tabular-nums text-muted">
                      Saldo: {money.balanceAfter}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {wallet.nextCursor ? (
          <Link
            href={`/cuenta/billetera?cursor=${encodeURIComponent(wallet.nextCursor)}`}
            className={buttonClassName("outline", "md", "self-center")}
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
      <Skeleton className="h-8 w-40" />
      <Skeleton className="h-36 w-full rounded-lg" />
      <Skeleton className="h-24 w-full rounded-lg" />
    </div>
  );
}
