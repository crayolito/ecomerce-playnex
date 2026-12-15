import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { WordMark } from "@/components/word-mark";
import { PasswordResetForm } from "@/features/cuenta/components/password-reset-form";
import { resolveTurnstileSiteKey } from "@/features/checkout/lib/turnstile/site-key";

type RecuperarContrasenaPageProps = {
  searchParams: Promise<{ token?: string }>;
};

/**
 * `/recuperar-contrasena` (U5): sin token pide el enlace; con token permite
 * definir la nueva contraseña. Headers `no-store`/`no-referrer` del proxy de
 * Storefront (U0.10); la página no los pisa.
 */
export default function RecuperarContrasenaPage({
  searchParams,
}: RecuperarContrasenaPageProps) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center px-6 py-10">
      <div className="w-full max-w-md space-y-6 rounded-xl bg-surface p-6 shadow-elevate-md">
        <WordMark sizeClassName="text-xl font-semibold tracking-tight" />
        <div className="space-y-2">
          <h1 className="text-2xl font-bold tracking-tight text-text">
            Recuperar contraseña
          </h1>
          <p className="text-sm text-muted">
            Te enviamos un enlace para elegir una contraseña nueva.
          </p>
        </div>
        <Suspense fallback={<p className="text-sm text-muted">Cargando…</p>}>
          <RecuperarContrasenaBody searchParams={searchParams} />
        </Suspense>
        <p className="text-center text-sm text-muted">
          <Link
            href="/login"
            className="inline-flex min-h-11 items-center font-medium text-action-text hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            Volver a iniciar sesión
          </Link>
        </p>
      </div>
    </main>
  );
}

async function RecuperarContrasenaBody({ searchParams }: RecuperarContrasenaPageProps) {
  const params = await searchParams;
  await connection();
  const turnstileSiteKey = resolveTurnstileSiteKey();
  return (
    <PasswordResetForm
      token={params.token ?? null}
      turnstileSiteKey={turnstileSiteKey}
    />
  );
}
