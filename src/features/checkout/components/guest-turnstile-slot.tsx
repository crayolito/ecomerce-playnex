"use client";

type GuestTurnstileSlotProps = {
  onToken: (token: string) => void;
};

/**
 * Slot de Turnstile para invitado. El widget real se monta con site key (env NO VERIFICADO).
 * Sin site key: el input de prueba permite ejercitar el flujo en DEV (server sigue fail-closed).
 */
export function GuestTurnstileSlot({ onToken }: GuestTurnstileSlotProps) {
  return (
    <div
      data-testid="turnstile-slot"
      className="rounded-2xl bg-surface p-3.5 shadow-elevate-md sm:p-4"
    >
      <p className="text-sm font-semibold text-text">Verificación anti-bot</p>
      <p className="mt-1 text-xs text-muted">
        Completá el captcha para crear el pedido como invitado.
      </p>
      <label className="mt-3 block text-xs text-muted" htmlFor="turnstile-dev-token">
        Token Turnstile
      </label>
      <input
        id="turnstile-dev-token"
        data-testid="turnstile-token-input"
        type="text"
        autoComplete="off"
        className="mt-1 w-full rounded-lg border border-surface bg-bg px-3 py-2 text-sm text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
        onChange={(e) => onToken(e.target.value.trim())}
      />
    </div>
  );
}
