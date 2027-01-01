import { z } from "zod";
import {
  AdminValidationError,
  runAdminRead,
  type ActionResult,
  type AdminDeps,
} from "../data/admin-mutation";
import {
  countPaidProducts,
  PAID_PRODUCTS_PAGE_SIZE,
  readPaidProducts,
  readPaymentsByMethod,
  type PaidProductRow,
  type PaymentsByMethodRow,
} from "../data/payments-dashboard";
import {
  defaultEnterRequestScope,
  resolveAdminMetricsWindow,
} from "./get-dashboard-metrics";

export type PaymentsDashboardDeps = AdminDeps & {
  /** Hook de render de tests; en Next es `connection()` (no hay request en node:test). */
  enterRequestScope?: () => Promise<void>;
};

export type PaymentsDashboardDTO = {
  days: number;
  range: { from: string; to: string } | null;
  methods: PaymentsByMethodRow[];
  products: PaidProductRow[];
  productsTotal: number;
  page: number;
  pageSize: number;
};

const pageSchema = z.number().int().min(1).max(100_000);

/**
 * Borde de lectura de `/admin/pagos`: authz admin vía `runAdminRead`, ventana
 * validada igual que el dashboard y paginación aplicada en SQL.
 */
export async function getPaymentsDashboard(
  deps: PaymentsDashboardDeps,
  input: { days?: number; from?: string; to?: string; page?: number } = {},
): Promise<ActionResult<PaymentsDashboardDTO>> {
  await (deps.enterRequestScope ?? defaultEnterRequestScope)();
  return runAdminRead(deps, "payments.dashboard.read", async (db) => {
    const parsedPage = pageSchema.safeParse(input.page ?? 1);
    if (!parsedPage.success) {
      throw new AdminValidationError({
        page: parsedPage.error.issues.map((issue) => issue.code),
      });
    }
    const resolved = resolveAdminMetricsWindow({
      days: input.days,
      from: input.from,
      to: input.to,
    });
    if (!resolved.ok) {
      throw new AdminValidationError({ days: resolved.days ?? ["invalid_range"] });
    }

    const methods = await readPaymentsByMethod(db, resolved.window);
    const productsTotal = await countPaidProducts(db, resolved.window);
    const pageSize = PAID_PRODUCTS_PAGE_SIZE;
    const pageCount = Math.max(1, Math.ceil(productsTotal / pageSize));
    const page = Math.min(parsedPage.data, pageCount);
    const products = await readPaidProducts(db, resolved.window, {
      limit: pageSize,
      offset: (page - 1) * pageSize,
    });

    return {
      days: resolved.days,
      range: resolved.range,
      methods,
      products,
      productsTotal,
      page,
      pageSize,
    };
  });
}
