import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getPool } from "@/lib/db/pool";
import { loadAccountSettings } from "@/lib/account/queries/account-summary";
import { Panel } from "@/components/ui/surface";
import { Skeleton } from "@/components/ui/skeleton";
import { AccessMethods } from "@/features/cuenta/components/access-methods";
import { PasswordForm } from "@/features/cuenta/components/password-form";
import { ProfileForm } from "@/features/cuenta/components/profile-form";
import { VerifyEmailBanner } from "@/features/cuenta/components/verify-email-banner";
import { getCuentaSession } from "@/features/cuenta/lib/current-session";

export const dynamic = "force-dynamic";

/**
 * `/cuenta/ajustes` (U12): perfil (nombre/teléfono) + contraseña. Sin avatar,
 * sin país, sin 2FA y sin desactivar cuenta (enmienda 2 / U14b).
 */
export default function CuentaAjustesPage() {
  return (
    <Suspense fallback={<SettingsFallback />}>
      <AjustesBody />
    </Suspense>
  );
}

async function AjustesBody() {
  const session = await getCuentaSession();
  if (!session) redirect("/login?next=/cuenta/ajustes");

  const settings = await loadAccountSettings(getPool(), session.userId);
  if (!settings) redirect("/login?next=/cuenta/ajustes");

  return (
    <main
      data-testid="cuenta-ajustes"
      className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-6 sm:px-6 sm:py-10"
    >
      <header className="space-y-1">
        <h1 className="text-h2 font-bold tracking-tight text-text">Ajustes</h1>
        <p className="text-sm text-muted">Tus datos y tu contraseña.</p>
      </header>

      {settings.emailVerified ? null : <VerifyEmailBanner email={settings.email} />}

      <section aria-labelledby="perfil-heading" className="space-y-4">
        <h2 id="perfil-heading" className="text-h3 font-semibold text-text">
          Perfil
        </h2>
        <Panel as="div" className="flex flex-col gap-1">
          <p className="text-xs text-muted">Correo</p>
          <p
            data-testid="settings-email"
            className="text-base font-medium text-text"
          >
            {settings.email}
          </p>
          <p className="mt-1 text-xs text-muted">
            El cambio de correo todavía no está disponible.
          </p>
        </Panel>
        <ProfileForm
          initialFullName={settings.fullName}
          initialPhone={settings.phone}
        />
      </section>

      <section aria-labelledby="access-heading" className="space-y-4">
        <h2 id="access-heading" className="text-h3 font-semibold text-text">
          Métodos de acceso
        </h2>
        <AccessMethods
          hasPassword={settings.hasPassword}
          googleLinked={settings.googleLinked}
        />
      </section>

      <section aria-labelledby="password-heading" className="space-y-4">
        <h2 id="password-heading" className="text-h3 font-semibold text-text">
          Contraseña
        </h2>
        <PasswordForm hasPassword={settings.hasPassword} />
      </section>
    </main>
  );
}

function SettingsFallback() {
  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 px-4 py-6 sm:px-6 sm:py-10">
      <Skeleton className="h-8 w-40" />
      <Skeleton className="h-20 w-full rounded-lg" />
      <Skeleton className="h-36 w-full rounded-lg" />
    </div>
  );
}
