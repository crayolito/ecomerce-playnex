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
import { WordMark } from "@/components/word-mark";
import {
  CartIcon,
  CheckIcon,
  ChevronRightIcon,
  CloseIcon,
  MenuIcon,
  SearchIcon,
  UserIcon,
} from "@/components/ui/icons";
import { AccountRoundAvatar } from "@/features/account/components/account-round-avatar";
import {
  formatWalletAmount,
  resolveWalletView,
  WALLET_RATE_MISSING_NOTICE,
} from "@/lib/currency/wallet-money";
import {
  getServerCartSnapshot,
  readCartSnapshot,
  subscribeCartStore,
} from "@/features/cart-view/lib/cart-store";
import {
  parseStoreCurrency,
  type StoreCurrency,
} from "@/lib/currency/store-currency";
import { resolveCurrencySelector } from "@/lib/currency/effective-currency";
import {
  readStoredCurrency,
  storeCurrencyPreference,
  subscribeCurrencyPreference,
} from "../lib/currency-preference";
import { safePublicHref } from "../lib/safe-href";
import {
  catalogSearchHref,
  HEADER_SEARCH_DEBOUNCE_MS,
  normalizeHeaderSearchTerm,
  parseSearchSuggestions,
  productDetailHref,
  type HeaderSearchSuggestion,
} from "../lib/search-suggestions";
import { CategoryNav, type CategoryNavItem } from "./category-nav";
import { HeaderUtilityBar } from "./header-utility-bar";
import { PromoBanner, type PromoBannerPromo } from "./promo-banner";

export type StoreHeaderCategory = CategoryNavItem;
export type StoreHeaderPromo = PromoBannerPromo;

export type StoreHeaderMenuLink = {
  id: string;
  label: string;
  href: string | null;
  external?: boolean;
  rel?: "noopener noreferrer";
};

export type StoreHeaderLogo = {
  src: string;
  width: number;
  height: number;
  alt?: string;
};

export type StoreHeaderUtilityBar = {
  enabled: boolean;
  messages: readonly string[];
};

type StoreHeaderProps = {
  /** Sesión activa en servidor: "Mi cuenta" en lugar de "Iniciar sesión". */
  hasSession?: boolean;
  /** Avatar persistido o michi default estable, solo con sesión activa. */
  avatarSrc?: string | null;
  categories: readonly StoreHeaderCategory[];
  /** Moneda por defecto (SSR / sin preferencia guardada); el selector la sobreescribe con la cookie. */
  currencyLabel: StoreCurrency;
  /** Monedas cobrables ahora (riel habilitado). Sin dato, el header no ofrece alternativas. */
  sellableCurrencies?: readonly StoreCurrency[];
  /** USD balance; `null` (guest/unknown) hides it. */
  walletBalanceUsd?: string | null;
  /** Current Bs per USD used when the selected currency is BOB. */
  walletFxRate?: string | null;
  /** Badge client-side desde `cart-store`; default 0 en SSR. */
  cartCount?: number;
  promo?: StoreHeaderPromo | null;
  /** Compatibilidad legacy hasta migrar todas las páginas al layout. */
  activePromo?: StoreHeaderPromo | null;
  menu?: readonly StoreHeaderMenuLink[];
  logo?: StoreHeaderLogo | null;
  logoAlt?: string;
  /** Barra utility; omitida/disabled/sin mensajes → no se renderiza. */
  utilityBar?: StoreHeaderUtilityBar | null;
};

const FALLBACK_LOGO_SRC = "/brand/logo.jpeg";
const MENU_LINK_LIMIT = 6;
const MENU_FOCUSABLE_SELECTOR =
  'a[href],button:not([disabled]),select:not([disabled]),input:not([disabled]),[tabindex]:not([tabindex="-1"])';

export function StoreHeader({
  hasSession = false,
  avatarSrc = null,
  categories,
  currencyLabel,
  sellableCurrencies,
  walletBalanceUsd = null,
  walletFxRate = null,
  cartCount = 0,
  promo: promoProp = null,
  activePromo = null,
  menu = [],
  logo = null,
  logoAlt,
  utilityBar = null,
}: StoreHeaderProps) {
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isCurrencyOpen, setIsCurrencyOpen] = useState(false);
  const currencyMenuRef = useRef<HTMLDivElement>(null);
  const currencyMenuId = useId();
  const [logoFailed, setLogoFailed] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [suggestions, setSuggestions] = useState<HeaderSearchSuggestion[]>([]);
  const [searchStatus, setSearchStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const searchRequestRef = useRef(0);
  const router = useRouter();
  const [, startRefresh] = useTransition();
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLElement>(null);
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
  const selector = resolveCurrencySelector({
    storedCookie: storedCurrency,
    sellable: sellableCurrencies,
    serverCurrency: parseStoreCurrency(currencyLabel),
  });
  const currencyOptions = selector.options;
  const currency = selector.selected;
  const canSwitchCurrency = selector.canSwitch;
  const searchId = useId();
  const menuId = useId();
  const currencyId = useId();
  const searchInputRef = useRef<HTMLInputElement>(null);
  const effectivePromo = promoProp ?? activePromo ?? null;
  const utilityMessages =
    utilityBar?.enabled === true
      ? utilityBar.messages
          .map((message) => message.trim())
          .filter((message) => message.length > 0)
      : [];
  const showUtilityBar = utilityMessages.length > 0;
  const menuLinks = menu
    .slice(0, MENU_LINK_LIMIT)
    .filter((link) => link.label.trim().length > 0);
  const walletView = resolveWalletView(currency, walletFxRate);
  const balanceLabel =
    walletBalanceUsd === null ? null : formatWalletAmount(walletBalanceUsd, walletView);

  const resolvedLogoSrc = safePublicHref(logo?.src) ?? FALLBACK_LOGO_SRC;
  const logoSrc = logoFailed ? FALLBACK_LOGO_SRC : resolvedLogoSrc;
  const logoWidth = logo && logo.width > 0 ? logo.width : 40;
  const logoHeight = logo && logo.height > 0 ? logo.height : 40;
  const displayedLogoAlt = logoAlt ?? logo?.alt ?? "PlayNexStore";

  useEffect(() => {
    if (!isSearchOpen) return;
    searchInputRef.current?.focus();
  }, [isSearchOpen]);

  useEffect(() => {
    if (!isCurrencyOpen) return;
    function onPointerDown(event: MouseEvent) {
      if (
        currencyMenuRef.current &&
        !currencyMenuRef.current.contains(event.target as Node)
      ) {
        setIsCurrencyOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setIsCurrencyOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [isCurrencyOpen]);

  function selectCurrency(next: StoreCurrency) {
    setIsCurrencyOpen(false);
    storeCurrencyPreference(next);
    // Los importes los resuelve el servidor por moneda: hay que volver a pedirlos.
    startRefresh(() => router.refresh());
  }

  useEffect(() => {
    if (!isSearchOpen) return;
    const term = normalizeHeaderSearchTerm(searchTerm);
    if (term === null) return;
    const requestId = ++searchRequestRef.current;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      fetch(`/api/catalog/search?q=${encodeURIComponent(term)}`, {
        method: "GET",
        headers: { accept: "application/json" },
        signal: controller.signal,
      })
        .then(async (response) => {
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          return response.json() as Promise<unknown>;
        })
        .then((payload) => {
          if (searchRequestRef.current !== requestId) return;
          setSuggestions(parseSearchSuggestions(payload));
          setSearchStatus("ready");
        })
        .catch(() => {
          if (controller.signal.aborted || searchRequestRef.current !== requestId) return;
          setSuggestions([]);
          setSearchStatus("error");
        });
    }, HEADER_SEARCH_DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [isSearchOpen, searchTerm]);

  function onSearchTermChange(value: string) {
    setSearchTerm(value);
    const term = normalizeHeaderSearchTerm(value);
    if (term === null) {
      searchRequestRef.current += 1;
      setSuggestions([]);
      setSearchStatus("idle");
      return;
    }
    setSearchStatus("loading");
  }

  function closeSearch() {
    setIsSearchOpen(false);
    setSearchTerm("");
    setSuggestions([]);
    setSearchStatus("idle");
  }

  function submitSearch() {
    const term = normalizeHeaderSearchTerm(searchTerm);
    if (term === null) return;
    setIsSearchOpen(false);
    setSuggestions([]);
    setSearchStatus("idle");
    router.push(catalogSearchHref(term));
  }

  useEffect(() => {
    if (!isMenuOpen) return;
    const drawer = drawerRef.current;
    const getFocusable = (): HTMLElement[] =>
      drawer
        ? Array.from(
            drawer.querySelectorAll<HTMLElement>(MENU_FOCUSABLE_SELECTOR),
          )
        : [];
    getFocusable()[0]?.focus();

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setIsMenuOpen(false);
        menuButtonRef.current?.focus();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = getFocusable();
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (
        event.shiftKey &&
        (active === first || !drawer?.contains(active))
      ) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isMenuOpen]);

  function closeMenu() {
    setIsMenuOpen(false);
    menuButtonRef.current?.focus();
  }

  return (
    <header data-chrome="header" className="sticky top-0 z-40 border-b border-surface bg-bg">
      {showUtilityBar ? <HeaderUtilityBar messages={utilityMessages} /> : null}

      <div className="mx-auto flex max-w-6xl items-center gap-1.5 px-4 py-2.5 sm:gap-2">
        <Link
          href="/"
          aria-label="PlayNexStore"
          className="inline-flex min-h-11 shrink-0 items-center gap-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
        >
          <Image
            src={logoSrc}
            alt={displayedLogoAlt}
            width={logoWidth}
            height={logoHeight}
            priority
            unoptimized
            onError={() => {
              if (!logoFailed && resolvedLogoSrc !== FALLBACK_LOGO_SRC) {
                setLogoFailed(true);
              }
            }}
            data-testid="header-logo"
            className="h-9 w-9 object-contain sm:h-10 sm:w-10"
          />
          {/* Marca compacta siempre visible; en móvil el wordmark va en tamaño reducido. */}
          <WordMark
            sizeClassName="text-sm font-semibold tracking-tight sm:text-lg"
          />
        </Link>

        {categories.length > 0 ? (
          <nav
            className="hidden shrink-0 items-center lg:flex"
            aria-label="Categorías"
          >
            <CategoryNav categories={categories} layout="row" />
          </nav>
        ) : null}

        {menuLinks.length > 0 ? (
          <nav
            className="hidden min-w-0 items-center lg:flex"
            aria-label="Menú"
          >
            <HeaderMenuLinks links={menuLinks} layout="row" />
          </nav>
        ) : null}

        <div className="ml-auto flex shrink-0 items-center gap-0.5 sm:gap-2">
          <button
            type="button"
            aria-label={isSearchOpen ? "Cerrar buscador" : "Abrir buscador"}
            aria-expanded={isSearchOpen}
            aria-controls={searchId}
            onClick={() =>
              isSearchOpen ? closeSearch() : setIsSearchOpen(true)
            }
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-text transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            <SearchIcon size={20} />
          </button>

          <div
            ref={currencyMenuRef}
            data-testid="header-currency"
            className="relative hidden min-h-11 items-center rounded-lg bg-surface sm:inline-flex"
          >
            <label htmlFor={currencyId} className="sr-only">
              Moneda
            </label>
            {canSwitchCurrency ? (
              <>
                <button
                  id={currencyId}
                  type="button"
                  data-testid="header-currency-trigger"
                  aria-haspopup="listbox"
                  aria-expanded={isCurrencyOpen}
                  aria-controls={currencyMenuId}
                  onClick={() => setIsCurrencyOpen((open) => !open)}
                  className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-lg bg-surface pl-2.5 pr-2 text-sm font-medium text-muted transition-[color,filter] duration-150 ease-out hover:text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
                >
                  {currency}
                  <ChevronRightIcon
                    size={16}
                    className={`shrink-0 transition-transform duration-150 ease-out ${
                      isCurrencyOpen ? "-rotate-90" : "rotate-90"
                    }`}
                  />
                </button>
                {isCurrencyOpen ? (
                  <ul
                    id={currencyMenuId}
                    role="listbox"
                    aria-label="Moneda"
                    className="absolute left-0 top-full z-50 mt-1 min-w-28 overflow-hidden rounded-lg border border-white/10 bg-bg p-1 shadow-elevate-lg"
                  >
                    {currencyOptions.map((option) => {
                      const selected = option === currency;
                      return (
                        <li key={option}>
                          <button
                            type="button"
                            role="option"
                            aria-selected={selected}
                            onClick={() =>
                              selectCurrency(parseStoreCurrency(option))
                            }
                            className={`flex min-h-9 w-full items-center justify-between gap-3 rounded-md px-2.5 text-left text-sm font-medium transition-colors duration-150 ease-out focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action ${
                              selected
                                ? "bg-surface text-text"
                                : "text-muted hover:bg-surface/70 hover:text-text"
                            }`}
                          >
                            {option}
                            {selected ? (
                              <CheckIcon size={16} className="text-action-text" />
                            ) : null}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
              </>
            ) : (
              <span
                aria-label={`Moneda: ${currency}`}
                className="inline-flex min-h-11 items-center justify-center rounded-lg bg-surface px-2 py-2 text-sm text-muted sm:px-2.5"
              >
                {currency}
              </span>
            )}
            {/* Saldo solo desde sm: en 375px la fila no alcanza; se muestra en el menú móvil. */}
            {balanceLabel !== null ? (
              <span
                data-testid="header-wallet-balance"
                title={walletView.rateMissing ? WALLET_RATE_MISSING_NOTICE : undefined}
                className="hidden border-l border-bg px-2.5 text-sm font-semibold tabular-nums text-text sm:inline"
              >
                {balanceLabel}
              </span>
            ) : null}
            {balanceLabel !== null && walletView.rateMissing ? (
              <span className="sr-only">{WALLET_RATE_MISSING_NOTICE}</span>
            ) : null}
          </div>

          <a
            href="/carrito"
            aria-label="Carrito"
            className="relative inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-text transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            <CartIcon size={20} />
            {liveCartCount > 0 ? (
              <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-action px-1 text-[10px] font-medium tabular-nums text-text">
                {liveCartCount}
              </span>
            ) : null}
          </a>

          <a
            href={hasSession ? "/cuenta" : "/login"}
            className="elevate-interactive hidden min-h-11 items-center justify-center gap-2 rounded-lg bg-action px-3 text-sm font-medium leading-none text-text hover:brightness-125 active:brightness-90 lg:flex focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            {hasSession && avatarSrc ? (
              <>
                <AccountRoundAvatar src={avatarSrc} alt="Tu avatar" size="xs" />
                <span>Mi cuenta</span>
              </>
            ) : hasSession ? (
              "Mi cuenta"
            ) : (
              "Iniciar sesión"
            )}
          </a>

          <a
            href={hasSession ? "/cuenta" : "/login"}
            data-testid="header-mobile-account"
            aria-label={hasSession ? "Mi cuenta" : "Iniciar sesión"}
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-text transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 lg:hidden focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            {hasSession && avatarSrc ? (
              <AccountRoundAvatar src={avatarSrc} alt="" size="xs" />
            ) : (
              <UserIcon size={20} />
            )}
          </a>

          <button
            ref={menuButtonRef}
            type="button"
            aria-label={isMenuOpen ? "Cerrar menú" : "Abrir menú"}
            aria-expanded={isMenuOpen}
            aria-controls={menuId}
            onClick={() =>
              isMenuOpen ? closeMenu() : setIsMenuOpen(true)
            }
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-text transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 lg:hidden focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            {isMenuOpen ? <CloseIcon size={20} /> : <MenuIcon size={20} />}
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
        <form
          role="search"
          onSubmit={(event) => {
            event.preventDefault();
            submitSearch();
          }}
        >
          <label htmlFor={`${searchId}-input`} className="sr-only">
            Buscar productos
          </label>
          <div className="relative mx-auto max-w-xl">
            <SearchIcon
              size={16}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
            />
            <input
              ref={searchInputRef}
              id={`${searchId}-input`}
              type="search"
              name="q"
              placeholder="Buscar productos"
              autoComplete="off"
              value={searchTerm}
              onChange={(event) => onSearchTermChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.preventDefault();
                  closeSearch();
                }
              }}
              tabIndex={isSearchOpen ? 0 : -1}
              aria-label="Buscar productos"
              aria-autocomplete="list"
              aria-controls={`${searchId}-suggestions`}
              className="w-full rounded-lg border border-surface bg-surface py-2.5 pl-10 pr-11 text-base text-text placeholder:text-muted caret-action sm:text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
            />
            <button
              type="button"
              aria-label="Cerrar búsqueda"
              onClick={closeSearch}
              className="absolute right-2 top-1/2 inline-flex min-h-9 min-w-9 -translate-y-1/2 items-center justify-center rounded-md text-muted transition-[color,filter] duration-150 ease-out hover:text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
            >
              <CloseIcon size={16} />
            </button>
            {searchTerm.trim().length > 0 ? (
              <div
                id={`${searchId}-suggestions`}
                data-testid="header-search-suggestions"
                className="absolute inset-x-0 top-full z-50 mt-1 overflow-hidden rounded-lg border border-surface bg-bg shadow-elevate-lg"
              >
                {searchStatus === "loading" ? (
                  <p
                    data-testid="header-search-loading"
                    className="px-3 py-2 text-sm text-muted"
                    role="status"
                  >
                    Buscando…
                  </p>
                ) : searchStatus === "error" ? (
                  <p
                    data-testid="header-search-error"
                    className="px-3 py-2 text-sm text-muted"
                    role="alert"
                  >
                    No se pudo buscar. Prueba de nuevo.
                  </p>
                ) : suggestions.length > 0 ? (
                  <ul aria-label="Sugerencias de productos">
                    {suggestions.map((suggestion) => (
                      <li key={suggestion.id}>
                        <Link
                          href={productDetailHref(suggestion.slug)}
                          data-testid="header-search-suggestion"
                          onClick={() => {
                            setIsSearchOpen(false);
                            setSearchTerm("");
                            setSuggestions([]);
                            setSearchStatus("idle");
                          }}
                          className="flex min-h-11 items-center gap-3 px-3 py-2 text-sm text-text transition-[filter,background-color] duration-150 ease-out hover:bg-surface hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
                        >
                          <Image
                            src={suggestion.imageSrc}
                            alt={suggestion.imageAlt}
                            width={40}
                            height={40}
                            unoptimized
                            className="h-10 w-10 shrink-0 rounded-md bg-bg object-contain"
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-medium">{suggestion.name}</span>
                            {suggestion.categoryName ? (
                              <span className="block truncate text-xs text-muted">
                                {suggestion.categoryName}
                              </span>
                            ) : null}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : searchStatus === "ready" ? (
                  <p
                    data-testid="header-search-empty"
                    className="px-3 py-2 text-sm text-muted"
                    role="status"
                  >
                    Sin resultados para «{searchTerm.trim()}».
                  </p>
                ) : null}
                <Link
                  href={catalogSearchHref(searchTerm)}
                  data-testid="header-search-see-all"
                  onClick={() => {
                    setIsSearchOpen(false);
                    setSearchTerm("");
                    setSuggestions([]);
                    setSearchStatus("idle");
                  }}
                  className="flex min-h-11 items-center justify-between border-t border-surface px-3 py-2 text-sm font-medium text-action-text transition-[filter] duration-150 ease-out hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
                >
                  Ver todas las coincidencias
                  <span aria-hidden="true">→</span>
                </Link>
              </div>
            ) : null}
          </div>
        </form>
      </div>

      {isMenuOpen ? (
        <div
          className="fixed inset-0 z-50 lg:hidden"
          data-testid="mobile-menu-overlay"
        >
          <button
            type="button"
            aria-label="Cerrar menú"
            tabIndex={-1}
            aria-hidden="true"
            onClick={closeMenu}
            className="absolute inset-0 h-full w-full cursor-default bg-black/50"
          />
          <nav
            ref={drawerRef}
            id={menuId}
            role="dialog"
            aria-modal="true"
            aria-label="Menú móvil"
            className="absolute right-0 top-0 flex h-full w-[min(20rem,90vw)] flex-col gap-3 overflow-y-auto border-l border-surface bg-bg px-4 py-3 shadow-elevate-lg"
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-text">Menú</span>
              <button
                type="button"
                aria-label="Cerrar menú"
                onClick={closeMenu}
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
              >
                <CloseIcon size={20} />
              </button>
            </div>

            {balanceLabel !== null ? (
              <div className="rounded-lg bg-surface px-3 py-2">
                <p className="text-xs font-medium text-muted">
                  Saldo disponible
                </p>
                <p
                  data-testid="header-wallet-balance-mobile"
                  className="mt-0.5 text-sm font-semibold tabular-nums text-text"
                >
                  {balanceLabel}
                </p>
                {walletView.rateMissing ? (
                  <p className="mt-1 text-xs text-muted">{WALLET_RATE_MISSING_NOTICE}</p>
                ) : null}
              </div>
            ) : null}

            {canSwitchCurrency ? (
              <div className="flex items-center justify-between gap-3 rounded-lg bg-surface px-3 py-2">
                <span id={`${currencyId}-mobile`} className="text-sm text-muted">
                  Moneda
                </span>
                <div
                  role="radiogroup"
                  aria-labelledby={`${currencyId}-mobile`}
                  className="inline-flex rounded-lg bg-bg p-0.5"
                >
                  {currencyOptions.map((option) => {
                    const selected = option === currency;
                    return (
                      <button
                        key={option}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() =>
                          selectCurrency(parseStoreCurrency(option))
                        }
                        className={`min-h-9 rounded-md px-3 text-sm font-medium transition-colors duration-150 ease-out focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action ${
                          selected
                            ? "bg-brand text-text"
                            : "text-muted hover:text-text"
                        }`}
                      >
                        {option}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {categories.length > 0 ? (
              <div>
                <p className="mb-2 text-sm font-medium text-muted">
                  Categorías
                </p>
                <CategoryNav categories={categories} layout="stack" />
              </div>
            ) : null}

            {menuLinks.length > 0 ? (
              <div>
                <p className="mb-2 text-sm font-medium text-muted">
                  Menú
                </p>
                <HeaderMenuLinks links={menuLinks} layout="stack" />
              </div>
            ) : null}

            <a
              href={hasSession ? "/cuenta" : "/login"}
              className="inline-flex min-h-11 items-center justify-center rounded-lg px-2 text-sm font-medium leading-none text-action-text transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
            >
              {hasSession ? "Mi cuenta" : "Iniciar sesión"}
            </a>
          </nav>
        </div>
      ) : null}

      <PromoBanner promo={effectivePromo} />
    </header>
  );
}

function HeaderMenuLinks({
  links,
  layout,
}: {
  links: readonly StoreHeaderMenuLink[];
  layout: "row" | "stack";
}) {
  const listClass =
    layout === "row"
      ? "flex items-center gap-0.5"
      : "flex flex-col gap-0.5";
  const itemClass =
    layout === "row"
      ? "inline-flex min-h-11 items-center whitespace-nowrap rounded-lg px-2 text-sm font-medium text-text transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
      : "flex min-h-11 items-center rounded-lg px-2 text-sm font-medium text-text transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action";

  return (
    <ul data-testid="header-menu" className={listClass}>
      {links.map((link) => {
        const href = safePublicHref(link.href);
        return (
          <li key={link.id}>
            {href === null ? (
              <span className={itemClass}>{link.label}</span>
            ) : link.external ? (
              <a
                href={href}
                rel={link.rel ?? "noopener noreferrer"}
                className={itemClass}
              >
                {link.label}
              </a>
            ) : (
              <Link href={href} className={itemClass}>
                {link.label}
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}
