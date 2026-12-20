import { Suspense } from "react";
import { connection } from "next/server";
import {
  authPagesMocks,
  resolveAuthUiPreviewState,
} from "../../../../data/auth-pages";
import { AuthLayout } from "@/features/auth-pages/components/auth-layout";
import { MarketingPanel } from "@/features/auth-pages/components/marketing-panel";
import { loadAuthGameArt } from "@/features/auth-pages/data/auth-games";
import { RegisterForm } from "@/features/auth-pages/components/register-form";
import { resolveTurnstileSiteKey } from "@/features/checkout/lib/turnstile/site-key";

type RegisterPageProps = {
  searchParams: Promise<{ error?: string }>;
};

/**
 * /register — UI estática. `?error=field|submit|loading` overridea forceFlags del mock.
 * Suspense alrededor de searchParams — mismo requisito cacheComponents que carrito/PDP.
 */
export default function RegisterPage({ searchParams }: RegisterPageProps) {
  return (
    <Suspense fallback={<AuthPageFallback />}>
      <RegisterPageBody searchParams={searchParams} />
    </Suspense>
  );
}

async function RegisterPageBody({ searchParams }: RegisterPageProps) {
  const params = await searchParams;
  await connection();
  const turnstileSiteKey = resolveTurnstileSiteKey();
  const preview = resolveAuthUiPreviewState(
    params.error,
    authPagesMocks.forceFlags,
  );
  const games = await loadAuthGameArt();

  return (
    <AuthLayout
      marketing={
        <MarketingPanel
          message={authPagesMocks.marketing}
          games={games}
        />
      }
      panel={
        <RegisterForm
          preview={preview}
          countries={authPagesMocks.countries}
          defaultCountryCode={authPagesMocks.defaultCountryCode}
          turnstileSiteKey={turnstileSiteKey}
        />
      }
    />
  );
}

function AuthPageFallback() {
  return (
    <div
      className="grid min-h-dvh grid-cols-1 lg:grid-cols-[1.2fr_1fr]"
      aria-busy="true"
      aria-live="polite"
    >
      <div className="hidden bg-surface lg:block" aria-hidden="true" />
      <div className="flex min-h-dvh flex-col justify-center px-6 py-10 sm:px-10">
        <div className="mx-auto w-full max-w-md space-y-4">
          <div className="flex items-center gap-3">
            <div className="h-12 w-12 rounded-lg bg-surface" />
            <div className="h-6 w-36 rounded-md bg-surface" aria-hidden="true" />
          </div>
          <div className="h-8 w-40 rounded-md bg-surface" />
          <div className="h-4 w-64 rounded-md bg-surface" />
          <div className="h-11 w-full rounded-lg bg-surface" />
          <div className="h-11 w-full rounded-lg bg-surface" />
          <div className="h-11 w-full rounded-lg bg-surface" />
        </div>
      </div>
    </div>
  );
}
