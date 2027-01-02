import { redirect } from "next/navigation";
import {
  parsePaymentsWindow,
  type RawPaymentsSearchParams,
} from "@/features/admin/lib/payments-window-params";
import {
  DEFAULT_PAYMENT_SECTION_KEY,
  paymentSectionHref,
} from "@/features/admin/lib/payment-section-routes";
import { getSession } from "@/lib/session/get-session";

export const dynamic = "force-dynamic";

type AdminPaymentsPageProps = {
  searchParams: Promise<RawPaymentsSearchParams>;
};

/**
 * `/admin/pagos` no muestra una vista general que mezcle métodos: redirige al
 * apartado del primer método (Binance Pay) conservando la ventana elegida.
 * Cada método vive solo en su página (`/admin/pagos/<slug>`).
 */
export default async function AdminPaymentsPage({
  searchParams,
}: AdminPaymentsPageProps) {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "admin") redirect("/");

  const raw = await searchParams;
  const windowInput = parsePaymentsWindow(raw);
  const params = new URLSearchParams();
  if (windowInput.from && windowInput.to) {
    params.set("from", windowInput.from);
    params.set("to", windowInput.to);
  } else if (raw.days !== undefined) {
    params.set("days", String(windowInput.days));
  }

  redirect(paymentSectionHref(DEFAULT_PAYMENT_SECTION_KEY, params));
}
