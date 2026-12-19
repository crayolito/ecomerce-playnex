import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getPool } from "@/lib/db/pool";
import { listRequests } from "@/features/chat/application/list-requests";
import { getCuentaSession } from "@/features/cuenta/lib/current-session";
import { SupportRequestsList } from "@/features/cuenta/components/support/support-requests-list";

export const dynamic = "force-dynamic";

/**
 * `/cuenta/soporte-garantias` (AC-P8): lista las solicitudes del usuario
 * consumiendo el lector público de Entrega-Chat (`listRequests` → `listByUser`).
 * Cuenta no duplica la query; cada solicitud enlaza al hilo real
 * `/cuenta/soporte-garantias/[id]`.
 *
 * Sin WhatsApp y sin modal de “crear ticket”: la creación de solicitudes es de
 * Entrega-Chat desde el detalle del pedido.
 */
export default function CuentaSoporteGarantiasPage() {
  return (
    <Suspense fallback={<SupportFallback />}>
      <SupportBody />
    </Suspense>
  );
}

async function SupportBody() {
  const session = await getCuentaSession();
  if (!session) redirect("/login?next=/cuenta/soporte-garantias");

  const requests = await listRequests(getPool(), {
    viewer: { kind: "user", userId: session.userId, role: session.role },
    limit: 20,
    offset: 0,
  });

  return (
    <main
      data-testid="cuenta-soporte-garantias"
      className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-6 sm:px-6 sm:py-10"
    >
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-text sm:text-3xl">
          Soporte y garantías
        </h1>
        <p className="text-sm text-muted">
          Tus solicitudes abiertas con el equipo. El detalle se abre desde el
          pedido correspondiente.
        </p>
      </header>

      <SupportRequestsList requests={requests} />
    </main>
  );
}

function SupportFallback() {
  return (
    <div className="mx-auto w-full max-w-4xl space-y-4 px-4 py-6 sm:px-6 sm:py-10">
      <div className="h-8 w-56 rounded-md bg-surface" aria-hidden="true" />
      <div className="h-20 w-full rounded-xl bg-surface" aria-hidden="true" />
      <div className="h-20 w-full rounded-xl bg-surface" aria-hidden="true" />
    </div>
  );
}
