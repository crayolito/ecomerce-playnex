import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { shopHomeMocks } from "../../../../../../../data/shop-home";
import { QrPaymentView } from "@/features/checkout/components/qr-payment-view";
import {
  readLastPayment,
  readOrderHeader,
} from "@/features/checkout/lib/order-read";
import { StoreFooter } from "@/features/shop-home/components/store-footer";
import { StoreHeader } from "@/features/shop-home/components/store-header";
import { getPool } from "@/lib/db/pool";
import { BusinessError } from "@/lib/errors/problem";

type QrPageProps = {
  params: Promise<{ token: string }>;
};

/**
 * Vista del QR por token (AC-SF-13): monto, referencia y vencimiento salen de
 * `payments`; cero constantes de mock. Es la única pantalla con token en `/checkout/pago`.
 */
export default function CheckoutPagoQrPage({ params }: QrPageProps) {
  const {
    walletBalanceCentavos,
    categories,
    activePromo,
    footerGroups,
    footerDescription,
    copyright,
  } = shopHomeMocks;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <StoreHeader
        categories={categories}
        currencyLabel={shopHomeMocks.currencyLabel}
        walletBalanceCentavos={walletBalanceCentavos}
        cartCount={0}
        activePromo={activePromo}
      />

      <main className="flex w-full flex-1 flex-col">
        <Suspense fallback={<QrFallback />}>
          <QrBody params={params} />
        </Suspense>
      </main>

      <StoreFooter
        description={footerDescription}
        groups={footerGroups}
        copyright={copyright}
      />
    </div>
  );
}

async function loadQrState(token: string) {
  try {
    const header = await readOrderHeader(getPool(), token);
    const payment = await readLastPayment(getPool(), header.orderId);
    return { order: header.order, payment };
  } catch (error) {
    if (error instanceof BusinessError) notFound();
    throw error;
  }
}

async function QrBody({ params }: QrPageProps) {
  const { token } = await params;
  const { order, payment } = await loadQrState(token);

  // Sin pago QR abierto no hay nada que mostrar: el detalle del pedido es la pantalla.
  if (!payment || payment.methodCode !== "qr_bob") redirect(`/pedido/${token}`);
  // Pago ya confirmado: el QR dejó de tener sentido.
  if (payment.status === "confirmed") redirect(`/pedido/${token}`);

  return (
    <QrPaymentView
      token={token}
      amount={payment.amountExpected}
      currency={payment.currency}
      publicCode={order.publicCode}
      paymentId={payment.paymentId}
      displayPayload={payment.displayPayload ?? ""}
      expiresAt={payment.expiresAt}
      paymentStatus={payment.status}
    />
  );
}

function QrFallback() {
  return (
    <div
      className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-8 sm:px-6"
      aria-busy="true"
      aria-live="polite"
    >
      <div className="h-8 w-64 rounded-md bg-surface" />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_380px]">
        <div className="h-72 rounded-2xl bg-surface" />
        <div className="h-48 rounded-2xl bg-surface" />
      </div>
    </div>
  );
}
