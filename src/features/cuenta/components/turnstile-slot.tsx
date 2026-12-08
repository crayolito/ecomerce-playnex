"use client";

type TurnstileSlotProps = {
  onToken: (token: string) => void;
  showError: boolean;
  errorId: string;
  description?: string;
};

/**
 * Slot de Turnstile (registro y recuperación). El widget real se monta con la
 * site key (env NO VERIFICADO en `.env.example`); sin site key el input permite
 * ejercitar el flujo en DEV y el servidor sigue fail-closed (`CAPTCHA_FAILED`).
 * Mismo patrón que `checkout/components/guest-turnstile-slot.tsx`.
 */
export function TurnstileSlot({
  onToken,
  showError,
  errorId,
  description = "Completá el captcha para continuar.",
}: TurnstileSlotProps) {
  return (
    <div data-testid="turnstile-slot" className="rounded-lg border border-surface p-3">
      <p className="text-sm font-medium text-text">Verificación anti-bot</p>
      <p className="mt-1 text-xs leading-relaxed text-muted">{description}</p>
      <label className="mt-3 block text-xs text-muted" htmlFor="turnstile-token">
        Token Turnstile
      </label>
      <input
        id="turnstile-token"
        data-testid="turnstile-token-input"
        type="text"
        autoComplete="off"
        aria-invalid={showError || undefined}
        aria-describedby={showError ? errorId : undefined}
        className={[
          "mt-1 min-h-11 w-full rounded-lg border bg-bg px-3 py-2 text-sm text-text",
          "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action",
          showError ? "border-action" : "border-surface",
        ].join(" ")}
        onChange={(event) => onToken(event.target.value.trim())}
      />
      {showError ? (
        <p id={errorId} role="alert" className="mt-1 text-xs text-action">
          Completá la verificación anti-bot.
        </p>
      ) : null}
    </div>
  );
}
