/**
 * `/cuenta/soporte-garantias` — BLOQUEADO (V11, D15): depende de las tablas
 * `conversations`/`messages` de Entrega-Chat. Sin mocks: no se inventan
 * solicitudes ni canales (WhatsApp salió del alcance en la enmienda 2).
 */
export default function CuentaSoporteGarantiasPage() {
  return (
    <main className="mx-auto w-full max-w-3xl space-y-3 px-4 py-6 sm:px-6 sm:py-10">
      <h1 className="text-2xl font-bold tracking-tight text-text sm:text-3xl">
        Soporte y garantías
      </h1>
      <p className="rounded-xl bg-surface p-6 text-sm text-muted">
        Esta sección todavía no está disponible. Cuando el módulo de soporte
        esté activo, vas a poder abrir y seguir tus solicitudes desde acá.
      </p>
    </main>
  );
}
