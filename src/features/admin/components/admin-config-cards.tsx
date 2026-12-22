import type { ReactNode } from "react";

/** Tarjeta, campo y aviso compartidos de CFG con los tokens ya usados por el panel. */
export function ConfigCard(props: { title: string; description?: string; children: ReactNode }) {
  return (
    <section className="space-y-4 rounded-xl bg-surface p-4 shadow-elevate-sm sm:p-5">
      <header className="space-y-1">
        <h2 className="text-lg font-semibold tracking-tight text-text">{props.title}</h2>
        {props.description ? <p className="text-sm leading-relaxed text-muted">{props.description}</p> : null}
      </header>
      {props.children}
    </section>
  );
}

/** Sección independiente dentro de una página, con la misma superficie del panel. */
export function ConfigGroup(props: { title: string; description?: string; children: ReactNode }) {
  return (
    <section className="space-y-4 rounded-xl bg-surface p-4 shadow-elevate-sm sm:p-5">
      <header className="space-y-1">
        <h2 className="text-lg font-semibold tracking-tight text-text">{props.title}</h2>
        {props.description ? <p className="text-sm leading-relaxed text-muted">{props.description}</p> : null}
      </header>
      {props.children}
    </section>
  );
}

/** Label real + control + ayuda enlazada por `aria-describedby`. */
export function ConfigField(props: { id: string; label: string; help?: string; helpId?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={props.id} className="text-sm font-medium text-text">{props.label}</label>
      {props.children}
      {props.help && props.helpId ? <p id={props.helpId} className="text-xs leading-relaxed text-muted">{props.help}</p> : null}
    </div>
  );
}

/** `error` ⇒ role=alert; `warning` ⇒ role=status (aviso, no fallo de la acción). */
export function ConfigAlert(props: { tone: "error" | "warning"; children: ReactNode }) {
  const tone =
    props.tone === "error" ? "border-danger/40 bg-danger/10 text-danger" : "border-warning/40 bg-warning/10 text-warning";
  return (
    <div
      role={props.tone === "error" ? "alert" : "status"}
      className={`rounded-xl border px-3 py-2.5 text-sm leading-relaxed ${tone}`}
    >
      {props.children}
    </div>
  );
}
