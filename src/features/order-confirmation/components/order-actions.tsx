import Link from "next/link";
import {
  buildWhatsAppHref,
  WHATSAPP_PHONE_NUMBER,
} from "../../../../data/support";
import {
  ACCOUNT_CTA_CLASS,
  ACCOUNT_SECONDARY_CTA_CLASS,
} from "@/features/account/lib/account-ui";

type OrderActionsProps = {
  orderNumero: string;
};

export function OrderActions({ orderNumero }: OrderActionsProps) {
  const supportHref = buildWhatsAppHref(
    WHATSAPP_PHONE_NUMBER,
    `Hola Playnex, necesito ayuda con mi pedido #${orderNumero}`,
  );

  return (
    <nav
      data-testid="order-actions"
      aria-label="Acciones del pedido"
      className="flex flex-col gap-3 sm:flex-row sm:flex-wrap"
    >
      <Link
        href="/cuenta/ordenes"
        className={`${ACCOUNT_SECONDARY_CTA_CLASS} w-full sm:w-auto`}
        data-testid="order-action-orders"
      >
        Ver mis compras
      </Link>
      <Link
        href="/catalogo"
        className={`${ACCOUNT_SECONDARY_CTA_CLASS} w-full sm:w-auto`}
        data-testid="order-action-catalog"
      >
        Seguir comprando
      </Link>
      <a
        href={supportHref}
        target="_blank"
        rel="noopener noreferrer"
        className={`${ACCOUNT_CTA_CLASS} w-full sm:w-auto`}
        data-testid="order-action-support"
      >
        Contactar soporte
      </a>
    </nav>
  );
}
