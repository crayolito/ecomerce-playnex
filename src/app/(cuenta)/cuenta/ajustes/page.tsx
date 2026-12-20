import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getPool } from "@/lib/db/pool";
import { loadAccountSettings } from "@/lib/account/queries/account-summary";
import { Panel } from "@/components/ui/surface";
import { Skeleton } from "@/components/ui/skeleton";
import {
  isMichiAvatarPreset,
  resolveUserAvatar,
} from "@/features/account/lib/user-avatar";
import { loadUserAvatar } from "@/features/account/server/user-avatar";
import { AccessMethods } from "@/features/cuenta/components/access-methods";
import { AvatarForm } from "@/features/cuenta/components/avatar-form";
import { PasswordForm } from "@/features/cuenta/components/password-form";
import { ProfileForm } from "@/features/cuenta/components/profile-form";
import { getCuentaSession } from "@/features/cuenta/lib/current-session";

export const dynamic = "force-dynamic";

/**
 * `/cuenta/ajustes` (U12 + S15): avatar (michis persistidos), perfil
 * (nombre/teléfono) + contraseña. Sin país, sin 2FA y sin desactivar cuenta.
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

  const pool = getPool();
  const [settings, avatar] = await Promise.all([
    loadAccountSettings(pool, session.userId),
    loadUserAvatar(pool, session.userId),
  ]);
  if (!settings) redirect("/login?next=/cuenta/ajustes");
  const persistedAvatar = isMichiAvatarPreset(avatar) ? avatar : null;
  const defaultAvatar = resolveUserAvatar(null, session.userId);

  return (
    <main
      data-testid="cuenta-ajustes"
      className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-6 sm:px-6 sm:py-10"
    >
      <header className="space-y-1">
        <h1 className="text-h2 font-bold tracking-tight text-text">Ajustes</h1>
        <p className="text-sm text-muted">Tu avatar, tus datos y tu contraseña.</p>
      </header>

      <section aria-labelledby="avatar-heading" className="space-y-4">
        <h2 id="avatar-heading" className="text-h3 font-semibold text-text">
          Avatar
        </h2>
        <Panel as="div" className="p-4 sm:p-5">
          <AvatarForm
            initialAvatar={persistedAvatar}
            defaultAvatar={defaultAvatar}
          />
        </Panel>
      </section>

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
