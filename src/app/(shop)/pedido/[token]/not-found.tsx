import { OrderNotFound } from "@/features/order-confirmation/components/order-not-found";

/**
 * 404 genérica del pedido (AC-SF-15): mismo mensaje si el token no existe o si el
 * hash no verifica. No se filtra ninguna diferencia entre ambos casos.
 */
export default function PedidoNotFound() {
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-4 py-10 sm:px-6 sm:py-14">
      <OrderNotFound />
    </main>
  );
}
