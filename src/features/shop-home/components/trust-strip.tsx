import Link from "next/link";
import {
  BinanceIcon,
  ClockIcon,
  HelpIcon,
  QrIcon,
  WalletIcon,
} from "@/components/ui/icons";
import type { PaymentMethod } from "../../../../data/shop-home.types";

type TrustStripProps = {
  /** Métodos de pago habilitados en `payment_methods` (nombre visible). */
  paymentMethods?: readonly PaymentMethod[];
  /** Minutos reales del proceso manual (`store_settings.manual_fulfillment_alert_minutes`). */
  manualAlertMinutes?: number | null;
  /** Canal real de soporte (WhatsApp configurado en `store_settings`). */
  supportWhatsapp?: string | null;
  supportEmail?: string | null;
};

function PaymentGlyph({ method }: { method: PaymentMethod }) {
  const key = `${method.id} ${method.name}`.toLowerCase();
  if (key.includes("binance")) return <BinanceIcon size={20} />;
  if (key.includes("qr")) return <QrIcon size={20} />;
  if (key.includes("wallet") || key.includes("saldo") || key.includes("billetera")) {
    return <WalletIcon size={20} />;
  }
  return <WalletIcon size={20} />;
}

/**
 * Franja de confianza con datos operativos reales (dirección de arte §1, §3):
 * reemplaza las 3 cards de "Por qué elegirnos". Cada dato sale de la BD
 * (métodos habilitados, minutos del aviso manual, WhatsApp de soporte); si un
 * dato no existe, su bloque no se inventa.
 */
export function TrustStrip({
  paymentMethods = [],
  manualAlertMinutes = null,
  supportWhatsapp = null,
  supportEmail = null,
}: TrustStripProps) {
  const hasSupport = Boolean(supportWhatsapp) || Boolean(supportEmail);
  const hasAny = paymentMethods.length > 0 || manualAlertMinutes !== null || hasSupport;
  if (!hasAny) return null;

  return (
    <section
      aria-labelledby="trust-heading"
      data-testid="trust-strip"
      className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-12"
    >
      <div className="overflow-hidden rounded-lg bg-brand">
        <div className="grid gap-0 md:grid-cols-3">
          {paymentMethods.length > 0 ? (
            <div className="flex flex-col gap-3 border-b border-white/15 p-5 sm:p-6 md:border-b-0 md:border-r">
              <p
                id="trust-heading"
                className="text-xs font-medium text-text/70"
              >
                Formas de pago
              </p>
              <ul className="flex flex-col gap-2">
                {paymentMethods.map((method) => (
                  <li
                    key={method.id}
                    data-testid="trust-payment-method"
                    className="inline-flex items-center gap-2 text-sm font-medium text-text"
                  >
                    <span className="text-text" aria-hidden="true">
                      <PaymentGlyph method={method} />
                    </span>
                    {method.name}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {manualAlertMinutes !== null ? (
            <div className="flex flex-col gap-3 border-b border-white/15 p-5 sm:p-6 md:border-b-0 md:border-r">
              <p className="inline-flex items-center gap-2 text-xs font-medium text-text/70">
                <ClockIcon size={16} />
                Entrega
              </p>
              <p className="text-sm leading-relaxed text-text">
                <span className="block text-2xl font-bold tabular-nums leading-none">
                  {manualAlertMinutes} min
                </span>
                <span className="mt-2 block text-text/90">
                  es el máximo que puede tardar una entrega manual antes de que
                  revisemos el pedido.
                </span>
              </p>
            </div>
          ) : null}

          {hasSupport ? (
            <div className="flex flex-col gap-3 p-5 sm:p-6">
              <p className="inline-flex items-center gap-2 text-xs font-medium text-text/70">
                <HelpIcon size={16} />
                Soporte
              </p>
              <p className="text-sm leading-relaxed text-text/90">
                ¿Un código no funciona o tu pedido se demora? Escríbenos con tu
                número de pedido.
              </p>
              <div className="mt-auto flex flex-wrap gap-x-4 gap-y-1">
                {supportWhatsapp ? (
                  <a
                    href={supportWhatsapp}
                    rel="noopener noreferrer"
                    className="inline-flex min-h-11 items-center text-sm font-medium text-text underline underline-offset-4 transition-[filter] duration-150 ease-out hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
                  >
                    Escribir por WhatsApp
                  </a>
                ) : null}
                {supportEmail ? (
                  <a
                    href={`mailto:${supportEmail}`}
                    className="inline-flex min-h-11 items-center text-sm font-medium text-text underline underline-offset-4 transition-[filter] duration-150 ease-out hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
                  >
                    {supportEmail}
                  </a>
                ) : null}
              </div>
              <Link
                href="/soporte"
                className="inline-flex min-h-11 items-center text-sm font-medium text-text underline underline-offset-4 transition-[filter] duration-150 ease-out hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
              >
                Centro de ayuda
              </Link>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
