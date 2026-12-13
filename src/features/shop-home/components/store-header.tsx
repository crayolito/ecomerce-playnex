"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} from "react";
import type {
  HeaderCategory,
  HeaderPromo,
} from "../../../../data/shop-home.types";
import { WordMark } from "@/components/word-mark";
import { formatBs } from "@/features/account/lib/format-bs";
import {
  getServerCartSnapshot,
  readCartSnapshot,
  subscribeCartStore,
} from "@/features/cart-view/lib/cart-store";
import {
  parseStoreCurrency,
  type StoreCurrency,
} from "@/lib/currency/store-currency";
import {
  readStoredCurrency,
  storeCurrencyPreference,
  subscribeCurrencyPreference,
} from "../lib/currency-preference";
import { CategoryNav } from "./category-nav";
import { HeaderUtilityBar } from "./header-utility-bar";
import { PromoBanner } from "./promo-banner";

type StoreHeaderProps = {
  categories: HeaderCategory[];
  /** Moneda por defecto (SSR / sin preferencia guardada); el selector la sobreescribe con la cookie. */
  currencyLabel: StoreCurrency;
  /** Monedas cobrables ahora (riel habilitado). Sin dato, el header no ofrece alternativas. */
  sellableCurrencies?: StoreCurrency[];
  /** Centavos enteros de Bs. El header solo muestra el saldo; no convierte. */
  walletBalanceCentavos: number;
  cartCount: number;
  /** Oferta activa; null / inactive → PromoBanner no renderiza. */
  activePromo: HeaderPromo | null;
};

export function StoreHeader({
  categories,
  currencyLabel,
  sellableCurrencies,
  walletBalanceCentavos,
  cartCount,
  activePromo,
}: StoreHeaderProps) {
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const router = useRouter();
  const [, startRefresh] = useTransition();
  // Snapshot de servidor = null → primer render con el default de props, sin hydration mismatch.
  const storedCurrency = useSyncExternalStore(
    subscribeCurrencyPreference,
    readStoredCurrency,
    () => null,
  );
  // Badge del carrito: `null` en SSR/hidratación → default por props; luego el store real.
  const cartState = useSyncExternalStore(
    subscribeCartStore,
    readCartSnapshot,
    getServerCartSnapshot,
  );
  const liveCartCount =
    cartState === null
      ? cartCount
      : cartState.lines.reduce((total, line) => total + line.quantity, 0);
  const currencyOptions =
    sellableCurrencies && sellableCurrencies.length > 0
      ? sellableCurrencies
      : [parseStoreCurrency(currencyLabel)];
  // Una cookie de una moneda no vendible se ignora: la UI muestra la efectiva del servidor.
  const currency =
    storedCurrency !== null && currencyOptions.includes(storedCurrency)
      ? storedCurrency
      : parseStoreCurrency(currencyLabel);
  const canSwitchCurrency = currencyOptions.length > 1;
  const searchId = useId();
  const menuId = useId();
  const currencyId = useId();
  const searchInputRef = useRef<HTMLInputElement>(null);
  const balanceLabel = formatBs(walletBalanceCentavos);

  useEffect(() => {
    if (!isSearchOpen) return;
    searchInputRef.current?.focus();
  }, [isSearchOpen]);

  return (
    <header className="sticky top-0 z-40 border-b border-surface bg-bg/95 backdrop-blur-sm">
      <HeaderUtilityBar />

      <div className="mx-auto flex max-w-6xl items-center gap-1.5 px-4 py-2.5 sm:gap-2">
        <Link
          href="/"
          aria-label="PlayNexStore"
          className="inline-flex min-h-11 shrink-0 items-center gap-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
        >
          <Image
            src="/brand/logo.jpeg"
            alt=""
            width={40}
            height={40}
            priority
            className="h-9 w-9 object-contain sm:h-10 sm:w-10"
          />
          {/* WordMark oculto en el viewport más angosto: la fila no cabe con logo + saldo + 3 iconos. */}
          <WordMark
            className="hidden sm:inline"
            sizeClassName="text-sm font-semibold tracking-tight sm:text-lg"
          />
        </Link>

        <nav className="hidden shrink-0 items-center lg:flex" aria-label="Categorías">
          <CategoryNav categories={categories} layout="row" />
        </nav>

        <div className="ml-auto flex shrink-0 items-center gap-0.5 sm:gap-2">
          <button
            type="button"
            aria-label={isSearchOpen ? "Cerrar buscador" : "Abrir buscador"}
            aria-expanded={isSearchOpen}
            aria-controls={searchId}
            onClick={() => setIsSearchOpen((open) => !open)}
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-text transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            <SearchIcon className="h-5 w-5" />
          </button>

          <div
            data-testid="header-currency"
            className="inline-flex min-h-11 items-center rounded-lg bg-surface"
          >
            <label htmlFor={currencyId} className="sr-only">
              Moneda
            </label>
            {canSwitchCurrency ? (
              <select
                id={currencyId}
                value={currency}
                onChange={(event) => {
                  storeCurrencyPreference(parseStoreCurrency(event.target.value));
                  // Los importes los resuelve el servidor por moneda: hay que volver a pedirlos.
                  startRefresh(() => router.refresh());
                }}
                className="min-h-11 cursor-pointer rounded-lg bg-surface py-2 pl-2 pr-1 text-sm text-muted sm:rounded-l-lg sm:rounded-r-none sm:pl-2.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
              >
                {currencyOptions.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            ) : (
              <span
                aria-label={`Moneda: ${currency}`}
                className="min-h-11 rounded-lg bg-surface px-2 py-2 text-sm text-muted sm:px-2.5"
              >
                {currency}
              </span>
            )}
            {/* Saldo solo desde sm: en 375px la fila no alcanza; se muestra en el menú móvil. */}
            <span
              data-testid="header-wallet-balance"
              className="hidden border-l border-bg px-2.5 text-sm font-semibold tabular-nums text-text sm:inline"
            >
              {balanceLabel}
            </span>
          </div>

          <a
            href="/carrito"
            aria-label="Carrito"
            className="relative inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-text transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            <CartIcon className="h-5 w-5" />
            {liveCartCount > 0 ? (
              <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-action px-1 text-[10px] font-medium tabular-nums text-text">
                {liveCartCount}
              </span>
            ) : null}
          </a>

          <a
            href="/login"
            className="elevate-interactive hidden min-h-11 items-center rounded-lg bg-action px-3 text-sm font-medium text-text hover:brightness-125 active:brightness-90 lg:flex focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            Login
          </a>

          <button
            type="button"
            aria-label={isMenuOpen ? "Cerrar menú" : "Abrir menú"}
            aria-expanded={isMenuOpen}
            aria-controls={menuId}
            onClick={() => setIsMenuOpen((open) => !open)}
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-text transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 lg:hidden focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            <MenuIcon className="h-5 w-5" open={isMenuOpen} />
          </button>
        </div>
      </div>

      {/* Siempre montado (hidden) para mismo árbol SSR/CSR — evita hydration mismatch. */}
      <div
        id={searchId}
        hidden={!isSearchOpen}
        className={
          isSearchOpen
            ? "border-t border-surface px-4 py-3 motion-safe:animate-[pns-panel-in_200ms_cubic-bezier(0.23,1,0.32,1)]"
            : "border-t border-surface px-4 py-3"
        }
      >
        <form role="search" onSubmit={(event) => event.preventDefault()}>
          <label htmlFor={`${searchId}-input`} className="sr-only">
            Buscar productos
          </label>
          <div className="relative mx-auto max-w-xl">
            <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <input
              ref={searchInputRef}
              id={`${searchId}-input`}
              type="search"
              name="q"
              placeholder="Buscar productos"
              tabIndex={isSearchOpen ? 0 : -1}
              className="w-full rounded-lg border border-surface bg-surface py-2.5 pl-10 pr-3 text-sm text-text placeholder:text-muted caret-action focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
            />
          </div>
        </form>
      </div>

      {isMenuOpen ? (
        <nav
          id={menuId}
          aria-label="Menú móvil"
          className="border-t border-surface px-4 py-3 lg:hidden"
        >
          <div className="mb-3 rounded-lg bg-surface px-3 py-2 sm:hidden">
            <p className="text-xs font-medium text-muted">Saldo disponible</p>
            <p
              data-testid="header-wallet-balance-mobile"
              className="mt-0.5 text-sm font-semibold tabular-nums text-text"
            >
              {balanceLabel}
            </p>
          </div>
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted">
            Categorías
          </p>
          <CategoryNav categories={categories} layout="stack" />
          <a
            href="/login"
            className="inline-flex min-h-11 items-center rounded-lg px-2 text-sm font-medium text-action transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            Login
          </a>
        </nav>
      ) : null}

      <PromoBanner promo={activePromo} />
    </header>
  );
}

function SearchIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-3.5-3.5" />
    </svg>
  );
}

function CartIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6 6h15l-1.5 9h-12z" />
      <path d="M6 6l-1-3H2" />
      <circle cx="9" cy="20" r="1" />
      <circle cx="17" cy="20" r="1" />
    </svg>
  );
}

function MenuIcon({ className, open }: { className?: string; open: boolean }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {open ? (
        <>
          <path d="M6 6l12 12" />
          <path d="M18 6l-12 12" />
        </>
      ) : (
        <>
          <path d="M4 7h16" />
          <path d="M4 12h16" />
          <path d="M4 17h16" />
        </>
      )}
    </svg>
  );
}
