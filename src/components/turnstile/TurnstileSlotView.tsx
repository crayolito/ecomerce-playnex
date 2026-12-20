import type { Ref } from "react";
import type { TurnstileWidgetStatus } from "./types";

export type TurnstileSlotViewProps = {
  siteKey: string | null;
  status?: TurnstileWidgetStatus;
  devInputId?: string;
  describedBy?: string;
  invalid?: boolean;
  devToken?: string;
  onDevTokenChange?: (value: string) => void;
  onRetry?: () => void;
  containerRef?: Ref<HTMLDivElement>;
  isProduction?: boolean;
};

const UNAVAILABLE_COPY =
  "La verificación anti-bot no está disponible. Intentá de nuevo más tarde.";

export function TurnstileSlotView({
  siteKey,
  status = "idle",
  devInputId = "turnstile-dev-token",
  describedBy,
  invalid = false,
  devToken = "",
  onDevTokenChange,
  onRetry,
  containerRef,
  isProduction = process.env.NODE_ENV === "production",
}: TurnstileSlotViewProps) {
  const usableSiteKey = siteKey?.trim() ? siteKey.trim() : null;

  if (usableSiteKey) {
    const busy = status === "idle" || status === "loading";
    return (
      <div
        ref={containerRef}
        data-testid="turnstile-widget"
        className="flex w-full min-h-[65px] flex-col items-center justify-center gap-2 overflow-hidden"
        aria-busy={busy ? "true" : undefined}
      >
        {busy ? (
          <p className="text-xs text-muted" role="status">
            Cargando verificación anti-bot…
          </p>
        ) : null}
        {status === "expired" ? (
          <p className="text-xs text-muted" aria-live="polite">
            La verificación venció. Se está renovando…
          </p>
        ) : null}
        {status === "error" ? (
          <div role="alert" className="flex flex-col items-center gap-2">
            <p className="text-xs text-danger">
              No se pudo completar la verificación anti-bot.
            </p>
            {onRetry ? (
              <button
                type="button"
                onClick={onRetry}
                className="min-h-11 rounded-lg border border-surface bg-bg px-3 text-xs font-medium text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
              >
                Reintentar verificación
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    );
  }

  if (isProduction) {
    return (
      <div
        data-testid="turnstile-unavailable"
        role="alert"
        className="flex min-h-[65px] w-full items-center justify-center rounded-lg border border-surface px-3 text-center"
      >
        <p className="text-xs leading-relaxed text-danger">{UNAVAILABLE_COPY}</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={devInputId} className="text-xs text-muted">
        Token Turnstile (solo desarrollo)
      </label>
      <input
        id={devInputId}
        data-testid="turnstile-token-input"
        type="text"
        autoComplete="off"
        value={devToken}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        onChange={(event) => onDevTokenChange?.(event.target.value)}
        className={[
          "min-h-11 w-full rounded-lg border bg-bg px-3 py-2 text-base text-text sm:text-sm",
          "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action",
          invalid ? "border-danger" : "border-surface",
        ].join(" ")}
      />
    </div>
  );
}
