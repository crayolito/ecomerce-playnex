import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import {
  getPaymentsDashboard,
  type PaymentSectionDTO,
} from "@/features/admin/application/get-payments-dashboard";
import {
  getPaymentConfigView,
  type PaymentConfigView,
} from "@/features/admin/application/get-payment-config-view";
import { listPaymentQrVersions } from "@/features/admin/application/list-payment-qr-versions";
import { listPendingQrPayments } from "@/features/admin/application/list-pending-qr-payments";
import { AdminPaymentConfigView } from "@/features/admin/components/admin-payment-config-view";
import { AdminPaymentMethodView } from "@/features/admin/components/admin-payment-method-view";
import { AdminPendingQrPanel } from "@/features/admin/components/admin-pending-qr-panel";
import { ConfigAlert } from "@/features/admin/components/admin-config-cards";
import { PAID_PRODUCTS_PAGE_SIZE } from "@/features/admin/data/payments-dashboard";
import { adminDeps } from "@/features/admin/data/admin-runtime";
import { ADMIN_PAGE_CLASS } from "@/features/admin/lib/admin-ui";
import { parseTableSearchParams } from "@/features/admin/lib/table-search-params";
import type { PaymentQrHistoryPage } from "@/features/admin/lib/payment-config-ui";
import {
  PAYMENT_SECTION_TITLES,
  paymentSectionKeyFromSlug,
  type PaymentSectionKey,
} from "@/features/admin/lib/payment-section-routes";
import {
  parsePaymentsPage,
  parsePaymentsWindow,
  type PaymentsWindowInput,
} from "@/features/admin/lib/payments-window-params";
import { getPool } from "@/lib/db/pool";
import type { ActionErrorShape } from "@/lib/errors/action-error";
import { PAYMENT_CONFIG_UNAVAILABLE, defaultTitleForCode } from "@/lib/errors/codes";
import { BusinessError } from "@/lib/errors/problem";
import { getSession, getSessionContext } from "@/lib/session/get-session";

export const dynamic = "force-dynamic";

type ConfigurableMethod = "binance_pay" | "qr_bob";

type MethodConfigState =
  | { ok: true; config: PaymentConfigView; initialHistory: PaymentQrHistoryPage | null }
  | { ok: false; error: ActionErrorShape["error"] };

type AdminPaymentMethodPageProps = {
  params: Promise<{ method: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** Código + título + correlación; sin stack ni SQL. */
function PaymentMethodLoadError({
  error,
  title,
}: {
  error: ActionErrorShape["error"];
  title: string;
}) {
  return (
    <main data-testid="admin-pagos" className={ADMIN_PAGE_CLASS}>
      <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">
        {title}
      </h1>
      <ConfigAlert tone="error">
        No se pudieron cargar los pagos ({error.code}:{" "}
        {defaultTitleForCode(error.code)} · ref. {error.correlationId}).
      </ConfigAlert>
    </main>
  );
}

function MethodConfigLoadError({
  method,
  error,
}: {
  method: ConfigurableMethod;
  error: ActionErrorShape["error"];
}) {
  return (
    <section
      aria-label={`Configuración de ${PAYMENT_SECTION_TITLES[method]}`}
      className="space-y-3 rounded-xl border border-surface bg-bg p-4 sm:p-5"
    >
      <h2 className="text-xl font-semibold tracking-tight text-text">
        Configuración de {PAYMENT_SECTION_TITLES[method]}
      </h2>
      <ConfigAlert tone="error">
        No se pudo cargar la configuración de pagos ({error.code}:{" "}
        {defaultTitleForCode(error.code)} · ref. {error.correlationId}).
      </ConfigAlert>
    </section>
  );
}

function PendingQrFallback() {
  return (
    <section
      aria-busy="true"
      aria-label="Cargando pagos por confirmar"
      className="space-y-4 rounded-xl bg-surface p-4 shadow-elevate-sm sm:p-5"
    >
      <div className="h-6 w-48 animate-pulse rounded-lg bg-bg" />
      <div className="h-24 animate-pulse rounded-lg bg-bg" />
    </section>
  );
}

/** Código + título + correlación; sin stack, SQL ni internals. */
function PendingQrLoadError({ error }: { error: ActionErrorShape["error"] }) {
  return (
    <section
      aria-labelledby="pending-qr-error-title"
      className="space-y-4 rounded-xl bg-surface p-4 shadow-elevate-sm sm:p-5"
    >
      <h2
        id="pending-qr-error-title"
        className="text-xl font-semibold tracking-tight text-text"
      >
        Pagos por confirmar
      </h2>
      <ConfigAlert tone="error">
        No se pudieron cargar los pagos QR pendientes ({error.code}:{" "}
        {defaultTitleForCode(error.code)} · ref. {error.correlationId}).
      </ConfigAlert>
    </section>
  );
}

async function PendingQrData() {
  const result = await listPendingQrPayments(adminDeps());
  if (!result.ok) return <PendingQrLoadError error={result.error} />;
  return (
    <AdminPendingQrPanel
      initial={{ items: result.data.items, nextCursor: result.data.nextCursor }}
      count={result.data.total}
    />
  );
}

async function loadMethodConfig(method: ConfigurableMethod): Promise<MethodConfigState> {
  try {
    const config = await getPaymentConfigView({ db: getPool(), env: process.env });
    let initialHistory: PaymentQrHistoryPage | null = null;
    if (method === "binance_pay") {
      const history = await listPaymentQrVersions(
        { methodCode: "binance_pay" },
        {
          getSessionContext,
          getIp: async () => (await headers()).get("x-forwarded-for"),
          pool: getPool(),
        },
      );
      initialHistory = history.ok
        ? { items: history.data.items, nextCursor: history.data.nextCursor }
        : null;
    }
    return { ok: true, config, initialHistory };
  } catch {
    const error = new BusinessError(PAYMENT_CONFIG_UNAVAILABLE);
    console.error("payment method config load failed", {
      correlationId: error.correlationId,
    });
    return { ok: false, error };
  }
}

function emptySectionOf(method: PaymentSectionKey): PaymentSectionDTO {
  return {
    key: method,
    methodCode: method === "other" ? null : method,
    title: PAYMENT_SECTION_TITLES[method],
    paymentCount: 0,
    totalBob: "0.00",
    products: [],
    productsTotal: 0,
    page: 1,
    pageSize: PAID_PRODUCTS_PAGE_SIZE,
    table: { q: "", sort: null, dir: "asc", facets: {}, cols: null },
  };
}

function toSearchParams(
  raw: Record<string, string | string[] | undefined>,
): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(raw)) {
    const single = Array.isArray(value) ? value[0] : value;
    if (single !== undefined) params.set(key, single);
  }
  return params;
}

async function PaymentMethodData({
  method,
  windowInput,
  page,
  tableParams,
}: {
  method: PaymentSectionKey;
  windowInput: PaymentsWindowInput;
  page: number;
  tableParams: URLSearchParams;
}) {
  const configurableMethod: ConfigurableMethod | null =
    method === "binance_pay" || method === "qr_bob" ? method : null;
  const productsTable = parseTableSearchParams(tableParams, "");
  const topupsTable = parseTableSearchParams(tableParams, "rt");

  const [result, configState] = await Promise.all([
    getPaymentsDashboard(adminDeps(), {
      ...windowInput,
      pages: { [method]: page },
      productsTable: {
        q: productsTable.q,
        sort: productsTable.sort,
        dir: productsTable.dir,
        facets: productsTable.facets,
        cols: productsTable.cols,
      },
      topupsTable: {
        q: topupsTable.q,
        sort: topupsTable.sort,
        dir: topupsTable.dir,
        facets: topupsTable.facets,
        cols: topupsTable.cols,
        page: topupsTable.page,
      },
    }),
    configurableMethod
      ? loadMethodConfig(configurableMethod)
      : Promise.resolve(null),
  ]);

  if (!result.ok) {
    return (
      <PaymentMethodLoadError
        error={result.error}
        title={PAYMENT_SECTION_TITLES[method]}
      />
    );
  }
  const section =
    result.data.sections?.find((candidate) => candidate.key === method) ??
    emptySectionOf(method);

  let configSlot: ReactNode = null;
  if (configurableMethod && configState) {
    configSlot = configState.ok ? (
      <AdminPaymentConfigView
        config={configState.config}
        initialHistory={configState.initialHistory}
        onlyMethod={configurableMethod}
        pendingQr={
          configurableMethod === "qr_bob" ? (
            <Suspense fallback={<PendingQrFallback />}>
              <PendingQrData />
            </Suspense>
          ) : undefined
        }
      />
    ) : (
      <MethodConfigLoadError
        method={configurableMethod}
        error={configState.error}
      />
    );
  }

  return (
    <AdminPaymentMethodView data={result.data} section={section}>
      {configSlot}
    </AdminPaymentMethodView>
  );
}

function PaymentMethodFallback() {
  return (
    <div className={ADMIN_PAGE_CLASS} aria-busy="true" aria-live="polite">
      <span className="sr-only">Cargando los pagos…</span>
      <div className="h-8 w-48 animate-pulse rounded-lg bg-surface" />
      <div className="h-64 animate-pulse rounded-xl bg-surface" />
    </div>
  );
}

/**
 * `/admin/pagos/[method]`: página propia de un método de pago (Binance Pay,
 * QR Boliviano, Saldo de la tienda u otros) con solo lo que le corresponde:
 * productos pagados, recargas (solo Binance Pay) y su configuración / QR.
 * `params` y `searchParams` se resuelven dentro del Suspense que exige
 * `cacheComponents`; authz en servidor y slug desconocido ⇒ 404 genérica.
 */
export default function AdminPaymentMethodPage({
  params,
  searchParams,
}: AdminPaymentMethodPageProps) {
  return (
    <Suspense fallback={<PaymentMethodFallback />}>
      <PaymentMethodContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function PaymentMethodContent({
  params,
  searchParams,
}: AdminPaymentMethodPageProps) {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "admin") redirect("/");

  const { method: slug } = await params;
  const method = paymentSectionKeyFromSlug(slug);
  if (method === null) notFound();

  const raw = await searchParams;
  const windowInput = parsePaymentsWindow(raw);
  const page = parsePaymentsPage(raw.page);
  const tableParams = toSearchParams(raw);

  return (
    <PaymentMethodData
      method={method}
      windowInput={windowInput}
      page={page}
      tableParams={tableParams}
    />
  );
}
