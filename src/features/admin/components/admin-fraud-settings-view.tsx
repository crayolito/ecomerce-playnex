"use client";

import { useId, useState, useTransition, type FormEvent } from "react";
import { toast } from "@/components/toast";
import { defaultTitleForCode } from "@/lib/errors/codes";
import { updateFraudSettingsAction } from "../actions/update-fraud-settings";
import { FRAUD_SETTINGS_FIELDS } from "../lib/fraud-settings-fields";
import { ADMIN_CTA_CLASS, ADMIN_INPUT_CLASS } from "../lib/admin-ui";
import type { FraudSettingsDTO, FraudSettingsPatch } from "../ports/fraud-settings-port";
import { ConfigAlert, ConfigCard, ConfigField, ConfigGroup } from "./admin-config-cards";

type FormErrors = { fraud?: string };

/** Código + texto de catálogo + correlación; nunca stack ni SQL. */
function errorLine(error: { code: string; correlationId: string }): string {
  return `${error.code}: ${defaultTitleForCode(error.code)} · ref. ${error.correlationId}`;
}

/** Estado editable del formulario antifraude: texto para no perder lo tipeado. */
function draftOf(settings: FraudSettingsDTO) {
  const text: Record<string, string> = {};
  const bools: Record<string, boolean> = {};
  for (const field of FRAUD_SETTINGS_FIELDS) {
    const value = settings[field.key];
    if (field.kind === "switch") bools[field.key] = value === true;
    else if (value !== null) text[field.key] = String(value);
  }
  return { text, bools };
}

/**
 * Patch de las 25 columnas. Forma/rango se validan acá para no perder el valor
 * tipeado; los CHECK reales siguen siendo del servidor (Antifraude).
 */
function buildPatch(text: Record<string, string>, bools: Record<string, boolean>) {
  const patch: FraudSettingsPatch = {};
  for (const field of FRAUD_SETTINGS_FIELDS) {
    const raw = (text[field.key] ?? "").trim();
    if (field.kind === "switch") {
      Object.assign(patch, { [field.key]: bools[field.key] === true });
      continue;
    }
    if (raw === "" && field.kind === "money" && field.nullable) {
      Object.assign(patch, { [field.key]: null });
      continue;
    }
    if (raw === "") return { message: `${field.label}: valor requerido.` };
    const value = Number(raw);
    const inRange = value >= (field.min ?? 0) && (field.max === undefined || value <= field.max);
    const valid = field.kind === "money" ? /^\d{1,12}(\.\d{1,2})?$/.test(raw) && inRange : Number.isInteger(value) && inRange;
    if (!valid) return { message: `${field.label}: valor fuera de rango (mínimo ${field.min ?? 0}).` };
    Object.assign(patch, { [field.key]: field.kind === "money" ? raw : value });
  }
  return { patch };
}

/** Orden fijo de los bloques; el título coincide con `group` de cada campo. */
const FRAUD_GROUPS = [
  {
    title: "Activación del motor",
    description: "Decide si los pedidos pagados se evalúan o se liberan directo.",
  },
  {
    title: "Umbrales de monto y decisión",
    description: "Montos en dólares para los pedidos nuevos (los pedidos históricos en bolivianos usan sus umbrales legados en Bs) y puntajes que separan un pedido normal, demorado o retenido para revisión manual.",
  },
  {
    title: "Puntajes por señal",
    description: "Cuántos puntos suma cada señal de riesgo; 0 apaga la señal en el puntaje.",
  },
  {
    title: "Ventanas y tiempos",
    description: "Cuánto tiempo hacia atrás se miran las señales y cuánto espera un pedido demorado.",
  },
  {
    title: "Controles de cuenta y dispositivo",
    description: "Bloqueos y límites que actúan al registrarse, iniciar sesión o comprar, con su propio interruptor.",
  },
] as const;

/**
 * Superficie de edición de `/admin/configuracion/antifraude` (CFG-7). Cada bloque
 * es una sección propia con título y propósito, y el guardado vive en una barra
 * al pie; el contenido de los 25 campos no cambia respecto a la versión previa.
 */
export function AdminFraudSettingsView({ initialSettings }: { initialSettings: FraudSettingsDTO }) {
  const baseId = useId();
  const [settings, setSettings] = useState(initialSettings);
  const [draft, setDraft] = useState(() => draftOf(initialSettings));
  const [errors, setErrors] = useState<FormErrors>({});
  const [pending, startTransition] = useTransition();

  const setError = (key: keyof FormErrors, message?: string) => setErrors((prev) => ({ ...prev, [key]: message }));
  const setText = (key: string, value: string) => setDraft((prev) => ({ ...prev, text: { ...prev.text, [key]: value } }));
  const setBool = (key: string, value: boolean) => setDraft((prev) => ({ ...prev, bools: { ...prev.bools, [key]: value } }));

  const handleFraud = (event: FormEvent) => {
    event.preventDefault();
    const built = buildPatch(draft.text, draft.bools);
    if ("message" in built) return setError("fraud", built.message);
    startTransition(async () => {
      const result = await updateFraudSettingsAction(built.patch);
      if (!result.ok) return setError("fraud", errorLine(result.error));
      setError("fraud");
      setSettings(result.data.settings);
      setDraft(draftOf(result.data.settings));
      toast.success("Configuración antifraude guardada");
    });
  };

  return (
    <>
      {!settings.enabled ? (
        <ConfigAlert tone="warning">
          Motor desactivado: guardar estos valores no lo activa. Solo el interruptor «Motor antifraude activado» lo habilita.
        </ConfigAlert>
      ) : null}

      <ConfigCard
        title="Cómo funciona el motor"
        description="Evaluación en tres pasos, con el ejemplo de los valores por defecto."
      >
        <ol className="list-decimal space-y-1 pl-5 text-sm leading-relaxed text-muted">
          <li>
            <span className="font-medium text-text">Suma puntos por señales.</span> Monto alto, monto de revisión manual, cuenta nueva,
            primera compra, ráfaga de pedidos y pago con cripto.
          </li>
          <li>
            <span className="font-medium text-text">Compara con las bandas y el monto.</span> El puntaje se compara con el mínimo de
            demora y el de retención; el monto se compara con el umbral de revisión manual.
          </li>
          <li>
            <span className="font-medium text-text">Decide.</span> Por debajo de la demora se libera normal; en la banda de demora espera
            los minutos configurados; desde la retención o el umbral de revisión manual queda retenido para revisión manual.
          </li>
        </ol>
        <p className="text-xs leading-relaxed text-muted">
          Si el motor está desactivado, los pedidos pagados no se evalúan y se liberan sin puntaje.
        </p>
        <p className="rounded-lg bg-surface px-3 py-2 text-xs leading-relaxed text-muted">
          <span className="font-medium text-text">Ejemplo con los valores por defecto:</span> una cuenta creada hace 2 horas hace su primer
          pedido por USD 85 y los umbrales de monto están en USD 72 (alto valor) y USD 300 (revisión manual). Suma 20 por cuenta nueva
          + 10 por primera compra + 30 por alto valor = 60 puntos; como el mínimo de retención es 51, el pedido queda retenido para
          revisión manual. Si el mismo pedido fuera por USD 45, sumaría 20 + 10 = 30 puntos, por debajo del mínimo de demora (31), y se
          liberaría normal. Un pedido desde USD 300 va directo a revisión manual aunque el puntaje sea bajo.
        </p>
      </ConfigCard>

      <form onSubmit={handleFraud} className="space-y-6" aria-busy={pending}>
        {FRAUD_GROUPS.map((group) => (
          <ConfigGroup key={group.title} title={group.title} description={group.description}>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {FRAUD_SETTINGS_FIELDS.filter((field) => field.group === group.title).map((field) => {
                const id = `${baseId}-${field.key}`;
                const helpId = `${id}-help`;
                return (
                  <ConfigField key={field.key} id={id} label={field.label} help={field.help} helpId={helpId}>
                    {field.kind === "switch" ? (
                      <div className="flex min-h-11 items-center gap-3">
                        <input id={id} type="checkbox" role="switch" aria-describedby={helpId}
                          checked={draft.bools[field.key] === true}
                          onChange={(event) => setBool(field.key, event.target.checked)}
                          className="h-5 w-5 rounded border-surface accent-[var(--color-action)]" />
                        <span className={`text-sm font-medium ${draft.bools[field.key] === true ? "text-success" : "text-muted"}`}>
                          {draft.bools[field.key] === true ? "Activado" : "Desactivado"}
                        </span>
                      </div>
                    ) : (
                      <input id={id} type="number" inputMode={field.kind === "money" ? "decimal" : "numeric"} min={field.min}
                        max={field.max} step={field.kind === "money" ? 0.01 : 1}
                        placeholder={field.nullable ? "Sin valor" : undefined}
                        value={draft.text[field.key] ?? ""} aria-describedby={helpId}
                        onChange={(event) => setText(field.key, event.target.value)}
                        className={`${ADMIN_INPUT_CLASS} tabular-nums`} />
                    )}
                  </ConfigField>
                );
              })}
            </div>
          </ConfigGroup>
        ))}
        {errors.fraud ? <ConfigAlert tone="error">{errors.fraud}</ConfigAlert> : null}
        <div className="flex flex-col gap-3 rounded-xl border border-surface bg-surface p-4 shadow-elevate-sm sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs leading-relaxed text-muted">
            Se guardan los 25 ajustes visibles de la sección; los rangos y reglas cruzadas se validan al guardar.
          </p>
          <button type="submit" className={`${ADMIN_CTA_CLASS} w-fit`} disabled={pending}>Guardar antifraude</button>
        </div>
      </form>
    </>
  );
}
