import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getPool } from "@/lib/db/pool";
import { loadWalletView } from "@/features/cuenta/lib/wallet-view";
import { loadAccountWallet } from "@/lib/account/queries/account-wallet";
import { Skeleton } from "@/components/ui/skeleton";
import { WALLET_TOPUP_NOT_FOUND } from "@/lib/errors/codes";
import { BusinessError } from "@/lib/errors/problem";
import { WalletTopupView } from "@/features/cuenta/components/wallet-topup-view";
import { getCuentaSession } from "@/features/cuenta/lib/current-session";
import { readWalletTopupByToken } from "@/features/payments/lib/wallet-topup";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Recarga de saldo",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

type RecargaPageProps = {
  params: Promise<{ token: string }>;
};

/**
 * Pantalla de pago de una recarga (S4): ruta propia por token, `force-dynamic`
 * y lectura del estado desde la BD. Token desconocido/malformado → 404
 * genérico. El saldo de éxito se lee en el servidor desde la billetera.
 */
export default function CuentaBilleteraRecargaPage({ params }: RecargaPageProps) {
  return (
    <Suspense fallback={<RecargaFallback />}>
      <RecargaBody params={params} />
    </Suspense>
  );
}

async function RecargaBody({ params }: RecargaPageProps) {
  const session = await getCuentaSession();
  if (!session) redirect("/login?next=/cuenta/billetera");

  const { token } = await params;
  const pool = getPool();

  let topup: Awaited<ReturnType<typeof readWalletTopupByToken>>;
  try {
    topup = await readWalletTopupByToken(pool, token);
  } catch (error) {
    if (error instanceof BusinessError && error.code === WALLET_TOPUP_NOT_FOUND) {
      notFound();
    }
    throw error;
  }

  const wallet = await loadAccountWallet(pool, session.userId);
  const view = await loadWalletView(pool);

  return (
    <main data-testid="cuenta-billetera-recarga" className="w-full">
      <WalletTopupView
        token={token}
        initialTopup={topup}
        balanceUsd={wallet.balanceUsd}
        view={view}
      />
    </main>
  );
}

function RecargaFallback() {
  return (
    <div className="mx-auto w-full max-w-5xl space-y-4 px-4 py-6 sm:px-6 sm:py-10">
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-80 w-full rounded-lg" />
      <Skeleton className="h-24 w-full rounded-lg" />
    </div>
  );
}
