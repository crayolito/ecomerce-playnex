import { z } from "zod";
import {
  AdminValidationError,
  runAdminRead,
  type ActionResult,
  type AdminDeps,
} from "../data/admin-mutation";
import {
  readDashboardMetrics,
  type DashboardMetrics,
  type MetricsWindow,
} from "../data/metrics";

export type DashboardDeps = AdminDeps & {
  /** Hook de render de tests; en Next es `connection()` (no hay request en node:test). */
  enterRequestScope?: () => Promise<void>;
};

export type DashboardDTO = DashboardMetrics & {
  days: number;
  /** Rango personalizado `YYYY-MM-DD`; `null` cuando la ventana es por días. */
  range: { from: string; to: string } | null;
};

/** Días de la ventana por defecto (pedido del dev: 7 días). */
export const DEFAULT_DASHBOARD_DAYS = 7;

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Parámetro de servidor: 1..365, fuera de rango ⇒ `VALIDATION_FAILED` (AC-DASH-1). */
const dashboardInputSchema = z
  .strictObject({
    days: z.number().int().min(1).max(365).default(DEFAULT_DASHBOARD_DAYS),
    from: z.string().regex(ISO_DATE_RE).optional(),
    to: z.string().regex(ISO_DATE_RE).optional(),
  })
  .refine((value) => (value.from === undefined) === (value.to === undefined), {
    message: "from y to van juntos",
    path: ["from"],
  });

type ParsedInput = z.output<typeof dashboardInputSchema>;

/** Días inclusivos entre dos fechas ISO; `null` si una fecha no existe o el orden es inválido. */
export function inclusiveRangeDays(from: string, to: string): number | null {
  const fromMs = Date.parse(`${from}T00:00:00.000Z`);
  const toMs = Date.parse(`${to}T00:00:00.000Z`);
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs)) return null;
  // Rechaza fechas que Date.parse normaliza (p. ej. 2026-02-31).
  if (new Date(fromMs).toISOString().slice(0, 10) !== from) return null;
  if (new Date(toMs).toISOString().slice(0, 10) !== to) return null;
  if (toMs < fromMs) return null;
  return Math.round((toMs - fromMs) / 86_400_000) + 1;
}

/**
 * Borde de la lectura: `connection()` saca la consulta del prerender y equivale a
 * `no-store`; reemplaza a `unstable_noStore`
 * (node_modules/next/dist/docs/01-app/03-api-reference/04-functions/connection.md).
 * Vive acá y no en `data/metrics.ts`: la SQL no conoce Next.
 */
export async function defaultEnterRequestScope(): Promise<void> {
  // Import dinámico: node:test no resuelve el subpath ESM de Next y en tests se
  // inyecta `enterRequestScope`. En Next, `connection()` existe siempre.
  const { connection } = await import("next/server");
  await connection();
}

function resolveWindow(parsed: ParsedInput):
  | { ok: true; window: MetricsWindow; days: number; range: { from: string; to: string } | null }
  | { ok: false; days?: string[] } {
  if (parsed.from !== undefined && parsed.to !== undefined) {
    const span = inclusiveRangeDays(parsed.from, parsed.to);
    if (span === null || span > 365) {
      return { ok: false, days: [span === null ? "invalid_range" : "too_big"] };
    }
    return {
      ok: true,
      window: { kind: "range", from: parsed.from, to: parsed.to },
      days: span,
      range: { from: parsed.from, to: parsed.to },
    };
  }
  return {
    ok: true,
    window: { kind: "days", days: parsed.days },
    days: parsed.days,
    range: null,
  };
}

export type ResolvedAdminMetricsWindow =
  | { ok: true; window: MetricsWindow; days: number; range: { from: string; to: string } | null }
  | { ok: false; days?: string[] };

/** Validación compartida de la ventana admin (`?days=` o `?from=&to=`) con Zod. */
export function resolveAdminMetricsWindow(input: {
  days?: number;
  from?: string;
  to?: string;
}): ResolvedAdminMetricsWindow {
  const parsed = dashboardInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      days: parsed.error.issues.map((issue) => issue.code),
    };
  }
  return resolveWindow(parsed.data);
}

export async function getDashboardMetrics(
  deps: DashboardDeps,
  input: { days?: number; from?: string; to?: string } = {},
): Promise<ActionResult<DashboardDTO>> {
  await (deps.enterRequestScope ?? defaultEnterRequestScope)();
  return runAdminRead(deps, "dashboard.read", async (db) => {
    const resolved = resolveAdminMetricsWindow(input);
    if (!resolved.ok) {
      throw new AdminValidationError({ days: resolved.days ?? ["invalid_range"] });
    }
    const metrics = await readDashboardMetrics(db, resolved.window);
    return { ...metrics, days: resolved.days, range: resolved.range };
  });
}
