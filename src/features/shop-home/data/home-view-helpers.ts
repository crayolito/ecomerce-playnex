import "server-only";
import { PAGE_FIXED_MAP } from "../../../../data/home-editable";
import { categoryDisplayName } from "../../category-listing/lib/category-labels";
import type {
  Destination,
  HeaderUtilityBar,
} from "../../../../data/home-editable.types";
import type { Queryable } from "../../../lib/db/queryable";
import { newCorrelationId } from "../../../lib/errors/correlation";
import { describeError, logEvent } from "../../../lib/log/app-log";
import { isSafeHttpsUrl } from "../lib/image-source";
import {
  resolveDestinationsBatch,
  type ResolvedDestination,
} from "./destinations";
import type {
  HomeViewWarning,
  ResolvedHeaderUtilityBar,
} from "./home-view-types";

export function safeLogMessage(error: unknown): string {
  return describeError(error).replace(/<[^>]*>/g, " ").replace(/[<>]/g, "");
}

/** Normaliza la barra utility: enabled solo si hay mensajes no vacíos. */
export function resolveUtilityBar(
  utilityBar: HeaderUtilityBar | null | undefined,
): ResolvedHeaderUtilityBar {
  const messages = (utilityBar?.messages ?? [])
    .map((message) => message.trim())
    .filter((message) => message.length > 0);
  return {
    enabled: utilityBar?.enabled === true && messages.length > 0,
    messages,
  };
}

export function replaceYear(text: string, year: number): string {
  return text.split("{year}").join(String(year));
}

export type LinkResolution = {
  broken: boolean;
  href: string | null;
  external: boolean;
  rel?: "noopener noreferrer";
};

export function resolveLink(destination: ResolvedDestination): LinkResolution {
  if (destination.type === "broken") {
    return { broken: true, href: null, external: false };
  }
  if (destination.type === "none") {
    return { broken: false, href: null, external: false };
  }
  if (destination.type === "url") {
    return {
      broken: false,
      href: destination.href,
      external: true,
      rel: destination.rel,
    };
  }
  return { broken: false, href: destination.href, external: false };
}

function fallbackDestination(input: Destination): ResolvedDestination {
  if (input.type === "none") return { type: "none", href: null };
  if (input.type === "url" && isSafeHttpsUrl(input.url)) {
    return {
      type: "url",
      href: input.url,
      external: true,
      rel: "noopener noreferrer",
    };
  }
  if (
    input.type === "page" &&
    Object.prototype.hasOwnProperty.call(PAGE_FIXED_MAP, input.page)
  ) {
    return { type: "page", href: PAGE_FIXED_MAP[input.page] };
  }
  return { type: "broken", href: null };
}

export async function resolveDestinationsSafely(
  db: Queryable,
  inputs: readonly Destination[],
  warnings: HomeViewWarning[],
  options: {
    resolveDestinations?: (
      inputs: readonly Destination[],
    ) => Promise<ResolvedDestination[]>;
    pageLookup?: (slugs: string[]) => Promise<string[]>;
    logger: typeof logEvent;
  },
): Promise<ResolvedDestination[]> {
  if (inputs.length === 0) return [];
  try {
    if (options.resolveDestinations) {
      return await options.resolveDestinations(inputs);
    }
    return await resolveDestinationsBatch(db, inputs, {
      pageLookup: options.pageLookup,
    });
  } catch (error) {
    options.logger("error", "home.destinations.error", {
      correlationId: newCorrelationId(),
      message: safeLogMessage(error),
    });
    warnings.push({ code: "DESTINATIONS_ERROR", path: "destinations" });
    return inputs.map(fallbackDestination);
  }
}

export async function queryActiveCategoriesByIds(
  db: Queryable,
  ids: readonly string[],
  logger: typeof logEvent,
): Promise<Map<string, { id: string; slug: string; name: string }>> {
  if (ids.length === 0) return new Map();
  try {
    const result = await db.query<{ id: string; slug: string; name: string }>(
      `SELECT id, slug, name FROM categories
       WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL AND status = 'active'`,
      [ids],
    );
    return new Map(
      result.rows.map((row) => [row.id, { ...row, name: categoryDisplayName(row.name) }]),
    );
  } catch (error) {
    logger("error", "home.categories.error", {
      correlationId: newCorrelationId(),
      message: safeLogMessage(error),
    });
    return new Map();
  }
}
