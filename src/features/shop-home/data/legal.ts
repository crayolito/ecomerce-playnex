import "server-only";
import {
  getPublishedLegalLinks,
  type LegalPageSlug,
  type PublishedLegalLink,
} from "../../content-pages/data/legal-links";
import { newCorrelationId } from "../../../lib/errors/correlation";
import { describeError, logEvent } from "../../../lib/log/app-log";

export const REQUIRED_LEGAL_SLUGS: readonly LegalPageSlug[] = [
  "terminos",
  "privacidad",
];

const SLUG_LABELS: Record<LegalPageSlug, string> = {
  terminos: "Términos",
  privacidad: "Privacidad",
};

export type ShopLegalLinksState = {
  links: PublishedLegalLink[];
  missing: LegalPageSlug[];
  /** Advertencia legible para el panel admin; null si están ambos enlaces. */
  warning: string | null;
};

/**
 * Evalúa los enlaces legales publicados (O1/O3 2026-12-14): ausencia NUNCA
 * bloquea checkout ni correos; se omite el enlace, se registra un aviso
 * estructurado y el admin ve la advertencia.
 */
export function evaluateLegalLinks(links: PublishedLegalLink[]): ShopLegalLinksState {
  const present = new Set(links.map((link) => link.slug));
  const missing = REQUIRED_LEGAL_SLUGS.filter((slug) => !present.has(slug));
  const warning =
    missing.length > 0
      ? `Faltan páginas legales publicadas: ${missing.map((slug) => SLUG_LABELS[slug]).join(", ")}. Los enlaces se omiten en la tienda; no se bloquea el checkout.`
      : null;
  return { links, missing, warning };
}

function safeLogMessage(error: unknown): string {
  return describeError(error).replace(/<[^>]*>/g, " ").replace(/[<>]/g, "");
}

export type ShopLegalDeps = {
  getLinks?: () => Promise<PublishedLegalLink[]>;
  logger?: typeof logEvent;
};

/**
 * Adaptador único sobre `getPublishedLegalLinks()` de `paginas-html` (Q1):
 * si falla devuelve `[]` y loguea; si faltan enlaces registra
 * `home.legal_links.missing` con correlationId y la lista faltante.
 */
export async function getShopLegalLinks(
  deps: ShopLegalDeps = {},
): Promise<ShopLegalLinksState> {
  const loadLinks = deps.getLinks ?? getPublishedLegalLinks;
  const logger = deps.logger ?? logEvent;
  let links: PublishedLegalLink[];
  try {
    links = await loadLinks();
  } catch (error) {
    logger("error", "home.legal_links.error", {
      correlationId: newCorrelationId(),
      message: safeLogMessage(error),
    });
    links = [];
  }

  const state = evaluateLegalLinks(links);
  if (state.missing.length > 0) {
    logger("warn", "home.legal_links.missing", {
      correlationId: newCorrelationId(),
      missing: state.missing.join(","),
      count: state.missing.length,
    });
  }
  return state;
}
