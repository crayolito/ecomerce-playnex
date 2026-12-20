import { supportMocks } from "../../../../data/support";
import { SupportChannelsSection } from "@/features/support/components/support-channels-section";
import { buildSupportChannels } from "@/features/support/lib/support-channels";
import { getSupportContact, getManualAlertMinutes } from "@/features/entrega/data/settings";
import { getPool } from "@/lib/db/pool";
import type { SupportChannel } from "../../../../data/support.types";

// El contacto de soporte se lee de `store_settings` en cada request: sin esto el build
// prerenderiza la página y exige BD (B-5 / D-2). También evita congelar el contacto en el HTML.
export const dynamic = "force-dynamic";

export default async function SupportPage() {
  const { copy } = supportMocks;
  const pool = getPool();
  const [support, alertMinutes] = await Promise.all([
    getSupportContact(pool),
    getManualAlertMinutes(pool),
  ]);
  const { whatsappHref, emailHref } = buildSupportChannels(support);

  // AC-A4-01: los canales salen solo de `store_settings` (NULL = no se inventa).
  const channels: SupportChannel[] = [];
  if (whatsappHref) {
    channels.push({
      id: "whatsapp",
      icon: "whatsapp",
      tag: "Respuesta inmediata",
      title: "WhatsApp",
      description:
        "Escríbenos y te respondemos por el canal que ya usas todos los días.",
      buttonLabel: "Escribir por WhatsApp",
      variant: "external-link",
      href: whatsappHref,
    });
  }
  if (emailHref) {
    channels.push({
      id: "email",
      icon: "mail",
      tag: "Correo",
      title: "Correo",
      description: "Escríbenos y te respondemos a la brevedad.",
      buttonLabel: "Escribir por correo",
      variant: "external-link",
      href: emailHref,
    });
  }

  return (
    <div className="flex flex-1 flex-col">
      <section
        aria-labelledby="support-heading"
        className="mx-auto w-full max-w-6xl px-4 pb-8 pt-8 sm:px-6 sm:pb-12 sm:pt-14"
      >
        <div className="max-w-2xl text-left">
          <h1
            id="support-heading"
            className="text-h1 font-bold tracking-tight text-text"
          >
            {copy.title}
          </h1>
          <p className="mt-3 text-base leading-relaxed text-muted">
            {copy.subtitle}
          </p>
        </div>
      </section>

      <SupportChannelsSection channels={channels} />

      <section
        aria-label="Información útil"
        className="mx-auto w-full max-w-6xl px-4 pb-14 sm:px-6"
      >
        <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
          <div className="flex flex-col gap-2 rounded-lg border border-white/10 bg-surface p-5 sm:p-6">
            <h2 className="text-h3 font-semibold tracking-tight text-text">
              Tiempos de entrega
            </h2>
            <p className="text-base leading-relaxed text-muted">
              Los pedidos se procesan en el orden en que se confirman. Si una
              entrega manual pasa de{" "}
              <span className="font-semibold text-text tabular-nums">
                {alertMinutes} minutos
              </span>{" "}
              sin completarse, el pedido entra a revisión.
            </p>
          </div>

          <div className="flex flex-col gap-2 rounded-lg border border-white/10 bg-surface p-5 sm:p-6">
            <h2 className="text-h3 font-semibold tracking-tight text-text">
              Si un código no funciona
            </h2>
            <p className="text-base leading-relaxed text-muted">
              Escríbenos con tu número de pedido y el detalle del error.
              Revisamos el estado de la entrega y te indicamos cómo seguir.
            </p>
          </div>

          <div className="flex flex-col gap-2 rounded-lg border border-white/10 bg-surface p-5 sm:p-6">
            <h2 className="text-h3 font-semibold tracking-tight text-text">
              Garantía y reembolsos
            </h2>
            {/* TODO(dev): publicar la política escrita de garantía y reembolso. */}
            <p className="text-base leading-relaxed text-muted">
              TODO(dev): falta publicar la política de garantía y reembolso.
              Cuando la publiques, este bloque muestra el plazo y cómo se
              solicita.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
