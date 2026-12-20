"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClassName } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { Panel } from "@/components/ui/surface";
import { GoogleAuthButton } from "../../auth-pages/components/google-auth-button";
import { authActionMessage } from "../../auth-pages/lib/action-error-message";

type ProblemBody = { code?: string };

/**
 * AC-SES-3/AC-UI-4: métodos de acceso en `/cuenta/ajustes`. Solo muestra si
 * hay contraseña y si Google está vinculado; nunca el `sub` ni el correo del
 * proveedor. Desvincular exige contraseña y no deja la cuenta sin método.
 */
export function AccessMethods({
  hasPassword,
  googleLinked,
}: {
  hasPassword: boolean;
  googleLinked: boolean;
}) {
  const router = useRouter();
  const passwordId = useId();
  const [confirming, setConfirming] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleUnlink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (currentPassword.length === 0 || pending) return;
    setPending(true);
    setErrorMessage(null);
    try {
      const res = await fetch("/api/auth/google/unlink", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ currentPassword }),
      });
      if (!res.ok) {
        const problem = (await res.json().catch(() => ({}))) as ProblemBody;
        setErrorMessage(authActionMessage(problem.code ?? ""));
        return;
      }
      setCurrentPassword("");
      setConfirming(false);
      router.refresh();
    } catch {
      setErrorMessage("No pudimos desvincular Google. Revisa tu conexión.");
    } finally {
      setPending(false);
    }
  }

  return (
    <Panel as="div" data-testid="access-methods" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <p className="text-sm font-medium text-text">Contraseña</p>
          <Badge tone={hasPassword ? "success" : "warning"}>
            {hasPassword ? "Configurada" : "No configurada"}
          </Badge>
        </div>
        {hasPassword ? null : (
          <Link
            href="/recuperar-contrasena"
            className={buttonClassName("outline", "md")}
          >
            Crear contraseña
          </Link>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4">
        <div className="space-y-1">
          <p className="text-sm font-medium text-text">Google</p>
          <Badge tone={googleLinked ? "success" : "neutral"}>
            {googleLinked ? "Vinculado" : "No vinculado"}
          </Badge>
        </div>
        {googleLinked ? null : <GoogleAuthButton intent="link" />}
      </div>

      {googleLinked && !hasPassword ? (
        <p className="text-sm text-muted">
          Es tu único método de acceso. Crea una contraseña para poder
          desvincular Google.
        </p>
      ) : null}

      {googleLinked && hasPassword ? (
        confirming ? (
          <form
            onSubmit={handleUnlink}
            className="flex flex-col gap-3 border-t border-white/10 pt-4"
            noValidate
          >
            <Field label="Confirma tu contraseña para desvincular" htmlFor={passwordId}>
              <Input
                id={passwordId}
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
              />
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button
                type="submit"
                disabled={pending || currentPassword.length === 0}
                variant="primary"
                size="md"
              >
                {pending ? "Desvinculando…" : "Confirmar desvinculación"}
              </Button>
              <Button
                type="button"
                onClick={() => {
                  setConfirming(false);
                  setCurrentPassword("");
                  setErrorMessage(null);
                }}
                variant="outline"
                size="md"
              >
                Cancelar
              </Button>
            </div>
          </form>
        ) : (
          <div>
            <Button
              type="button"
              data-testid="unlink-google"
              onClick={() => setConfirming(true)}
              variant="outline"
              size="md"
            >
              Desvincular Google
            </Button>
          </div>
        )
      ) : null}

      {errorMessage ? (
        <p role="alert" className="text-sm text-danger">
          {errorMessage}
        </p>
      ) : null}
    </Panel>
  );
}
