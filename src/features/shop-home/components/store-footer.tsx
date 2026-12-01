import Image from "next/image";
import Link from "next/link";
import type { FooterLinkGroup } from "../../../../data/shop-home.types";

type StoreFooterProps = {
  description: string;
  groups: FooterLinkGroup[];
  copyright: string;
};

export function StoreFooter({
  description,
  groups,
  copyright,
}: StoreFooterProps) {
  return (
    <footer className="border-t border-surface bg-surface">
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-[1.2fr_2fr]">
        <div className="space-y-4">
          <Link
            href="/"
            className="inline-flex items-center gap-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            <Image
              src="/brand/logo.jpeg"
              alt="PlayNexStore"
              width={48}
              height={48}
              className="h-12 w-12 object-contain"
            />
            <span className="text-lg font-semibold text-text">PlayNexStore</span>
          </Link>
          <p className="max-w-sm text-sm text-muted">{description}</p>
          <ul className="flex items-center gap-2" aria-label="Redes sociales">
            <li>
              <a
                href="#"
                aria-label="Instagram de PlayNexStore"
                className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg text-muted transition-[filter] duration-150 ease-out hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
              >
                <InstagramIcon />
              </a>
            </li>
            <li>
              <a
                href="#"
                aria-label="X de PlayNexStore"
                className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg text-muted transition-[filter] duration-150 ease-out hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
              >
                <XIcon />
              </a>
            </li>
            <li>
              <a
                href="#"
                aria-label="YouTube de PlayNexStore"
                className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg text-muted transition-[filter] duration-150 ease-out hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
              >
                <YouTubeIcon />
              </a>
            </li>
          </ul>
        </div>

        <div className="grid grid-cols-1 gap-8 sm:grid-cols-3">
          {groups.map((group) => (
            <nav key={group.title} aria-label={group.title}>
              <h2 className="mb-3 text-sm font-semibold text-text">
                {group.title}
              </h2>
              <ul className="space-y-2">
                {group.links.map((link) => (
                  <li key={link.label}>
                    <a
                      href={link.href}
                      className="text-sm text-muted transition-[filter] duration-150 ease-out hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
                    >
                      {link.label}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
      </div>

      <div className="border-t border-bg">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-6 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p className="text-sm font-semibold tracking-tight text-text">
            PlayNexStore
          </p>
          <p className="text-xs text-muted">{copyright}</p>
        </div>
      </div>
    </footer>
  );
}

function InstagramIcon() {
  return (
    <svg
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
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

function XIcon() {
  return (
    <svg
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
      <path d="M4 4l16 16" />
      <path d="M14 4l6 0-10 10" />
      <path d="M4 20l6-6" />
    </svg>
  );
}

function YouTubeIcon() {
  return (
    <svg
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
      <rect x="2" y="6" width="20" height="12" rx="3" />
      <path d="M10 9l6 3-6 3V9z" />
    </svg>
  );
}
