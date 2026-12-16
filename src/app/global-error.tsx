"use client";

import "./globals.css";
import { ErrorFallback } from "@/components/error-fallback";

export default function GlobalError({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  return (
    <html lang="es" className="h-full">
      <body className="min-h-full bg-bg font-sans text-text antialiased">
        <ErrorFallback error={error} retry={retry} />
      </body>
    </html>
  );
}
