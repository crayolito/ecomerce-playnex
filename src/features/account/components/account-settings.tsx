"use client";

import { useId, useMemo, useState } from "react";
import type {
  AccountSettingsMocks,
  AccountUser,
} from "../../../../data/account.types";
import { StatusModal } from "@/components/status-modal";
import { toast } from "@/components/toast";
import {
  pickMichiAvatar,
  randomMichiAvatar,
} from "../lib/michi-avatars";
import {
  ACCOUNT_CTA_CLASS,
  ACCOUNT_INPUT_CLASS,
  ACCOUNT_PAGE_CLASS,
  ACCOUNT_SECONDARY_CTA_CLASS,
} from "../lib/account-ui";
import { AccountRoundAvatar } from "./account-round-avatar";

type AccountSettingsProps = {
  user: AccountUser;
  settings: AccountSettingsMocks;
};

export function AccountSettings({ user, settings }: AccountSettingsProps) {
  const defaultSrc = useMemo(
    () => user.avatarUrl ?? pickMichiAvatar(user.nombre),
    [user.avatarUrl, user.nombre],
  );

  const [selectedSrc, setSelectedSrc] = useState(defaultSrc);
  const [uploadedPreview, setUploadedPreview] = useState<string | null>(null);
  const [nombre, setNombre] = useState(user.nombre);
  const [email, setEmail] = useState(user.email);
  const [telefono, setTelefono] = useState(user.telefono);
  const [countryCode, setCountryCode] = useState(settings.countryCodeDefault);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [deactivateOpen, setDeactivateOpen] = useState(false);
  const [uploadLabel, setUploadLabel] = useState<string | null>(null);

  const avatarHeadingId = useId();
  const profileHeadingId = useId();
  const securityHeadingId = useId();
  const actionsHeadingId = useId();
  const fileId = useId();

  const displaySrc = uploadedPreview ?? selectedSrc;

  function handleUpload(file: File | undefined) {
    if (!file) {
      setUploadLabel(null);
      if (uploadedPreview) {
        URL.revokeObjectURL(uploadedPreview);
      }
      setUploadedPreview(null);
      setSelectedSrc(randomMichiAvatar());
      return;
    }

    if (uploadedPreview) {
      URL.revokeObjectURL(uploadedPreview);
    }
    const url = URL.createObjectURL(file);
    setUploadedPreview(url);
    setUploadLabel(file.name);
  }

  return (
    <main data-testid="account-settings" className={ACCOUNT_PAGE_CLASS}>
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">
          Mis Ajustes
        </h1>
        <p className="max-w-xl text-sm text-muted sm:text-base">
          Avatar, perfil y seguridad de tu cuenta (mock).
        </p>
      </header>

      <section
        aria-labelledby={avatarHeadingId}
        className="space-y-4 rounded-xl bg-surface p-5 shadow-elevate-sm sm:p-6"
      >
        <div className="flex items-center gap-4">
          <AccountRoundAvatar
            src={displaySrc}
            alt="Avatar actual"
            size="lg"
          />
          <div className="min-w-0">
            <h2
              id={avatarHeadingId}
              className="text-base font-semibold text-text"
            >
              Avatar
            </h2>
            <p className="mt-1 text-sm text-muted">
              Círculo fijo. Si no subís foto, se usa un michi al azar.
            </p>
          </div>
        </div>

        <ul className="grid grid-cols-5 gap-3 sm:grid-cols-10">
          {settings.avatarPresets.map((preset) => {
            const selected =
              !uploadedPreview && selectedSrc === preset.src;
            return (
              <li key={preset.id} className="flex justify-center">
                <button
                  type="button"
                  aria-pressed={selected}
                  aria-label={preset.label}
                  data-testid={`avatar-preset-${preset.id}`}
                  onClick={() => {
                    if (uploadedPreview) {
                      URL.revokeObjectURL(uploadedPreview);
                      setUploadedPreview(null);
                      setUploadLabel(null);
                    }
                    setSelectedSrc(preset.src);
                  }}
                  className="rounded-full p-0.5 transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
                >
                  <AccountRoundAvatar
                    src={preset.src}
                    alt={preset.label}
                    size="sm"
                    selected={selected}
                  />
                </button>
              </li>
            );
          })}
        </ul>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <label
            htmlFor={fileId}
            className={`${ACCOUNT_SECONDARY_CTA_CLASS} w-fit cursor-pointer`}
          >
            Subir foto
          </label>
          <input
            id={fileId}
            type="file"
            accept="image/*"
            className="sr-only"
            data-testid="avatar-upload-input"
            onChange={(event) => handleUpload(event.target.files?.[0])}
          />
          <p className="text-sm text-muted">
            {uploadLabel ?? "Ningún archivo seleccionado."}
          </p>
          <button
            type="button"
            className={`${ACCOUNT_CTA_CLASS} w-fit sm:ml-auto`}
            data-testid="avatar-update"
            onClick={() => toast.success("Cambios guardados")}
          >
            Actualizar avatar
          </button>
        </div>
      </section>

      <section
        aria-labelledby={profileHeadingId}
        className="space-y-4 rounded-xl bg-surface p-5 shadow-elevate-sm sm:p-6"
      >
        <h2 id={profileHeadingId} className="text-base font-semibold text-text">
          Perfil público
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field
            id="settings-nombre"
            label="Usuario"
            value={nombre}
            onChange={setNombre}
            autoComplete="username"
          />
          <Field
            id="settings-email"
            label="Correo"
            type="email"
            value={email}
            onChange={setEmail}
            autoComplete="email"
          />
          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <label htmlFor="settings-phone" className="text-sm font-medium text-text">
              Teléfono
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <select
                aria-label="Código de país"
                value={countryCode}
                onChange={(event) => setCountryCode(event.target.value)}
                className={`${ACCOUNT_INPUT_CLASS} sm:max-w-44`}
                data-testid="settings-country"
              >
                <option value={settings.countryCodeDefault}>
                  {settings.countryLabelDefault} ({settings.countryCodeDefault})
                </option>
                <option value="+54">Argentina (+54)</option>
                <option value="+51">Perú (+51)</option>
                <option value="+56">Chile (+56)</option>
              </select>
              <input
                id="settings-phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel-national"
                value={telefono}
                onChange={(event) => setTelefono(event.target.value)}
                className={ACCOUNT_INPUT_CLASS}
              />
            </div>
          </div>
        </div>
        <button
          type="button"
          className={`${ACCOUNT_CTA_CLASS} w-fit`}
          data-testid="settings-save-profile"
          onClick={() => toast.success("Cambios guardados")}
        >
          Guardar cambios
        </button>
      </section>

      <section
        aria-labelledby={securityHeadingId}
        className="space-y-4 rounded-xl bg-surface p-5 shadow-elevate-sm sm:p-6"
      >
        <h2 id={securityHeadingId} className="text-base font-semibold text-text">
          Seguridad
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field
            id="settings-current-password"
            label="Contraseña actual"
            type="password"
            value={currentPassword}
            onChange={setCurrentPassword}
            autoComplete="current-password"
          />
          <Field
            id="settings-new-password"
            label="Nueva contraseña"
            type="password"
            value={newPassword}
            onChange={setNewPassword}
            autoComplete="new-password"
          />
        </div>
        <button
          type="button"
          className={`${ACCOUNT_CTA_CLASS} w-fit`}
          data-testid="settings-update-password"
          onClick={() => toast.success("Cambios guardados")}
        >
          Actualizar contraseña
        </button>
      </section>

      <section
        aria-labelledby={actionsHeadingId}
        className="flex flex-col gap-3 rounded-xl bg-surface p-5 shadow-elevate-sm sm:flex-row sm:items-center sm:justify-between sm:p-6"
      >
        <div>
          <h2 id={actionsHeadingId} className="text-base font-semibold text-text">
            Acciones rápidas
          </h2>
          <p className="mt-1 text-sm text-muted">
            Guarda todos los cambios o desactiva la cuenta.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={ACCOUNT_CTA_CLASS}
            data-testid="settings-save-all"
            onClick={() => toast.success("Cambios guardados")}
          >
            Guardar todo
          </button>
          <button
            type="button"
            className={ACCOUNT_SECONDARY_CTA_CLASS}
            data-testid="settings-deactivate"
            onClick={() => setDeactivateOpen(true)}
          >
            Desactivar cuenta
          </button>
        </div>
      </section>

      <StatusModal
        open={deactivateOpen}
        status="warning"
        title="¿Desactivar tu cuenta?"
        description="Esta acción es un mock: no borra datos reales. Confirma solo si quieres simular la desactivación."
        primaryLabel="Desactivar"
        secondaryLabel="Cancelar"
        onPrimary={() => setDeactivateOpen(false)}
        onSecondary={() => setDeactivateOpen(false)}
      />
    </main>
  );
}

function Field({
  id,
  label,
  value,
  onChange,
  type = "text",
  autoComplete,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  autoComplete?: string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-text">
        {label}
      </label>
      <input
        id={id}
        type={type}
        value={value}
        autoComplete={autoComplete}
        onChange={(event) => onChange(event.target.value)}
        className={ACCOUNT_INPUT_CLASS}
      />
    </div>
  );
}
