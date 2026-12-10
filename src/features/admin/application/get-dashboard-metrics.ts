import { z } from "zod";
import {
  AdminValidationError,
  runAdminRead,
  type ActionResult,
  type AdminDeps,
} from "../data/admin-mutation";
import { readDashboardMetrics, type DashboardMetrics } from "../data/metrics";

export type DashboardDeps = AdminDeps & {
  /** Hook de render de tests; en Next es `connection()` (no hay request en node:test). */
  enterRequestScope?: () => Promise<void>;
};

export type DashboardDTO = DashboardMetrics & { days: number };

/** Parámetro de servidor: 1..365, fuera de rango ⇒ `VALIDATION_FAILED` (AC-DASH-1). */
const dashboardInputSchema = z.strictObject({
  days: z.number().int().min(1).max(365).default(30),
});

/**
 * Borde de la lectura: `connection()` saca la consulta del prerender y equivale a
 * `no-store`; reemplaza a `unstable_noStore`
 * (node_modules/next/dist/docs/01-app/03-api-reference/04-functions/connection.md).
 * Vive acá y no en `data/metrics.ts`: la SQL no conoce Next.
 */
async function defaultEnterRequestScope(): Promise<void> {
  // Import dinámico: node:test no resuelve el subpath ESM de Next y en tests se
  // inyecta `enterRequestScope`. En Next, `connection()` existe siempre.
  const { connection } = await import("next/server");
  await connection();
}

export async function getDashboardMetrics(
  deps: DashboardDeps,
  input: { days?: number } = {},
): Promise<ActionResult<DashboardDTO>> {
  await (deps.enterRequestScope ?? defaultEnterRequestScope)();
  return runAdminRead(deps, "dashboard.read", async (db) => {
    const parsed = dashboardInputSchema.safeParse(input);
    if (!parsed.success) {
      throw new AdminValidationError({
        days: parsed.error.issues.map((issue) => issue.code),
      });
    }
    const metrics = await readDashboardMetrics(db, { days: parsed.data.days });
    return { ...metrics, days: parsed.data.days };
  });
}
