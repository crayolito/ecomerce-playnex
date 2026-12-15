import { formatRemaining } from "../../order-confirmation/lib/expiry-countdown";
import type { FixedQrView } from "../lib/contract";

type QrCodeDisplayProps = {
  /** Payload determinístico del pago (`payments.qr_payload`): se muestra tal cual. */
  displayPayload: string;
  /** QR fijo de un pago `fixed_qr` (U7); si viene, reemplaza al payload de texto. */
  fixedQr?: FixedQrView | null;
  /** Segundos restantes ya calculados con el reloj inyectado; `null` = todavía sin tick. */
  remainingSeconds: number | null;
  expired: boolean;
};

/**
 * Código de pago + countdown (AC-SF-13). Presentacional puro: no lee el reloj, no hace
 * fetch y no inventa una imagen de QR que el proveedor manual no entrega.
 * Para `fixed_qr` muestra la imagen determinística servida desde Cloudinary (U7).
 */
export function QrCodeDisplay({
  displayPayload,
  fixedQr = null,
  remainingSeconds,
  expired,
}: QrCodeDisplayProps) {
  return (
    <div data-testid="qr-code-display" className="flex flex-col items-center gap-4">
      <div className="w-full max-w-md rounded-2xl border border-surface bg-surface p-4 shadow-elevate-sm sm:p-5">
        {fixedQr ? (
          <>
            <p className="text-xs font-medium uppercase tracking-wide text-muted">
              Escaneá este código QR
            </p>
            {/* URL determinística de Cloudinary armada en servidor; nunca HTML crudo. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              data-testid="qr-fixed-image"
              src={fixedQr.src}
              alt="Código QR para realizar el pago"
              width={320}
              height={320}
              loading="eager"
              decoding="async"
              className="mx-auto mt-2 h-auto w-full max-w-xs rounded-xl bg-white p-2"
            />
          </>
        ) : (
          <>
            <p className="text-xs font-medium uppercase tracking-wide text-muted">
              Código de pago
            </p>
            <p className="mt-2 break-all font-mono text-sm leading-relaxed text-text select-all">
              {displayPayload}
            </p>
          </>
        )}
      </div>

      {expired ? (
        <p
          data-testid="qr-expired"
          role="status"
          className="inline-flex items-center gap-2 rounded-full border border-danger/40 bg-danger/10 px-4 py-2 text-sm font-semibold text-danger"
        >
          El pago expiró
        </p>
      ) : remainingSeconds === null ? (
        <p
          data-testid="qr-countdown"
          className="inline-flex items-center gap-2 rounded-full border border-surface bg-surface px-4 py-2 text-lg font-semibold tabular-nums text-text shadow-elevate-sm sm:text-xl"
          aria-live="polite"
        >
          {/* Primer render (servidor e hidratación): sin `Date.now()` ni mismatch. */}
          <span>—</span>
        </p>
      ) : (
        <p
          data-testid="qr-countdown"
          className="inline-flex items-center gap-2 rounded-full border border-surface bg-surface px-4 py-2 text-lg font-semibold tabular-nums text-text shadow-elevate-sm sm:text-xl"
          aria-live="polite"
        >
          <CountdownClockIcon />
          <span>{formatRemaining(remainingSeconds)}</span>
        </p>
      )}
    </div>
  );
}

function CountdownClockIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0 text-action-text"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}
