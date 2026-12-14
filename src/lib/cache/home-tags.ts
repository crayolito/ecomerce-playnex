import { revalidateTag } from "next/cache";
import { newCorrelationId } from "../errors/correlation";
import { describeError, logEvent } from "../log/app-log";

/**
 * Tags y TTL de la lectura pública del home (specs/home-editable D10).
 * El contenido publicado no tiene importes ni label de moneda: se puede cachear
 * con tag; el borrador/preview nunca se cachea acá.
 */
export const HOME_PUBLISHED_TAG = "home:published";
export const HOME_CACHE_TTL_SECONDS = 300;
export const HOME_CACHE_KEY_PARTS = ["home", "published"] as const;

export type HomeRevalidateDeps = {
  revalidateTag?: (tag: string, profile: { expire: number }) => void;
  logger?: typeof logEvent;
};

/**
 * Invalidación explícita post-commit. Si falla, el dato ya está publicado:
 * se loguea y no se reporta como fallo del write.
 */
export function revalidateHomePublished(deps: HomeRevalidateDeps = {}): boolean {
  const tagFn = deps.revalidateTag ?? revalidateTag;
  const logger = deps.logger ?? logEvent;
  try {
    tagFn(HOME_PUBLISHED_TAG, { expire: 0 });
    return true;
  } catch (error) {
    logger("error", "home.cache.revalidate_error", {
      correlationId: newCorrelationId(),
      tag: HOME_PUBLISHED_TAG,
      message: describeError(error),
    });
    return false;
  }
}
