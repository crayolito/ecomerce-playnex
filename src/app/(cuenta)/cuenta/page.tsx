import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getPool } from "@/lib/db/pool";
import { loadAccountSummary } from "@/lib/account/queries/account-summary";
import { VerifyEmailBanner } from "@/features/cuenta/components/verify-email-banner";
import { formatBobAmount } from "@/features/cuenta/lib/format-bob";
import { getCuentaSession } from "@/features/cuenta/lib/current-session";

export const dynamic = "force-dynamic";

/**
 * Resumen de `/cuenta` (AC-P1/P2): datos propios desde `getSession()` — nunca
 * ids ni correos del request. Sin caché (`force-dynamic` + `no-store` del proxy).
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

  return (
    <main
      data-testid="cuenta-resumen"
      className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-6 sm:px-6 sm:py-10"
    >
      <header className="space-y-2">
        <h1 className="text-2xl font-bold tracking-tight text-text sm:text-3xl">
          Hola{summary.fullName ? `, ${summary.fullName}` : ""}
        </h1>
        <p className="text-sm text-muted">{summary.email}</p>
      </header>

      {summary.emailVerified ? null : <VerifyEmailBanner email={summary.email} />}

      <section
        aria-label="Resumen de cuenta"
        className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4"
      >
        <article className="rounded-xl bg-surface p-5 shadow-elevate-sm">
          <p className="text-sm text-muted">Saldo en billetera</p>
          <p
            data-testid="cuenta-saldo"
            className="mt-2 text-2xl font-semibold text-text"
          >
            {formatBobAmount(summary.balance)}
          </p>
          <Link
            href="/cuenta/billetera"
            className="mt-3 inline-flex min-h-11 items-center text-sm font-medium text-action-text hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            Ver movimientos
          </Link>
        </article>

        <article className="rounded-xl bg-surface p-5 shadow-elevate-sm">
          <p className="text-sm text-muted">Órdenes</p>
          <p
            data-testid="cuenta-ordenes-count"
            className="mt-2 text-2xl font-semibold text-text"
          >
            {summary.ordersCount}
          </p>
          <Link
            href="/cuenta/ordenes"
            className="mt-3 inline-flex min-h-11 items-center text-sm font-medium text-action-text hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            Ver órdenes
          </Link>
        </article>
      </section>

      <section aria-labelledby="cuenta-ajustes-heading" className="space-y-3">
        <h2 id="cuenta-ajustes-heading" className="text-base font-semibold text-text">
          Datos de la cuenta
        </h2>
        <Link
          href="/cuenta/ajustes"
          className="inline-flex min-h-11 items-center rounded-lg bg-surface px-4 text-sm font-medium text-text hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
        >
          Editar perfil y contraseña
        </Link>
      </section>
    </main>
  );
}

function SummaryFallback() {
  return (
    <div className="mx-auto w-full max-w-4xl space-y-4 px-4 py-6 sm:px-6 sm:py-10">
      <div className="h-8 w-56 rounded-md bg-surface" aria-hidden="true" />
      <div className="h-32 w-full rounded-xl bg-surface" aria-hidden="true" />
    </div>
  );
}
