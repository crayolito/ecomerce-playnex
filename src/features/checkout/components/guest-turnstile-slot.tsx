"use client";

import { TurnstileWidget } from "@/components/turnstile";

type GuestTurnstileSlotProps = {
  siteKey: string | null;
  onToken: (token: string) => void;
  resetKey?: number;
};

/**
 * Slot de Turnstile para invitado (checkout y recuperar pedidos). Conserva la
 * tarjeta y el testid históricos; el widget real compartido se monta adentro.
 */
export function GuestTurnstileSlot({
  siteKey,
  onToken,
  resetKey,
}: GuestTurnstileSlotProps) {
  return (
    <div
      data-testid="turnstile-slot"
      className="rounded-2xl bg-surface p-3.5 shadow-elevate-md sm:p-4"
    >
      <p className="text-sm font-semibold text-text">Verificación anti-bot</p>
      <p className="mt-1 text-xs text-muted">
        Completa el captcha para crear el pedido como invitado.
      </p>
      <div className="mt-3">
        <TurnstileWidget
          siteKey={siteKey}
          onToken={onToken}
          resetKey={resetKey}
          devInputId="turnstile-dev-token"
        />
      </div>
    </div>
  );
}
