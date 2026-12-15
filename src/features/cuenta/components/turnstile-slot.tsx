"use client";

import { TurnstileWidget } from "@/components/turnstile";

type TurnstileSlotProps = {
  siteKey: string | null;
  onToken: (token: string) => void;
  resetKey?: number;
  showError: boolean;
  errorId: string;
  description?: string;
};

/**
 * Slot de Turnstile (registro y recuperación). Delega en el widget compartido
 * `TurnstileWidget`; conserva tarjeta, testid, copy y error accesible.
 */
export function TurnstileSlot({
  siteKey,
  onToken,
  resetKey,
  showError,
  errorId,
  description = "Completá el captcha para continuar.",
}: TurnstileSlotProps) {
  return (
    <div data-testid="turnstile-slot" className="rounded-lg border border-surface p-3">
      <p className="text-sm font-medium text-text">Verificación anti-bot</p>
      <p className="mt-1 text-xs leading-relaxed text-muted">{description}</p>
      <div className="mt-3">
        <TurnstileWidget
          siteKey={siteKey}
          onToken={onToken}
          resetKey={resetKey}
          devInputId="turnstile-token"
          describedBy={showError ? errorId : undefined}
          invalid={showError}
        />
      </div>
      {showError ? (
        <p id={errorId} role="alert" className="mt-1 text-xs text-action-text">
          Completá la verificación anti-bot.
        </p>
      ) : null}
    </div>
  );
}
