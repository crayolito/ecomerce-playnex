import { Suspense } from "react";
import { connection } from "next/server";
import { OrderRecoverClient } from "@/features/checkout/components/order-recover-client";
import { resolveTurnstileSiteKey } from "@/features/checkout/lib/turnstile/site-key";

/**
 * Página de recuperación de pedidos de invitado (AC-SF-19). Formulario accesible
 * (label real, error por `aria-describedby`) + listado de hasta 10 pedidos.
 * Request-time dentro del Suspense para resolver la site key en cada request.
 */
export default function PedidoRecuperarPage() {
  return (
    <Suspense fallback={<RecoverFallback />}>
      <RecoverBody />
    </Suspense>
  );
}

async function RecoverBody() {
  await connection();
  const turnstileSiteKey = resolveTurnstileSiteKey();
  return <OrderRecoverClient turnstileSiteKey={turnstileSiteKey} />;
}

function RecoverFallback() {
  return (
    <div
      className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-4 py-8 sm:px-6"
      aria-busy="true"
      aria-live="polite"
    >
      <div className="h-8 w-56 rounded-md bg-surface" />
      <div className="h-11 rounded-lg bg-surface" />
      <div className="h-24 rounded-2xl bg-surface" />
    </div>
  );
}
