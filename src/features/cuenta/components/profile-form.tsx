"use client";

import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";

type ProfileFormProps = {
  initialFullName: string | null;
  initialPhone: string | null;
};

type ProblemBody = { detail?: string; code?: string };

/**
 * `PATCH /api/account/profile` (U12/AC-P9): allowlist `fullName` + `phone`.
 * El correo NO se edita acá (D2: cambio de correo diferido).
 */
export function ProfileForm({ initialFullName, initialPhone }: ProfileFormProps) {
  const router = useRouter();
  const fullNameId = useId();
  const phoneId = useId();
  const [fullName, setFullName] = useState(initialFullName ?? "");
  const [phone, setPhone] = useState(initialPhone ?? "");
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState<"idle" | "saved" | "error">("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setStatus("idle");
    setErrorMessage(null);
    try {
      const res = await fetch("/api/account/profile", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fullName: fullName.trim(),
          phone: phone.trim() === "" ? null : phone.trim(),
        }),
      });
      if (!res.ok) {
        const problem = (await res.json().catch(() => ({}))) as ProblemBody;
        setStatus("error");
        setErrorMessage(problem.detail ?? "No pudimos guardar los cambios.");
        return;
      }
      setStatus("saved");
      router.refresh();
    } catch {
      setStatus("error");
      setErrorMessage("No pudimos guardar los cambios. Revisa tu conexión.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
      <Field label="Nombre" htmlFor={fullNameId}>
        <Input
          id={fullNameId}
          name="fullName"
          type="text"
          autoComplete="name"
          minLength={2}
          maxLength={120}
          value={fullName}
          onChange={(event) => setFullName(event.target.value)}
        />
      </Field>

      <Field label="Teléfono" htmlFor={phoneId} hint="Opcional. Formato +591 70000000.">
        <Input
          id={phoneId}
          name="phone"
          type="tel"
          autoComplete="tel"
          inputMode="tel"
          value={phone}
          onChange={(event) => setPhone(event.target.value)}
          placeholder="+591 70000000"
        />
      </Field>

      {status === "error" && errorMessage ? (
        <p role="alert" className="rounded-md border border-danger px-3 py-2 text-sm text-danger">
          {errorMessage}
        </p>
      ) : null}
      {status === "saved" ? (
        <p role="status" className="text-sm text-muted">
          Datos guardados.
        </p>
      ) : null}

      <div>
        <Button type="submit" disabled={pending} variant="primary" size="md">
          {pending ? "Guardando…" : "Guardar cambios"}
        </Button>
      </div>
    </form>
  );
}
