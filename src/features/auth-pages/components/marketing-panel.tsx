import Link from "next/link";
import { ProductImage } from "@/components/ui/product-image";
import type {
  AuthGameArt,
  AuthMarketingMessage,
} from "../../../../data/auth-pages.types";

type MarketingPanelProps = {
  message: AuthMarketingMessage;
  games: AuthGameArt[];
};

/**
 * Panel de marca desktop de login/registro (dirección de arte §1, §3):
 * bloque brand sólido con mensaje fijo y arte real de juegos populares.
 * Sin carrusel, sin autoplay, sin gradientes.
 */
export function MarketingPanel({ message, games }: MarketingPanelProps) {
  return (
    <aside
      data-testid="marketing-panel"
      className="hidden min-h-dvh overflow-hidden bg-brand lg:flex lg:flex-col"
      aria-label="PlayNexStore"
    >
      <div className="flex flex-1 flex-col justify-between gap-10 p-10 xl:p-14">
        <div className="flex flex-col gap-8">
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
        </div>

        {games.length > 0 ? (
          <ul
            data-testid="auth-games"
            aria-label="Juegos populares"
            className="grid max-w-lg grid-cols-4 gap-3"
          >
            {games.map((game) => (
              <li key={game.id} className="min-w-0">
                <Link
                  href={game.href}
                  aria-label={game.name}
                  title={game.name}
                  className="block rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-text"
                >
                  <ProductImage
                    src={game.imageSrc}
                    alt={game.name}
                    name={game.name}
                    sizes="160px"
                    aspectClassName="aspect-[4/5]"
                    fallbackSize="sm"
                    className="ring-1 ring-white/20"
                  />
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </aside>
  );
}
