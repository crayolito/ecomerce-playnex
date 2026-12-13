import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getPool } from "@/lib/db/pool";
import { loadAccountSettings } from "@/lib/account/queries/account-summary";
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
        <h1 className="text-2xl font-bold tracking-tight text-text sm:text-3xl">
          Ajustes
        </h1>
        <p className="text-sm text-muted">Tus datos y tu contraseña.</p>
      </header>

      {settings.emailVerified ? null : <VerifyEmailBanner email={settings.email} />}

      <section aria-labelledby="perfil-heading" className="space-y-3">
        <h2 id="perfil-heading" className="text-base font-semibold text-text">
          Perfil
        </h2>
        <div className="rounded-xl bg-surface p-4">
          <p className="text-sm text-muted">Correo</p>
          <p
            data-testid="settings-email"
            className="mt-1 text-sm font-medium text-text"
          >
            {settings.email}
          </p>
          <p className="mt-1 text-xs text-muted">
            El cambio de correo todavía no está disponible.
          </p>
        </div>
        <ProfileForm
          initialFullName={settings.fullName}
          initialPhone={settings.phone}
        />
      </section>

      <section aria-labelledby="access-heading" className="space-y-3">
        <h2 id="access-heading" className="text-base font-semibold text-text">
          Métodos de acceso
        </h2>
        <AccessMethods
          hasPassword={settings.hasPassword}
          googleLinked={settings.googleLinked}
        />
      </section>

      <section aria-labelledby="password-heading" className="space-y-3">
        <h2 id="password-heading" className="text-base font-semibold text-text">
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
      <div className="h-8 w-40 rounded-md bg-surface" aria-hidden="true" />
      <div className="h-32 w-full rounded-xl bg-surface" aria-hidden="true" />
    </div>
  );
}
