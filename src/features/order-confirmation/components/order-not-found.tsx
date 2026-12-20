import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/surface";

export function OrderNotFound() {
  return (
    <div data-testid="order-not-found" role="status">
      <Panel as="div" className="mx-auto flex w-full max-w-lg flex-col gap-4">
        <header className="space-y-2">
          <h1 className="text-h2 font-bold leading-tight tracking-tight text-text">
            Pedido no encontrado
          </h1>
          <p className="text-base leading-relaxed text-muted">
            No encontramos un pedido con ese identificador. Revisa el enlace o
            vuelve a tus órdenes.
          </p>
        </header>
        <div className="flex flex-wrap gap-2">
          <Button href="/cuenta/ordenes" variant="primary" size="md">
            Ver mis compras
          </Button>
          <Button href="/pedido/recuperar" variant="outline" size="md">
            Recuperar un pedido
          </Button>
        </div>
      </Panel>
    </div>
  );
}
