import { redirect } from "next/navigation";
import {
  DEFAULT_PAYMENT_SECTION_KEY,
  paymentSectionHref,
} from "@/features/admin/lib/payment-section-routes";
import { getSession } from "@/lib/session/get-session";

export const dynamic = "force-dynamic";

/**
 * La configuración de pagos se movió al apartado de cada método: Binance Pay
 * en `/admin/pagos/binance-pay` y QR Boliviano en `/admin/pagos/qr-bob`.
 * Esta ruta legacy redirige al apartado de Binance Pay.
 */
export default async function AdminPagosConfigLegacyPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "admin") redirect("/");

  redirect(paymentSectionHref(DEFAULT_PAYMENT_SECTION_KEY));
}
