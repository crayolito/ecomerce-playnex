import type { AuthMarketingMessage } from "../../../../data/auth-pages.types";

type MarketingPanelProps = {
  message: AuthMarketingMessage;
};

/**
 * Panel de marca desktop de login/registro: bloque brand sólido y sobrio,
 * solo con el mensaje fijo. Sin listado de juegos, arte ni carrusel.
 */
export function MarketingPanel({ message }: MarketingPanelProps) {
  return (
    <aside
      data-testid="marketing-panel"
      className="hidden min-h-dvh overflow-hidden bg-brand lg:flex lg:flex-col"
      aria-label="PlayNexStore"
    >
      <div className="flex flex-1 flex-col justify-between gap-10 p-10 xl:p-14">
        <span className="text-h3 font-bold tracking-tight text-text">
          PlayNexStore
        </span>
        <div className="max-w-xl">
          <p className="text-display font-bold leading-[1.05] tracking-tight text-text">
            {message.title}
          </p>
          <p className="mt-4 max-w-md text-base leading-relaxed text-text/80">
            {message.subtitle}
          </p>
        </div>
        <p className="max-w-md text-sm leading-relaxed text-text/70">
          Productos digitales con entrega inmediata y pago local.
        </p>
      </div>
    </aside>
  );
}
