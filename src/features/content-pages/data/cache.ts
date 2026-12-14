import "server-only";
import { revalidatePath, revalidateTag } from "next/cache";
import { CONTENT_PAGES_TAG, contentPageTag } from "../../../lib/cache/content-tags";
import { newCorrelationId } from "../../../lib/errors/correlation";
import { describeError, logEvent } from "../../../lib/log/app-log";

export type ContentPageInvalidationInput = { slug: string; pageId: string };

export type ContentPageInvalidationPlan = {
  tags: string[];
  paths: string[];
};

export function contentPageInvalidationPlan({
  slug,
  pageId,
}: ContentPageInvalidationInput): ContentPageInvalidationPlan {
  return {
    tags: [CONTENT_PAGES_TAG, contentPageTag(slug)],
    paths: [`/${slug}`, "/admin/paginas", `/admin/paginas/${pageId}`],
  };
}

export type ContentCacheDeps = {
  revalidateTag?: (tag: string, profile: { expire: number }) => void;
  revalidatePath?: (path: string) => void;
  log?: typeof logEvent;
};

export function invalidateContentPageCache(
  input: ContentPageInvalidationInput,
  deps: ContentCacheDeps = {},
): void {
  const tagFn = deps.revalidateTag ?? revalidateTag;
  const pathFn = deps.revalidatePath ?? revalidatePath;
  const plan = contentPageInvalidationPlan(input);
  for (const tag of plan.tags) tagFn(tag, { expire: 0 });
  for (const path of plan.paths) pathFn(path);
}

export function safeInvalidateContentPageCache(
  input: ContentPageInvalidationInput,
  deps: ContentCacheDeps = {},
): void {
  try {
    invalidateContentPageCache(input, deps);
  } catch (error) {
    (deps.log ?? logEvent)("error", "content.cache.invalidation_error", {
      correlationId: newCorrelationId(),
      slug: input.slug,
      pageId: input.pageId,
      action: "content.cache.invalidate",
      message: describeError(error),
    });
  }
}
