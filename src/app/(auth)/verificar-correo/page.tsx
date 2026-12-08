import { Suspense } from "react";
import { WordMark } from "@/components/word-mark";
import { VerifyEmailConfirm } from "@/features/cuenta/components/verify-email-confirm";

type VerificarCorreoPageProps = {
  searchParams: Promise<{ token?: string }>;
};

/**
 * `/verificar-correo` (U4/AC-V3): el render NO consume el token; el POST lo
 * hace. Los headers `no-store`/`no-referrer` los emite el proxy de Storefront
 * (U0.10) — esta página no los pisa.
 */
export default function VerificarCorreoPage({ searchParams }: VerificarCorreoPageProps) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center px-6 py-10">
      <div className="w-full max-w-md space-y-6 rounded-xl bg-surface p-6 shadow-elevate-md">
        <div className="flex items-center gap-3">
          <WordMark sizeClassName="text-xl font-semibold tracking-tight" />
        </div>
        <div className="space-y-2">
          <h1 className="text-2xl font-bold tracking-tight text-text">
            Verificar correo
          </h1>
          <p className="text-sm text-muted">
            Confirmá que este correo es tuyo para vincular tus compras de
            invitado.
          </p>
        </div>
        <Suspense fallback={<p className="text-sm text-muted">Cargando…</p>}>
          <VerificarCorreoBody searchParams={searchParams} />
        </Suspense>
      </div>
    </main>
  );
}

async function VerificarCorreoBody({ searchParams }: VerificarCorreoPageProps) {
  const params = await searchParams;
  return <VerifyEmailConfirm token={params.token ?? null} />;
}
