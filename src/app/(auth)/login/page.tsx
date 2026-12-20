import { Suspense } from "react";
import { connection } from "next/server";
import {
  authPagesMocks,
  resolveAuthUiPreviewState,
} from "../../../../data/auth-pages";
import { AuthLayout } from "@/features/auth-pages/components/auth-layout";
import { LoginForm } from "@/features/auth-pages/components/login-form";
import { decideLoginCaptcha } from "@/features/checkout/lib/turnstile/login-mode";
import { MarketingPanel } from "@/features/auth-pages/components/marketing-panel";
import { loadAuthGameArt } from "@/features/auth-pages/data/auth-games";

type LoginPageProps = {
  searchParams: Promise<{ error?: string; next?: string }>;
};

/**
 * /login — UI estática. `?error=field|submit|loading` overridea forceFlags del mock.
 * Suspense alrededor de searchParams — mismo requisito cacheComponents que carrito/PDP.
 */
export default function LoginPage({ searchParams }: LoginPageProps) {
  return (
    <Suspense fallback={<AuthPageFallback />}>
      <LoginPageBody searchParams={searchParams} />
    </Suspense>
  );
}

async function LoginPageBody({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  await connection();
  const captcha = decideLoginCaptcha(process.env);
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
        <LoginForm
          preview={preview}
          nextPath={params.next}
          turnstileSiteKey={captcha.status === "required" ? captcha.siteKey : null}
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
          <div className="h-8 w-48 rounded-md bg-surface" />
          <div className="h-4 w-64 rounded-md bg-surface" />
          <div className="h-11 w-full rounded-lg bg-surface" />
          <div className="h-11 w-full rounded-lg bg-surface" />
        </div>
      </div>
    </div>
  );
}
