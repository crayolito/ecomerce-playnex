import Link from "next/link";
import type { ReactNode } from "react";
import { ACCOUNT_CTA_CLASS } from "../lib/account-ui";
import { ActivityEmptyIcon } from "./account-nav-icons";

type AccountEmptyStateProps = {
  title: string;
  body: string;
  testId: string;
  illustration?: ReactNode;
  ctaLabel?: string;
  ctaHref?: string;
  onCtaClick?: () => void;
  ctaTestId?: string;
};

export function AccountEmptyState({
  title,
  body,
  testId,
  illustration,
  ctaLabel,
  ctaHref,
  onCtaClick,
  ctaTestId,
}: AccountEmptyStateProps) {
  const visual = illustration ?? (
    <ActivityEmptyIcon className="h-7 w-7 sm:h-8 sm:w-8" />
  );

  return (
    <div
      role="status"
      data-testid={testId}
      className="flex flex-col items-center justify-center rounded-xl bg-surface px-5 py-10 text-center shadow-elevate-sm sm:px-6 sm:py-12"
    >
      <div className="flex h-20 w-20 items-center justify-center text-muted sm:h-24 sm:w-24">
        {visual}
      </div>
      <p className="mt-3 text-base font-semibold text-text sm:mt-4">{title}</p>
      <p className="mt-1.5 max-w-md text-sm text-muted sm:mt-2">{body}</p>
      {ctaLabel && (ctaHref || onCtaClick) ? (
        ctaHref ? (
          <Link
            href={ctaHref}
            data-testid={ctaTestId}
            className={`${ACCOUNT_CTA_CLASS} mt-5`}
          >
            {ctaLabel}
          </Link>
        ) : (
          <button
            type="button"
            data-testid={ctaTestId}
            onClick={onCtaClick}
            className={`${ACCOUNT_CTA_CLASS} mt-5`}
          >
            {ctaLabel}
          </button>
        )
      ) : null}
    </div>
  );
}
