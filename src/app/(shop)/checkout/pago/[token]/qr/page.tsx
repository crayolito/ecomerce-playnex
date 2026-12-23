import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { BinancePaymentView } from "@/features/checkout/components/binance-payment-view";
import { QrPaymentView } from "@/features/checkout/components/qr-payment-view";
import {
  readLastPayment,
  readOrderHeader,
} from "@/features/checkout/lib/order-read";
import { getPool } from "@/lib/db/pool";
import { BusinessError } from "@/lib/errors/problem";
import { readCurrencyPreference } from "@/lib/currency/read-currency";

type QrPageProps = {
  params: Promise<{ token: string }>;
};

/**
 * Vista del QR por token (AC-SF-13): monto, referencia y vencimiento salen de
 * `payments`; cero constantes de mock. Es la única pantalla con token en `/checkout/pago`.
 */
export default function CheckoutPagoQrPage({ params }: QrPageProps) {
  return (
    <Suspense fallback={<QrFallback />}>
      <QrBody params={params} />
    </Suspense>
  );
}

async function loadQrState(token: string) {
  try {
    const viewCurrency = await readCurrencyPreference();
    const header = await readOrderHeader(getPool(), token, viewCurrency);
    const payment = await readLastPayment(getPool(), header.orderId, {
      fxRateToBob: header.fxRateToBob,
      viewCurrency: header.order.displayCurrency,
    });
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
  const hasFixedQr =
    payment?.methodCode === "binance_pay" && payment.fixedQr !== null;
  if (!payment || (payment.methodCode !== "qr_bob" && !hasFixedQr)) {
    redirect(`/pedido/${token}`);
  }
  // Pago ya confirmado (o confirmado tardío): el QR dejó de tener sentido.
  if (payment.status === "confirmed" || payment.status === "late_confirmed") {
    redirect(`/pedido/${token}`);
  }

  if (
    payment.methodCode === "binance_pay" &&
    payment.fixedQr !== null &&
    payment.noteCode !== null
  ) {
    return (
      <BinancePaymentView
        token={token}
        amount={payment.amountExpected}
        currency={payment.currency}
        displayAmount={payment.displayAmountExpected}
        displayCurrency={payment.displayCurrency}
        publicCode={order.publicCode}
        paymentId={payment.paymentId}
        fixedQr={payment.fixedQr}
        noteCode={payment.noteCode}
        expiresAt={payment.expiresAt}
        paymentStatus={payment.status}
        orderStatus={order.status}
      />
    );
  }

  return (
    <QrPaymentView
      token={token}
      amount={payment.displayAmountExpected}
      currency={payment.displayCurrency}
      publicCode={order.publicCode}
      paymentId={payment.paymentId}
      displayPayload={payment.displayPayload ?? ""}
      fixedQr={payment.fixedQr}
      methodCode={payment.methodCode}
      expiresAt={payment.expiresAt}
      paymentStatus={payment.status}
      orderStatus={order.status}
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
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="h-72 rounded-lg bg-surface" />
        <div className="h-48 rounded-lg bg-surface" />
      </div>
    </div>
  );
}
