"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { AccountRoundAvatar } from "../../account/components/account-round-avatar";
import { MICHI_AVATAR_SRCS } from "../../account/lib/michi-avatars";

type AvatarFormProps = {
  initialAvatar: string | null;
  /** Michi estable que se muestra cuando no hay preset guardado. */
  defaultAvatar: string;
};

type ProblemBody = { detail?: string };

/**
 * `PATCH /api/account/profile` con `{ avatar }`: elige un michi de la allowlist
 * o quita el avatar guardado para volver al default estable.
 */
export function AvatarForm({ initialAvatar, defaultAvatar }: AvatarFormProps) {
  const router = useRouter();
  const [savedAvatar, setSavedAvatar] = useState<string | null>(initialAvatar);
  const [selectedAvatar, setSelectedAvatar] = useState<string | null>(
    initialAvatar,
  );
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState<"idle" | "saved" | "cleared" | "error">(
    "idle",
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const previewSrc = selectedAvatar ?? defaultAvatar;

  async function persist(nextAvatar: string | null) {
    if (pending) return;
    setPending(true);
    setStatus("idle");
    setErrorMessage(null);
    try {
      const response = await fetch("/api/account/profile", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ avatar: nextAvatar }),
      });
      if (!response.ok) {
        const problem = (await response.json().catch(() => ({}))) as ProblemBody;
        setStatus("error");
        setErrorMessage(
          problem.detail ?? "No pudimos guardar tu avatar. Intenta de nuevo.",
        );
        return;
      }
      setSavedAvatar(nextAvatar);
      setSelectedAvatar(nextAvatar);
      setStatus(nextAvatar === null ? "cleared" : "saved");
      router.refresh();
    } catch {
      setStatus("error");
      setErrorMessage("No pudimos guardar tu avatar. Revisa tu conexión.");
    } finally {
      setPending(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (selectedAvatar === null || selectedAvatar === savedAvatar) return;
    void persist(selectedAvatar);
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
      <div className="flex items-center gap-4">
        <AccountRoundAvatar src={previewSrc} alt="Avatar actual" size="lg" />
        <div className="min-w-0">
          <p className="text-base font-medium text-text">Tu michi</p>
          <p className="mt-1 text-sm text-muted">
            Elige uno de los michis o quita el avatar para usar el de siempre.
          </p>
        </div>
      </div>

      <ul
        className="grid grid-cols-5 gap-3 sm:grid-cols-10"
        aria-label="Michis disponibles"
      >
        {MICHI_AVATAR_SRCS.map((src, index) => {
          const selected = selectedAvatar === src;
          const label = `Michi ${index + 1}`;
          return (
            <li key={src} className="flex justify-center">
              <button
                type="button"
                aria-pressed={selected}
                aria-label={label}
                data-testid={`avatar-preset-${index + 1}`}
                disabled={pending}
                onClick={() => {
                  setSelectedAvatar(src);
                  setStatus("idle");
                }}
                className="rounded-full p-0.5 transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
              >
                <AccountRoundAvatar
                  src={src}
                  alt={label}
                  size="sm"
                  selected={selected}
                />
              </button>
            </li>
          );
        })}
      </ul>

      {status === "error" && errorMessage ? (
        <p
          role="alert"
          className="rounded-md border border-danger px-3 py-2 text-sm text-danger"
        >
          {errorMessage}
        </p>
      ) : null}
      {status === "saved" ? (
        <p role="status" className="text-sm text-muted">
          Avatar actualizado.
        </p>
      ) : null}
      {status === "cleared" ? (
        <p role="status" className="text-sm text-muted">
          Avatar quitado: volviste al michi por defecto.
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          variant="primary"
          size="md"
          disabled={
            pending || selectedAvatar === null || selectedAvatar === savedAvatar
          }
        >
          {pending ? "Guardando…" : "Guardar avatar"}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="md"
          disabled={pending || savedAvatar === null}
          onClick={() => void persist(null)}
          data-testid="avatar-clear"
        >
          Quitar avatar
        </Button>
      </div>
    </form>
  );
}
