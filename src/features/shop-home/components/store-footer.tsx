import Image from "next/image";
import Link from "next/link";
import { WordMark } from "@/components/word-mark";
import {
  BinanceIcon,
  QrIcon,
  WalletIcon,
} from "@/components/ui/icons";
import { whatsappHrefFromSetting } from "@/lib/support/contact";
import { getShopLegalLinks } from "../data/legal";
import { safePublicHref } from "../lib/safe-href";

export type StoreFooterLogo = {
  src: string;
  width: number;
  height: number;
  alt?: string;
};

export type StoreFooterLink = {
  label: string;
  href: string | null;
  external?: boolean;
  rel?: "noopener noreferrer";
};

export type StoreFooterGroup = {
  title: string;
  links: readonly StoreFooterLink[];
};

export type StoreFooterSocialNetwork =
  | "instagram"
  | "x"
  | "youtube"
  | "facebook"
  | "tiktok";

export type StoreFooterSocial = {
  network: StoreFooterSocialNetwork;
  label: string;
  url: string | null;
};

export type StoreFooterLegalLink = {
  slug?: string;
  label: string;
  href: string;
};

export type StoreFooterPaymentMethod = {
  code: string;
  name: string;
};

export type StoreFooterProps = {
  logo?: StoreFooterLogo | null;
  description: string;
  groups: readonly StoreFooterGroup[];
  socials?: readonly StoreFooterSocial[];
  copyright: string;
  /** Acepta `https://wa.me/<dígitos>` o un número E.164 crudo; `null` oculta. */
  supportWhatsapp?: string | null;
  legalLinks?: readonly StoreFooterLegalLink[];
  currentYear?: number;
  /** Métodos de pago reales habilitados (`payment_methods`); vacío los oculta. */
  paymentMethods?: readonly StoreFooterPaymentMethod[];
};

const FALLBACK_LOGO_SRC = "/brand/logo.jpeg";
const LEGAL_GROUP_TITLE = "Legal";

function normalizeWhatsappHref(value: string | null | undefined): string | null {
  if (!value) return null;
  const direct = safePublicHref(value);
  if (direct && direct.startsWith("https://wa.me/")) return direct;
  return whatsappHrefFromSetting(value);
}

function buildFooterGroups(
  groups: readonly StoreFooterGroup[],
  legalLinks: readonly StoreFooterLegalLink[],
): StoreFooterGroup[] {
  const visibleGroups: StoreFooterGroup[] = [];
  for (const group of groups) {
    const links = group.links.filter(
      (link) => link.label.trim().length > 0,
    );
    if (links.length > 0) {
      visibleGroups.push({ title: group.title, links });
    }
  }

  const existingHrefs = new Set<string>();
  const existingLabels = new Set<string>();
  for (const group of visibleGroups) {
    for (const link of group.links) {
      existingLabels.add(link.label.trim().toLowerCase());
      if (link.href) existingHrefs.add(link.href);
    }
  }
  const extras = legalLinks.filter((link) => {
    if (link.label.trim().length === 0) return false;
    if (!safePublicHref(link.href)) return false;
    return (
      !existingHrefs.has(link.href) &&
      !existingLabels.has(link.label.trim().toLowerCase())
    );
  });
  const legalLinksNormalized: StoreFooterLink[] = extras.map((link) => ({
    label: link.label,
    href: link.href,
    external: false,
  }));
  const legalGroup = visibleGroups.find(
    (group) => group.title.trim().toLowerCase() === LEGAL_GROUP_TITLE.toLowerCase(),
  );
  if (legalGroup) {
    legalGroup.links = [...legalGroup.links, ...legalLinksNormalized];
    return visibleGroups;
  }
  if (legalLinksNormalized.length > 0) {
    visibleGroups.push({ title: LEGAL_GROUP_TITLE, links: legalLinksNormalized });
  } else {
    // TODO(contenido): publicar Términos y Privacidad; mientras faltan, el
    // grupo Legal queda visible con el aviso en vez de desaparecer.
    visibleGroups.push({
      title: LEGAL_GROUP_TITLE,
      links: [{ label: "Términos y Privacidad en revisión", href: null }],
    });
  }
  return visibleGroups;
}

/**
 * Vista pura del footer (renderizable en tests/preview). `StoreFooter` inyecta
 * los links legales desde `getPublishedLegalLinks()` vía el adaptador T-06.
 */
export function StoreFooterView({
  logo = null,
  description,
  groups,
  socials = [],
  copyright,
  supportWhatsapp = null,
  legalLinks = [],
  currentYear = new Date().getFullYear(),
  paymentMethods = [],
}: StoreFooterProps) {
  const resolvedGroups = buildFooterGroups(groups, legalLinks);
  const logoSrc = safePublicHref(logo?.src) ?? FALLBACK_LOGO_SRC;
  const logoWidth = logo && logo.width > 0 ? logo.width : 48;
  const logoHeight = logo && logo.height > 0 ? logo.height : 48;
  const logoAlt = logo?.alt ?? "PlayNexStore";
  const whatsappHref = normalizeWhatsappHref(supportWhatsapp);
  const copyrightText = copyright.replaceAll("{year}", String(currentYear));

  return (
    <footer data-chrome="footer" className="border-t border-surface bg-surface">
      <div className="mx-auto grid max-w-6xl grid-cols-1 gap-10 px-4 py-12 sm:px-6 md:grid-cols-[1.5fr_2fr]">
        <div className="min-w-0 space-y-4">
          <Link
            href="/"
            className="inline-flex items-center gap-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            <Image
              src={logoSrc}
              alt={logoAlt}
              width={logoWidth}
              height={logoHeight}
              unoptimized
              data-testid="footer-logo"
              className="h-12 w-12 object-contain"
            />
            <WordMark />
          </Link>
          <p className="max-w-sm break-words text-sm text-muted">
            {description}
          </p>
          {paymentMethods.length > 0 ? (
            <ul
              data-testid="footer-payment-methods"
              aria-label="Métodos de pago habilitados"
              className="flex flex-wrap items-center gap-2 pt-1"
            >
              {paymentMethods.map((method) => (
                <li
                  key={method.code}
                  data-testid="footer-payment-method"
                  data-method-id={method.code}
                  className="inline-flex min-h-9 items-center gap-2 rounded-md border border-bg bg-bg px-2.5 py-1.5 text-xs font-medium text-muted"
                >
                  <PaymentMethodGlyph code={method.code} />
                  <span>{method.name}</span>
                </li>
              ))}
            </ul>
          ) : null}
          {whatsappHref ? (
            <a
              href={whatsappHref}
              data-testid="footer-whatsapp"
              aria-label="Soporte por WhatsApp"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-2 rounded-lg text-sm font-medium text-action-text transition-[filter] duration-150 ease-out hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
            >
              <WhatsAppIcon />
              <span>Escríbenos por WhatsApp</span>
            </a>
          ) : null}
          {socials.length > 0 ? (
            <ul className="flex flex-wrap items-center gap-2" aria-label="Redes sociales">
              {socials.map((social) => {
                const socialHref = safePublicHref(social.url);
                const label = `${social.label} de PlayNexStore`;
                const iconClass =
                  "inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-muted transition-[filter] duration-150 ease-out hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action";
                return (
                  <li key={social.network}>
                    {socialHref ? (
                      <a
                        href={socialHref}
                        aria-label={label}
                        rel="noopener noreferrer"
                        className={iconClass}
                      >
                        <SocialIcon network={social.network} />
                      </a>
                    ) : (
                      <span
                        role="img"
                        aria-label={label}
                        data-testid={`footer-social-${social.network}`}
                        className={iconClass}
                      >
                        <SocialIcon network={social.network} />
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>

        {resolvedGroups.length > 0 ? (
          <div className="grid min-w-0 grid-cols-1 gap-8 sm:grid-cols-3">
            {resolvedGroups.map((group) => (
              <nav key={group.title} aria-label={group.title} className="min-w-0">
                <h2 className="mb-3 text-sm font-semibold text-text">
                  {group.title}
                </h2>
                <ul className="space-y-2">
                  {group.links.map((link, index) => {
                    const href = link.href ? safePublicHref(link.href) : null;
                    const external =
                      href !== null &&
                      (link.external === true ||
                        href.startsWith("https://"));
                    const linkClass =
                      "inline-flex min-h-11 max-w-full items-center break-words text-sm text-muted transition-[filter] duration-150 ease-out hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action";
                    return (
                      <li key={`${group.title}-${link.label}-${index}`} className="min-w-0">
                        {href === null ? (
                          <span
                            data-testid="footer-link-text"
                            className={linkClass}
                          >
                            {link.label}
                          </span>
                        ) : external ? (
                          <a
                            href={href}
                            rel={link.rel ?? "noopener noreferrer"}
                            className={linkClass}
                          >
                            {link.label}
                          </a>
                        ) : (
                          <Link href={href} className={linkClass}>
                            {link.label}
                          </Link>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </nav>
            ))}
          </div>
        ) : null}
      </div>

      <div className="border-t border-bg">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-6 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <WordMark sizeClassName="text-sm font-semibold tracking-tight" />
          <p className="min-w-0 break-words text-xs text-muted">
            {copyrightText}
          </p>
        </div>
      </div>
    </footer>
  );
}

/** Footer real: agrega los links legales publicados desde el adaptador compartido. */
export async function StoreFooter(props: StoreFooterProps) {
  const legalLinks =
    props.legalLinks ?? (await getShopLegalLinks()).links;
  return <StoreFooterView {...props} legalLinks={legalLinks} />;
}

function PaymentMethodGlyph({ code }: { code: string }) {
  if (code === "binance_pay") return <BinanceIcon size={16} />;
  if (code === "qr_bob") return <QrIcon size={16} />;
  if (code === "wallet") return <WalletIcon size={16} />;
  return null;
}

function SocialIcon({ network }: { network: StoreFooterSocialNetwork }) {
  switch (network) {
    case "instagram":
      return <InstagramIcon />;
    case "x":
      return <XIcon />;
    case "youtube":
      return <YouTubeIcon />;
    case "facebook":
      return <FacebookIcon />;
    case "tiktok":
      return <TikTokIcon />;
  }
}

function WhatsAppIcon() {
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
      <path d="M21 11.5a8.5 8.5 0 0 1-12.6 7.4L4 20l1.2-4.2A8.5 8.5 0 1 1 21 11.5z" />
      <path d="M9 9.5c0 3 2.5 5.5 5.5 5.5" />
    </svg>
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

function FacebookIcon() {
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
      <path d="M14 8h3V4h-3a5 5 0 0 0-5 5v2H6v4h3v7h4v-7h3l1-4h-4V9a1 1 0 0 1 1-1z" />
    </svg>
  );
}

function TikTokIcon() {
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
      <path d="M14 4v10.5a3.5 3.5 0 1 1-3-3.46" />
      <path d="M14 4c.7 2 2 3.3 4 3.8V11c-1.6-.1-3-.5-4-1.2" />
    </svg>
  );
}
