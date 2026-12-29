"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/surface";
import type { AccountGiftcardDTO, DeliveryContentFieldDTO } from "@/lib/account/dto/types";

type RevealState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; fields: DeliveryContentFieldDTO[] }
  | { status: "error"; reason: "session" | "generic" };

/**
 * Lista de contenido digital entregado (AC-P5/AC-P6). El contenido NO viene en
 * el payload de la lista: se pide por ítem, solo para el ítem clickeado, contra
 * `POST /api/account/deliveries/:id/content` (que delega en el `DeliveryContentPort`
 * de Entrega). La lista en sí no autoriza ni descifra nada.
 */
export function GiftcardsList({ giftcards }: { giftcards: AccountGiftcardDTO[] }) {
  return (
    <ul className="flex flex-col gap-3" data-testid="cuenta-giftcards">
      {giftcards.map((giftcard) => (
        <GiftcardCard key={giftcard.orderItemId} giftcard={giftcard} />
      ))}
    </ul>
  );
}

function GiftcardCard({ giftcard }: { giftcard: AccountGiftcardDTO }) {
  const [state, setState] = useState<RevealState>({ status: "idle" });
  const panelId = `giftcard-content-${giftcard.orderItemId}`;
  const open = state.status === "ready";

  async function handleReveal() {
    if (open) {
      setState({ status: "idle" });
      return;
    }
    setState({ status: "loading" });
    try {
      const response = await fetch(
        `/api/account/deliveries/${encodeURIComponent(giftcard.orderItemId)}/content`,
        { method: "POST", headers: { accept: "application/json" } },
      );
      if (response.status === 401) {
        setState({ status: "error", reason: "session" });
        return;
      }
      if (!response.ok) {
        setState({ status: "error", reason: "generic" });
        return;
      }
      const body = (await response.json()) as {
        data?: { fields?: DeliveryContentFieldDTO[] };
      };
      setState({ status: "ready", fields: body.data?.fields ?? [] });
    } catch {
      setState({ status: "error", reason: "generic" });
    }
  }

  const busy = state.status === "loading";

  return (
    <li data-testid="cuenta-giftcard">
      <Panel as="article" className="flex flex-col gap-3">
        <div>
          <p className="text-base font-semibold text-text">
            {giftcard.productTitle}
          </p>
          <p className="text-sm text-muted">
            {giftcard.hideVariant ? (
              `Cantidad: ${giftcard.quantity}`
            ) : (
              <>{giftcard.variantName} × {giftcard.quantity}</>
            )}
          </p>
          <p className="mt-1 text-xs text-muted">
            Entregado el {formatDate(giftcard.deliveredAt)}
          </p>
        </div>

        <div>
          <Button
            type="button"
            onClick={handleReveal}
            disabled={busy}
            aria-expanded={open}
            aria-controls={panelId}
            variant={open ? "outline" : "primary"}
            size="md"
          >
            {busy ? "Abriendo…" : open ? "Ocultar contenido" : "Ver contenido"}
          </Button>
        </div>

        {state.status === "error" ? (
          <p role="alert" className="text-sm text-danger">
            {state.reason === "session"
              ? "Tu sesión venció. Vuelve a iniciar sesión."
              : "No pudimos abrir el contenido. Prueba de nuevo en unos minutos."}
          </p>
        ) : null}

        <div id={panelId} aria-live="polite">
          {state.status === "ready" ? (
            state.fields.length === 0 ? (
              <p className="text-sm text-muted">El contenido no tiene datos para mostrar.</p>
            ) : (
              <dl
                className="flex flex-col gap-2 rounded-md border border-white/10 bg-bg p-4"
                data-testid="cuenta-giftcard-content"
              >
                {state.fields.map((field, index) => (
                  <div key={`${field.label}-${index}`} className="flex flex-col gap-0.5 sm:flex-row sm:gap-2">
                    <dt className="text-xs text-muted sm:w-40 sm:shrink-0">{field.label}</dt>
                    <dd className="break-all font-mono text-sm text-text">{field.value}</dd>
                  </div>
                ))}
              </dl>
            )
          ) : null}
        </div>
      </Panel>
    </li>
  );
}

/** Fecha corta en es-BO sin depender del locale del navegador. */
function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("es-BO", { day: "2-digit", month: "2-digit", year: "numeric" });
}
