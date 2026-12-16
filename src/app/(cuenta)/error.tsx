"use client";

import { ErrorFallback } from "@/components/error-fallback";

export default function AccountError({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  return <ErrorFallback error={error} retry={retry} />;
}
