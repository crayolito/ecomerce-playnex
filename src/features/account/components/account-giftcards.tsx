import type { AccountGiftcard } from "../../../../data/account.types";
import { ACCOUNT_PAGE_CLASS } from "../lib/account-ui";
import { EmptyGiftcardsIllustration } from "./account-empty-illustrations";
import { AccountEmptyState } from "./account-empty-state";
import { GiftcardItem } from "./giftcard-item";
import { NavGiftcardsIcon } from "./account-nav-icons";
import { StatCard } from "./stat-card";

type AccountGiftcardsProps = {
  giftcards: AccountGiftcard[];
};

export function AccountGiftcards({ giftcards }: AccountGiftcardsProps) {
  const total = giftcards.length;
  const activas = giftcards.filter((item) => item.estado === "activa").length;
  const juegos = giftcards.filter((item) => item.esJuego).length;

  return (
    <main data-testid="account-giftcards" className={ACCOUNT_PAGE_CLASS}>
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">
          Mis Giftcards
        </h1>
        <p className="max-w-xl text-sm text-muted sm:text-base">
          Códigos comprados y su estado de uso.
        </p>
      </header>

      <section
        aria-label="Resumen de giftcards"
        className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4"
      >
        <StatCard
          label="Total"
          value={total}
          icon={<NavGiftcardsIcon className="h-5 w-5" />}
          testId="giftcards-stat-total"
        />
        <StatCard
          label="Activas"
          value={activas}
          icon={<NavGiftcardsIcon className="h-5 w-5" />}
          testId="giftcards-stat-activas"
        />
        <StatCard
          label="Juegos"
          value={juegos}
          icon={<NavGiftcardsIcon className="h-5 w-5" />}
          testId="giftcards-stat-juegos"
        />
      </section>

      {giftcards.length === 0 ? (
        <AccountEmptyState
          testId="giftcards-empty"
          title="No tienes giftcards todavía"
          body="Cuando compres una gift card, el código aparecerá aquí."
          illustration={
            <EmptyGiftcardsIllustration className="h-16 w-16 sm:h-20 sm:w-20" />
          }
          ctaLabel="Explorar gift cards"
          ctaHref="/catalogo"
          ctaTestId="giftcards-empty-cta"
        />
      ) : (
        <ul className="flex flex-col gap-3 sm:gap-4" data-testid="giftcards-list">
          {giftcards.map((giftcard) => (
            <li key={giftcard.id}>
              <GiftcardItem giftcard={giftcard} />
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
