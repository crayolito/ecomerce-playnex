"use client";

import type { ContrastEvaluation } from "@/lib/theme/contrast";
import { themeToCssVars } from "@/lib/theme/emission";
import type { HexColor, ThemeDefinition } from "@/lib/theme/tokens";

type AdminThemePreviewProps = {
  theme: ThemeDefinition;
  actionText: HexColor;
  contrast: ContrastEvaluation;
};

function ContrastRows({ contrast }: { contrast: ContrastEvaluation }) {
  return (
    <>
      {contrast.text.map((row) => (
        <tr key={row.pair} className="border-t border-surface">
          <th scope="row" className="px-2 py-1.5 text-left font-medium text-text">
            {row.pair}
          </th>
          <td className="px-2 py-1.5 tabular-nums text-text">
            {row.ratio === null ? "—" : row.ratio.toFixed(2)}
          </td>
          <td className="px-2 py-1.5 tabular-nums text-muted">
            {row.threshold.toFixed(1)}
          </td>
          <td className={row.pass ? "px-2 py-1.5 text-success" : "px-2 py-1.5 text-danger"}>
            {row.pass ? "Cumple" : "No cumple"}
          </td>
        </tr>
      ))}
      {contrast.ui.map((row) => (
        <tr key={row.pair} className="border-t border-surface">
          <th scope="row" className="px-2 py-1.5 text-left font-medium text-text">
            {row.pair}
          </th>
          <td className="px-2 py-1.5 tabular-nums text-text">
            {row.ratio === null ? "—" : row.ratio.toFixed(2)}
          </td>
          <td className="px-2 py-1.5 tabular-nums text-muted">
            {row.threshold.toFixed(1)}
          </td>
          <td className={row.pass ? "px-2 py-1.5 text-success" : "px-2 py-1.5 text-danger"}>
            {row.pass ? "Cumple" : "No cumple"}
          </td>
        </tr>
      ))}
    </>
  );
}

/** Vista previa acotada (T2): las variables se scopean a este contenedor. */
export function AdminThemePreview({ theme, actionText, contrast }: AdminThemePreviewProps) {
  return (
    <section aria-label="Vista previa y contraste del tema" className="flex flex-col gap-4">
      <div
        data-testid="admin-theme-preview"
        data-chrome="sample"
        style={themeToCssVars(theme, actionText)}
        className="overflow-hidden rounded-xl border border-surface bg-bg p-4 font-sans text-text sm:p-5"
      >
        <div aria-hidden="true" className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-base font-semibold text-text">PlayNexStore</span>
            <span className="rounded-full bg-brand px-2.5 py-1 text-xs font-medium text-text">
              Selección de marca
            </span>
          </div>
          <p className="text-sm leading-relaxed text-text">
            Texto principal de muestra para revisar la legibilidad y la fuente activa.
          </p>
          <p className="text-sm leading-relaxed text-muted">
            Texto secundario y ayudas contextuales del sitio.
          </p>
          <div className="rounded-lg bg-surface p-4 shadow-elevate-sm">
            <p className="text-sm font-medium text-text">Tarjeta sobre superficie</p>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              Contenido de ejemplo dentro de una card del catálogo.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <span className="inline-flex min-h-11 items-center justify-center rounded-lg bg-action px-4 text-sm font-medium text-text">
                Comprar ahora
              </span>
              <span className="inline-flex min-h-11 items-center text-sm font-medium text-action-text underline">
                Ver detalles del envío
              </span>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
              <span className="text-success">Listo para entregar</span>
              <span className="text-warning">Revisión pendiente</span>
              <span className="text-danger">No disponible</span>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="rounded-full border border-success/40 bg-success/10 px-2.5 py-1 text-xs font-medium text-success">
                Pedido confirmado
              </span>
              <span className="rounded-full border border-warning/40 bg-warning/10 px-2.5 py-1 text-xs font-medium text-warning">
                En preparación
              </span>
              <span className="rounded-full border border-danger/40 bg-danger/10 px-2.5 py-1 text-xs font-medium text-danger">
                Cancelado
              </span>
            </div>
            <div className="mt-3 flex min-h-11 items-center rounded-lg border border-surface bg-bg px-3 text-sm text-muted">
              Campo de ejemplo (input)
            </div>
            <span className="mt-3 inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-medium text-action-text outline outline-2 outline-offset-2 outline-action">
              Foco visible
            </span>
          </div>
          <div className="flex flex-wrap gap-2 text-xs text-muted">
            <span className="rounded bg-bg px-2 py-1">bg</span>
            <span className="rounded bg-surface px-2 py-1">surface</span>
            <span className="rounded bg-action px-2 py-1 text-text">action</span>
            <span className="rounded px-2 py-1 text-action-text">action-text</span>
          </div>
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-surface">
        <table className="w-full min-w-[420px] border-collapse text-left text-sm">
          <caption className="px-3 py-2 text-left text-base font-semibold text-text">
            Ratios de contraste (14 pares de texto · 2 pares de UI no-texto)
          </caption>
          <thead className="bg-surface text-xs uppercase tracking-wide text-muted">
            <tr>
              <th scope="col" className="px-2 py-2">Par</th>
              <th scope="col" className="px-2 py-2">Ratio</th>
              <th scope="col" className="px-2 py-2">Umbral</th>
              <th scope="col" className="px-2 py-2">Estado</th>
            </tr>
          </thead>
          <tbody>
            <ContrastRows contrast={contrast} />
          </tbody>
        </table>
      </div>
      <p aria-live="polite" className="text-xs leading-relaxed text-muted">
        Texto: {contrast.textPassed}/{contrast.textTotal} pares ≥ 4.5 · UI no-texto:{" "}
        {contrast.uiPassed}/{contrast.uiTotal} pares ≥ 3.0.
      </p>
    </section>
  );
}
