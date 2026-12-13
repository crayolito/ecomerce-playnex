import { Suspense } from "react";
import { redirect } from "next/navigation";
import { listCustomersAction } from "@/features/admin/actions/customer-actions";
import { ConfigAlert } from "@/features/admin/components/admin-config-cards";
import { AdminCustomersView } from "@/features/admin/components/admin-customers-view";
import type { CustomerRole, CustomerStatus } from "@/features/admin/application/list-customers";
import { ADMIN_PAGE_CLASS } from "@/features/admin/lib/admin-ui";
import { defaultTitleForCode } from "@/lib/errors/codes";
import { getSession } from "@/lib/session/get-session";

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;

function single(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function parseRole(value: string | undefined): CustomerRole | undefined {
  return value === "customer" || value === "reseller" || value === "admin" ? value : undefined;
}

function parseStatus(value: string | undefined): CustomerStatus | undefined {
  return value === "active" || value === "suspended" ? value : undefined;
}

function CustomersFallback() {
  return (
    <div className={ADMIN_PAGE_CLASS} aria-busy="true">
      <div className="h-8 w-40 animate-pulse rounded-lg bg-surface" />
      <div className="h-12 animate-pulse rounded-xl bg-surface" />
      <div className="h-64 animate-pulse rounded-xl bg-surface" />
    </div>
  );
}

/** AC-CLI-1/2/8: lectura real con filtros de la URL; errores por `code`, sin `detail`. */
async function CustomersData({
  searchParams,
  actorUserId,
}: {
  searchParams: SearchParams;
  actorUserId: string;
}) {
  const q = single(searchParams.q)?.trim() ?? "";
  const role = parseRole(single(searchParams.role));
  const status = parseStatus(single(searchParams.status));
  const cursor = single(searchParams.cursor) ?? "";

  const customers = await listCustomersAction({
    q: q === "" ? undefined : q,
    role,
    status,
    cursor: cursor === "" ? undefined : cursor,
    limit: 25,
  });

  if (!customers.ok) {
    return (
      <div className={ADMIN_PAGE_CLASS}>
        <ConfigAlert tone="error">
          No se pudieron cargar los clientes ({customers.error.code}:{" "}
          {defaultTitleForCode(customers.error.code)} · ref. {customers.error.correlationId}).
        </ConfigAlert>
      </div>
    );
  }

  return (
    <AdminCustomersView
      initial={customers.data}
      filters={{ q, role: role ?? "", status: status ?? "", cursor }}
      actorUserId={actorUserId}
    />
  );
}

/**
 * `/admin/clientes` (AC-CLI-01..05). Authz del layout + defensa en profundidad:
 * sin sesión `/login`, rol no-admin `/`.
 */
export default async function AdminClientesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "admin") redirect("/");

  const params = await searchParams;

  return (
    <Suspense fallback={<CustomersFallback />}>
      <CustomersData searchParams={params} actorUserId={session.userId} />
    </Suspense>
  );
}
