"use client";

import Image from "next/image";
import Link from "next/link";
import { useId, useState } from "react";
import type { HeaderCategory } from "../../../../data/shop-home.types";

type StoreHeaderProps = {
  categories: HeaderCategory[];
  currencyLabel: string;
  cartCount: number;
};

export function StoreHeader({
  categories,
  currencyLabel,
  cartCount,
}: StoreHeaderProps) {
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isCategoriesOpen, setIsCategoriesOpen] = useState(false);
  const searchId = useId();
  const menuId = useId();
  const categoriesId = useId();

  return (
    <header className="sticky top-0 z-40 border-b border-surface bg-bg/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-7xl items-center gap-3 px-3 py-3 sm:gap-4 sm:px-4">
        <Link
          href="/"
          className="shrink-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
        >
          <Image
            src="/brand/logo.jpeg"
            alt="PlayNexStore"
            width={40}
            height={40}
            priority
            className="h-10 w-10 object-contain"
          />
        </Link>

        <nav className="hidden items-center md:flex" aria-label="Categorías">
          <div className="relative">
            <button
              type="button"
              aria-expanded={isCategoriesOpen}
              aria-controls={categoriesId}
              onClick={() => setIsCategoriesOpen((open) => !open)}
              className="inline-flex min-h-10 min-w-10 items-center gap-2 rounded-lg px-3 text-sm text-text transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
            >
              Categorías
              <ChevronIcon className="h-4 w-4 text-muted" />
            </button>
            {isCategoriesOpen ? (
              <ul
                id={categoriesId}
                className="absolute left-0 top-full z-50 mt-2 min-w-48 rounded-lg bg-surface p-2 shadow-lg shadow-bg"
              >
                {categories.map((category) => (
                  <li key={category.id}>
                    <a
                      href={category.href}
                      className="block rounded-md px-3 py-2 text-sm text-text transition-[filter] duration-150 ease-out hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
                    >
                      {category.label}
                    </a>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </nav>

        <form
          role="search"
          className="hidden min-w-0 flex-1 md:block"
          onSubmit={(event) => event.preventDefault()}
        >
          <label htmlFor={searchId} className="sr-only">
            Buscar productos
          </label>
          <div className="relative">
            <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <input
              id={searchId}
              type="search"
              name="q"
              placeholder="Buscar productos"
              className="w-full rounded-lg border border-surface bg-surface py-2.5 pl-10 pr-3 text-sm text-text placeholder:text-muted caret-action focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
            />
          </div>
        </form>

        <div className="ml-auto flex items-center gap-1 sm:gap-2">
          <button
            type="button"
            aria-label={isSearchOpen ? "Cerrar buscador" : "Abrir buscador"}
            aria-expanded={isSearchOpen}
            onClick={() => setIsSearchOpen((open) => !open)}
            className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg text-text md:hidden focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            <SearchIcon className="h-5 w-5" />
          </button>

          <button
            type="button"
            aria-label={`Moneda ${currencyLabel}`}
            className="hidden min-h-10 items-center rounded-lg px-3 text-sm text-muted sm:inline-flex focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            {currencyLabel}
          </button>

          <a
            href="#"
            aria-label="Carrito"
            className="relative inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            <CartIcon className="h-5 w-5" />
            {cartCount > 0 ? (
              <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-action px-1 text-[10px] font-medium text-text">
                {cartCount}
              </span>
            ) : null}
          </a>

          <a
            href="#"
            className="hidden min-h-10 items-center rounded-lg px-3 text-sm font-medium text-action transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 md:inline-flex focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            Login
          </a>

          <button
            type="button"
            aria-label={isMenuOpen ? "Cerrar menú" : "Abrir menú"}
            aria-expanded={isMenuOpen}
            aria-controls={menuId}
            onClick={() => setIsMenuOpen((open) => !open)}
            className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg text-text md:hidden focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            <MenuIcon className="h-5 w-5" open={isMenuOpen} />
          </button>
        </div>
      </div>

      {isSearchOpen ? (
        <div className="border-t border-surface px-3 py-3 sm:px-4 md:hidden">
          <form role="search" onSubmit={(event) => event.preventDefault()}>
            <label htmlFor={`${searchId}-mobile`} className="sr-only">
              Buscar productos
            </label>
            <div className="relative">
              <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
              <input
                id={`${searchId}-mobile`}
                type="search"
                name="q"
                placeholder="Buscar productos"
                className="w-full rounded-lg border border-surface bg-surface py-2.5 pl-10 pr-3 text-sm text-text placeholder:text-muted caret-action focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
              />
            </div>
          </form>
        </div>
      ) : null}

      {isMenuOpen ? (
        <nav
          id={menuId}
          aria-label="Menú móvil"
          className="border-t border-surface px-3 py-3 sm:px-4 md:hidden"
        >
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted">
            Categorías
          </p>
          <ul className="mb-4 space-y-1">
            {categories.map((category) => (
              <li key={category.id}>
                <a
                  href={category.href}
                  className="block min-h-10 rounded-md px-2 py-2 text-sm text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
                >
                  {category.label}
                </a>
              </li>
            ))}
          </ul>
          <a
            href="#"
            className="inline-flex min-h-10 items-center rounded-lg px-2 text-sm font-medium text-action transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            Login
          </a>
        </nav>
      ) : null}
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

function ChevronIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6 9l6 6 6-6" />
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
