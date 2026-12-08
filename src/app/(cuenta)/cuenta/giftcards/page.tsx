/**
 * `/cuenta/giftcards` — BLOQUEADO (V9, D15): depende de `canRevealOrderContent`
 * y `flattenForView` de Entrega (U0.5). No se muestran mocks: un placeholder
 * honesto es mejor que datos falsos para una cuenta real.
 */
export default function CuentaGiftcardsPage() {
  return (
    <main className="mx-auto w-full max-w-3xl space-y-3 px-4 py-6 sm:px-6 sm:py-10">
      <h1 className="text-2xl font-bold tracking-tight text-text sm:text-3xl">
        Giftcards
      </h1>
      <p className="rounded-xl bg-surface p-6 text-sm text-muted">
        Esta sección todavía no está disponible. Tus giftcards y códigos
        entregados van a aparecer acá cuando el módulo de entregas esté activo.
      </p>
    </main>
  );
}
