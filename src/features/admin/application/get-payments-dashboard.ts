import { z } from "zod";
import {
  AdminValidationError,
  runAdminRead,
  type ActionResult,
  type AdminDeps,
} from "../data/admin-mutation";
import {
  countPaidProductsBySection,
  countWalletTopups,
  PAID_PRODUCTS_PAGE_SIZE,
  PAYMENT_SECTION_KEYS,
  readPaidProductsBySectionPages,
  readPaymentsByMethod,
  readWalletTopupsPage,
  readWalletTopupsSummary,
  type PaidProductRow,
  type PaidProductsTableFilter,
  type PaymentSectionKey,
  type PaymentsByMethodRow,
  type WalletTopupRow,
  type WalletTopupsTableFilter,
} from "../data/payments-dashboard";
import {
  defaultEnterRequestScope,
  resolveAdminMetricsWindow,
} from "./get-dashboard-metrics";

export type PaymentsDashboardDeps = AdminDeps & {
  /** Hook de render de tests; en Next es `connection()` (no hay request en node:test). */
  enterRequestScope?: () => Promise<void>;
};

/** Estado de tabla (URL) que el servidor ya aplicó para una sección. */
export type PaymentsTableState = {
  q: string;
  sort: string | null;
  dir: "asc" | "desc";
  facets: Record<string, string[]>;
  cols: string[] | null;
};

export type PaymentsTableInput = {
  q?: string;
  sort?: string | null;
  dir?: "asc" | "desc";
  facets?: Record<string, string[]>;
  cols?: string[] | null;
};

export type PaymentSectionDTO = {
  key: PaymentSectionKey;
  methodCode: string | null;
  title: string;
  paymentCount: number;
  totalBob: string;
  products: PaidProductRow[];
  productsTotal: number;
  page: number;
  pageSize: number;
  table: PaymentsTableState;
};

export type WalletTopupsSectionDTO = {
  count: number;
  totalBob: string;
  items: WalletTopupRow[];
  itemsTotal: number;
  page: number;
  pageSize: number;
  table: PaymentsTableState;
};

export type PaymentsDashboardDTO = {
  days: number;
  range: { from: string; to: string } | null;
  methods: PaymentsByMethodRow[];
  /** Secciones fijas (Binance Pay, QR Boliviano, Saldo tienda y otros) con paginación propia. */
  sections?: PaymentSectionDTO[];
  /** Recargas de saldo confirmadas en la ventana (compra de saldo por Binance). */
  walletTopups?: WalletTopupsSectionDTO;
  /** Compatibilidad con consumidores previos: primera página de cada sección. */
  products: PaidProductRow[];
  productsTotal: number;
  page: number;
  pageSize: number;
};

const pageSchema = z.number().int().min(1).max(100_000);

const SECTION_DEFS: ReadonlyArray<{
  key: PaymentSectionKey;
  methodCode: string | null;
  title: string;
}> = [
  { key: "binance_pay", methodCode: "binance_pay", title: "Binance Pay" },
  { key: "qr_bob", methodCode: "qr_bob", title: "QR Boliviano" },
  { key: "wallet", methodCode: "wallet", title: "Saldo de la tienda" },
  { key: "other", methodCode: null, title: "Sin método registrado u otros métodos" },
];

const PRIMARY_METHOD_CODES = new Set(["binance_pay", "qr_bob", "wallet"]);

const PRODUCT_SORT_KEYS = new Set([
  "productTitle",
  "quantity",
  "revenueBob",
  "costBob",
  "profitBob",
]);
const TOPUP_SORT_KEYS = new Set([
  "confirmedAt",
  "noteCode",
  "baseUsdt",
  "amountBob",
  "status",
]);
const PRODUCT_COST_FACETS = new Set(["has", "none"]);
const TOPUP_STATUS_FACETS = new Set(["confirmed", "late_confirmed"]);
const PRODUCT_COLUMN_IDS = new Set([
  "productTitle",
  "methodCode",
  "quantity",
  "revenueBob",
  "costBob",
  "profitBob",
]);
const TOPUP_COLUMN_IDS = new Set([
  "confirmedAt",
  "noteCode",
  "baseUsdt",
  "amountBob",
  "status",
]);
const MAX_QUERY_LENGTH = 100;
const MAX_FACET_VALUES = 20;

function cleanQuery(raw: string | undefined): string {
  return (raw ?? "").trim().slice(0, MAX_QUERY_LENGTH);
}

function cleanFacetList(raw: string[] | undefined, allowed?: Set<string>): string[] {
  const list = (raw ?? [])
    .map((value) => value.trim().slice(0, 64))
    .filter((value) => value.length > 0)
    .slice(0, MAX_FACET_VALUES);
  const unique = [...new Set(list)];
  return allowed ? unique.filter((value) => allowed.has(value)) : unique;
}

function cleanColumns(
  raw: string[] | null | undefined,
  allowed: Set<string>,
): string[] | null {
  if (raw == null) return null;
  const list = [
    ...new Set(raw.map((col) => col.trim()).filter((col) => allowed.has(col))),
  ];
  return list.length > 0 ? list : null;
}

function normalizeProductsTable(input: PaymentsTableInput | undefined): {
  state: PaymentsTableState;
  filter: PaidProductsTableFilter;
} {
  const q = cleanQuery(input?.q);
  const rawSort = input?.sort ?? null;
  const sort =
    rawSort && PRODUCT_SORT_KEYS.has(rawSort)
      ? (rawSort as NonNullable<PaidProductsTableFilter["sort"]>)
      : null;
  const dir: "asc" | "desc" = sort && input?.dir === "desc" ? "desc" : "asc";
  const cost = cleanFacetList(input?.facets?.cost, PRODUCT_COST_FACETS) as Array<
    "has" | "none"
  >;
  const methods = cleanFacetList(input?.facets?.method);
  const cols = cleanColumns(input?.cols, PRODUCT_COLUMN_IDS);
  const facets: Record<string, string[]> = {};
  if (cost.length > 0) facets.cost = cost;
  if (methods.length > 0) facets.method = methods;
  return {
    state: { q, sort, dir, facets, cols },
    filter: { q, sort, dir, cost, methods },
  };
}

function normalizeTopupsTable(input: PaymentsTableInput | undefined): {
  state: PaymentsTableState;
  filter: WalletTopupsTableFilter;
} {
  const q = cleanQuery(input?.q);
  const rawSort = input?.sort ?? null;
  const sort =
    rawSort && TOPUP_SORT_KEYS.has(rawSort)
      ? (rawSort as NonNullable<WalletTopupsTableFilter["sort"]>)
      : null;
  const dir: "asc" | "desc" = sort && input?.dir === "desc" ? "desc" : "asc";
  const statuses = cleanFacetList(input?.facets?.status, TOPUP_STATUS_FACETS) as Array<
    "confirmed" | "late_confirmed"
  >;
  const cols = cleanColumns(input?.cols, TOPUP_COLUMN_IDS);
  const facets: Record<string, string[]> = {};
  if (statuses.length > 0) facets.status = statuses;
  return {
    state: { q, sort, dir, facets, cols },
    filter: { q, sort, dir, statuses },
  };
}

const BIG_ZERO = BigInt(0);
const BIG_HUNDRED = BigInt(100);

function centsOf(value: string): bigint {
  const [whole = "0", fraction = ""] = value.split(".");
  const negative = whole.startsWith("-");
  const digits = whole.replace(/^-/, "");
  const cents =
    BigInt(digits || "0") * BIG_HUNDRED +
    BigInt(fraction.padEnd(2, "0").slice(0, 2) || "0");
  return negative ? -cents : cents;
}

function bobFromCents(cents: bigint): string {
  const negative = cents < BIG_ZERO;
  const abs = negative ? -cents : cents;
  const whole = abs / BIG_HUNDRED;
  const fraction = (abs % BIG_HUNDRED).toString().padStart(2, "0");
  return `${negative ? "-" : ""}${whole.toString()}.${fraction}`;
}

function sumBob(values: string[]): string {
  return bobFromCents(
    values.reduce((total, value) => total + centsOf(value), BIG_ZERO),
  );
}

function clampPage(requested: number | undefined, total: number, pageSize: number): number {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const candidate = pageSchema.safeParse(requested ?? 1);
  if (!candidate.success) {
    throw new AdminValidationError({
      page: candidate.error.issues.map((issue) => issue.code),
    });
  }
  return Math.min(candidate.data, pageCount);
}

/**
 * Borde de lectura de `/admin/pagos`: authz admin vía `runAdminRead`, ventana
 * validada igual que el dashboard y paginación por método aplicada en SQL.
 */
export async function getPaymentsDashboard(
  deps: PaymentsDashboardDeps,
  input: {
    days?: number;
    from?: string;
    to?: string;
    page?: number;
    pages?: Partial<Record<PaymentSectionKey, number>>;
    productsTable?: PaymentsTableInput;
    topupsTable?: PaymentsTableInput & { page?: number };
  } = {},
): Promise<ActionResult<PaymentsDashboardDTO>> {
  await (deps.enterRequestScope ?? defaultEnterRequestScope)();
  return runAdminRead(deps, "payments.dashboard.read", async (db) => {
    const parsedPage = pageSchema.safeParse(input.page ?? 1);
    if (!parsedPage.success) {
      throw new AdminValidationError({
        page: parsedPage.error.issues.map((issue) => issue.code),
      });
    }
    const parsedTopupsPage = pageSchema.safeParse(input.topupsTable?.page ?? 1);
    if (!parsedTopupsPage.success) {
      throw new AdminValidationError({
        page_topups: parsedTopupsPage.error.issues.map((issue) => issue.code),
      });
    }
    const requestedPages: Partial<Record<PaymentSectionKey, number>> = {};
    for (const key of PAYMENT_SECTION_KEYS) {
      const raw = input.pages?.[key];
      if (raw === undefined) continue;
      const parsed = pageSchema.safeParse(raw);
      if (!parsed.success) {
        throw new AdminValidationError({
          [`page_${key}`]: parsed.error.issues.map((issue) => issue.code),
        });
      }
      requestedPages[key] = parsed.data;
    }

    const resolved = resolveAdminMetricsWindow({
      days: input.days,
      from: input.from,
      to: input.to,
    });
    if (!resolved.ok) {
      throw new AdminValidationError({ days: resolved.days ?? ["invalid_range"] });
    }

    const pageSize = PAID_PRODUCTS_PAGE_SIZE;
    const productsTable = normalizeProductsTable(input.productsTable);
    const topupsTable = normalizeTopupsTable(input.topupsTable);

    const [methods, counts, topupsSummary, topupsTotal] = await Promise.all([
      readPaymentsByMethod(db, resolved.window),
      countPaidProductsBySection(db, resolved.window, productsTable.filter),
      readWalletTopupsSummary(db, resolved.window),
      countWalletTopups(db, resolved.window, topupsTable.filter),
    ]);

    const pages: Record<PaymentSectionKey, number> = {
      binance_pay: clampPage(requestedPages.binance_pay, counts.binance_pay, pageSize),
      qr_bob: clampPage(requestedPages.qr_bob, counts.qr_bob, pageSize),
      wallet: clampPage(requestedPages.wallet, counts.wallet, pageSize),
      other: clampPage(requestedPages.other, counts.other, pageSize),
    };
    const topupsPageCount = Math.max(1, Math.ceil(topupsTotal / pageSize));
    const topupsPage = Math.min(parsedTopupsPage.data, topupsPageCount);

    const [rows, topupItems] = await Promise.all([
      readPaidProductsBySectionPages(db, resolved.window, {
        limit: pageSize,
        offsets: {
          binance_pay: (pages.binance_pay - 1) * pageSize,
          qr_bob: (pages.qr_bob - 1) * pageSize,
          wallet: (pages.wallet - 1) * pageSize,
          other: (pages.other - 1) * pageSize,
        },
        filter: productsTable.filter,
      }),
      readWalletTopupsPage(
        db,
        resolved.window,
        { limit: pageSize, offset: (topupsPage - 1) * pageSize },
        topupsTable.filter,
      ),
    ]);

    const productsBySection: Record<PaymentSectionKey, PaidProductRow[]> = {
      binance_pay: [],
      qr_bob: [],
      wallet: [],
      other: [],
    };
    for (const { sectionKey, ...row } of rows) {
      productsBySection[sectionKey].push(row);
    }

    const otherMethods = methods.filter((method) => !PRIMARY_METHOD_CODES.has(method.methodCode));
    const sections: PaymentSectionDTO[] = [];
    for (const definition of SECTION_DEFS) {
      const summary =
        definition.key === "other"
          ? {
              paymentCount: otherMethods.reduce((total, method) => total + method.paymentCount, 0),
              totalBob: sumBob(otherMethods.map((method) => method.totalBob)),
            }
          : (() => {
              const found = methods.find((method) => method.methodCode === definition.methodCode);
              return {
                paymentCount: found?.paymentCount ?? 0,
                totalBob: found?.totalBob ?? "0.00",
              };
            })();
      // S4: el apartado sin método/otros solo aparece si hay algo que mostrar.
      if (definition.key === "other" && counts.other === 0 && summary.paymentCount === 0) {
        continue;
      }
      sections.push({
        key: definition.key,
        methodCode: definition.methodCode,
        title: definition.title,
        paymentCount: summary.paymentCount,
        totalBob: summary.totalBob,
        products: productsBySection[definition.key],
        productsTotal: counts[definition.key],
        page: pages[definition.key],
        pageSize,
        table: productsTable.state,
      });
    }

    const productsTotal = sections.reduce((total, section) => total + section.productsTotal, 0);
    const legacyPage = Math.min(parsedPage.data, Math.max(1, Math.ceil(productsTotal / pageSize)));

    return {
      days: resolved.days,
      range: resolved.range,
      methods,
      sections,
      walletTopups: {
        count: topupsSummary.count,
        totalBob: topupsSummary.totalBob,
        items: topupItems,
        itemsTotal: topupsTotal,
        page: topupsPage,
        pageSize,
        table: topupsTable.state,
      },
      products: sections.flatMap((section) => section.products),
      productsTotal,
      page: legacyPage,
      pageSize,
    };
  });
}
