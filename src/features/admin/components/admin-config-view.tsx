"use client";

import Link from "next/link";
import { useId, useState, useTransition, type FormEvent } from "react";
import { toast } from "@/components/toast";
import { defaultTitleForCode } from "@/lib/errors/codes";
import { updateFraudSettingsAction } from "../actions/update-fraud-settings";
import {
  updateDefaultCurrencyAction,
  updateLowStockThresholdAction,
  updateSupportContactAction,
} from "../actions/update-settings";
import { updateSettingsAction } from "../actions/settings-actions";
import type { SettingsView } from "../data/catalog-admin-ops";
import type { ConfigOverview } from "../data/settings";
import { FRAUD_SETTINGS_FIELDS } from "../lib/fraud-settings-fields";
import { ADMIN_CTA_CLASS, ADMIN_INPUT_CLASS, ADMIN_LINK_CLASS, ADMIN_PAGE_CLASS } from "../lib/admin-ui";
import type { FraudSettingsDTO, FraudSettingsPatch } from "../ports/fraud-settings-port";
import { ConfigAlert, ConfigCard, ConfigField, ConfigGroup } from "./admin-config-cards";
import { AdminConfigOwnership } from "./admin-config-ownership";
import { AdminFxCard, type FxCardCurrent, type FxHistoryRow } from "./admin-fx-card";

type FormErrors = { alerts?: string; contact?: string; fraud?: string; prices?: string; currency?: string };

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
    description: "Montos en bolivianos y puntajes que separan un pedido normal, demorado o retenido para revisión manual.",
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

/** Campos de precios editables (AC-PRECIOS-2); el schema del servidor es la fuente. */
const PRICE_FIELDS = [
  { key: "priceRoundingStep", label: "Paso de redondeo", help: "> 0, hasta 2 decimales; afecta los precios derivados." },
  { key: "minMarginPct", label: "Margen mínimo (%)", help: "0–1000; un precio manual por debajo no se publica." },
  { key: "defaultCommissionPct", label: "Comisión por defecto (%)", help: "0–1000; margen inicial propuesto en el import." },
  { key: "resellerDiscountPct", label: "Descuento revendedor (%)", help: "0–99; sólo aplica a sesiones revendedor." },
  { key: "reservationTtlMinutes", label: "TTL de reserva (min)", help: "1–1440; lo lee el checkout al crear la orden." },
] as const;

export function AdminConfigView({
  overview,
  fraudSettings,
  priceSettings,
  fxCurrent,
  fxHistory,
}: {
  overview: ConfigOverview & { emailSmtpConfigured: boolean };
  fraudSettings: FraudSettingsDTO;
  priceSettings: SettingsView | null;
  fxCurrent: FxCardCurrent | null;
  fxHistory: FxHistoryRow[] | null;
}) {
  const baseId = useId();
  const [threshold, setThreshold] = useState(() => String(overview.lowStockThreshold));
  const [email, setEmail] = useState(overview.supportEmail ?? "");
  const [whatsapp, setWhatsapp] = useState(overview.supportWhatsapp ?? "");
  const [currency, setCurrency] = useState(overview.defaultCurrency);
  const [settings, setSettings] = useState(fraudSettings);
  const [prices, setPrices] = useState<Record<string, string>>((): Record<string, string> =>
    priceSettings
      ? {
          priceRoundingStep: priceSettings.priceRoundingStep,
          minMarginPct: priceSettings.minMarginPct,
          defaultCommissionPct: priceSettings.defaultCommissionPct,
          resellerDiscountPct: priceSettings.resellerDiscountPct,
          reservationTtlMinutes: String(priceSettings.reservationTtlMinutes),
        }
      : {},
  );
  const [draft, setDraft] = useState(() => draftOf(fraudSettings));
  const [errors, setErrors] = useState<FormErrors>({});
  const [pending, startTransition] = useTransition();

  const setError = (key: keyof FormErrors, message?: string) => setErrors((prev) => ({ ...prev, [key]: message }));
  const setText = (key: string, value: string) => setDraft((prev) => ({ ...prev, text: { ...prev.text, [key]: value } }));
  const setBool = (key: string, value: boolean) => setDraft((prev) => ({ ...prev, bools: { ...prev.bools, [key]: value } }));

  const handlePrices = (event: FormEvent) => {
    event.preventDefault();
    const ttl = Number((prices.reservationTtlMinutes ?? "").trim());
    if (!Number.isInteger(ttl) || ttl < 1 || ttl > 1440) {
      return setError("prices", "TTL de reserva: entero entre 1 y 1440.");
    }
    const payload: Record<string, unknown> = { reservationTtlMinutes: ttl };
    for (const field of PRICE_FIELDS) {
      if (field.key === "reservationTtlMinutes") continue;
      const raw = (prices[field.key] ?? "").trim();
      if (!/^\d{1,6}(\.\d{1,2})?$/.test(raw)) {
        return setError("prices", `${field.label}: número con hasta 2 decimales.`);
      }
      payload[field.key] = raw;
    }
    startTransition(async () => {
      const result = await updateSettingsAction(payload);
      if (!result.ok) return setError("prices", errorLine(result.error));
      setError("prices");
      const updated = result.data as SettingsView;
      setPrices({
        priceRoundingStep: updated.priceRoundingStep,
        minMarginPct: updated.minMarginPct,
        defaultCommissionPct: updated.defaultCommissionPct,
        resellerDiscountPct: updated.resellerDiscountPct,
        reservationTtlMinutes: String(updated.reservationTtlMinutes),
      });
      toast.success("Precios y reservas guardados");
    });
  };

  const handleThreshold = (event: FormEvent) => {
    event.preventDefault();
    const value = Number(threshold.trim());
    if (!Number.isInteger(value) || value < 0) return setError("alerts", "El umbral debe ser un entero mayor o igual a 0.");
    startTransition(async () => {
      const result = await updateLowStockThresholdAction({ value });
      if (!result.ok) return setError("alerts", errorLine(result.error));
      setError("alerts");
      setThreshold(String(result.data.lowStockThreshold));
      toast.success("Umbral de stock bajo actualizado");
    });
  };

  const handleContact = (event: FormEvent) => {
    event.preventDefault();
    startTransition(async () => {
      const result = await updateSupportContactAction({
        supportEmail: email.trim() === "" ? null : email.trim(),
        supportWhatsapp: whatsapp.trim() === "" ? null : whatsapp.trim(),
      });
      if (!result.ok) return setError("contact", errorLine(result.error));
      setError("contact");
      setEmail(result.data.supportEmail ?? "");
      setWhatsapp(result.data.supportWhatsapp ?? "");
      toast.success("Contacto de soporte actualizado");
    });
  };

  const handleCurrency = (event: FormEvent) => {
    event.preventDefault();
    const value = currency === "USD" ? "USD" : "BOB";
    startTransition(async () => {
      const result = await updateDefaultCurrencyAction({ defaultCurrency: value });
      if (!result.ok) return setError("currency", errorLine(result.error));
      setError("currency");
      setCurrency(result.data.defaultCurrency);
      toast.success("Moneda por defecto actualizada");
    });
  };

  const handleFraud = (event: FormEvent) => {    event.preventDefault();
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

  const otherCurrency = currency === "BOB" ? "USD" : "BOB";
  const effectiveCurrency = overview.sellableCurrencies.includes(currency)
    ? currency
    : overview.sellableCurrencies.includes(otherCurrency)
      ? otherCurrency
      : null;

  return (
    <main data-testid="admin-configuracion" className={ADMIN_PAGE_CLASS}>
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">Configuración</h1>
        <p className="text-sm leading-relaxed text-muted">
          Editables acá: umbral de stock, contacto de soporte y motor antifraude. El resto se edita en su pantalla dueña.
        </p>
      </header>

      {overview.fxMissing ? (
        <ConfigAlert tone="warning">
          Tipo de cambio no cargado: la tienda no puede calcular precios en BOB. Cargalo en Catálogo y precios.
        </ConfigAlert>
      ) : null}

      <ConfigCard title="Alertas y contacto"
        description="Umbral global de stock bajo y canales públicos de soporte. Un campo vacío deja el canal sin configurar.">
        <form onSubmit={handleThreshold} className="flex flex-col gap-3 sm:flex-row sm:items-end" aria-busy={pending}>
          <div className="w-full sm:max-w-xs">
            <ConfigField id={`${baseId}-low-stock`} label="Umbral de stock bajo (unidades)"
              help="Entero ≥ 0; se compara contra las unidades disponibles." helpId={`${baseId}-low-stock-help`}>
              <input id={`${baseId}-low-stock`} type="number" inputMode="numeric" min={0} step={1} value={threshold}
                aria-describedby={`${baseId}-low-stock-help`} onChange={(event) => setThreshold(event.target.value)}
                className={`${ADMIN_INPUT_CLASS} tabular-nums`} />
            </ConfigField>
          </div>
          <button type="submit" className={`${ADMIN_CTA_CLASS} w-fit`} disabled={pending}>Guardar umbral</button>
        </form>
        {errors.alerts ? <ConfigAlert tone="error">{errors.alerts}</ConfigAlert> : null}

        <form onSubmit={handleContact} className="space-y-3" aria-busy={pending}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <ConfigField id={`${baseId}-support-email`} label="Email de soporte"
              help="Se muestra en /pedido y /soporte; vacío = sin canal." helpId={`${baseId}-support-email-help`}>
              <input id={`${baseId}-support-email`} type="email" autoComplete="email" placeholder="soporte@playnexstore.com"
                value={email} aria-describedby={`${baseId}-support-email-help`} onChange={(event) => setEmail(event.target.value)}
                className={ADMIN_INPUT_CLASS} />
            </ConfigField>
            <ConfigField id={`${baseId}-support-whatsapp`} label="WhatsApp de soporte"
              help="Formato E.164, por ejemplo +59170000000; vacío = sin canal." helpId={`${baseId}-support-whatsapp-help`}>
              <input id={`${baseId}-support-whatsapp`} type="tel" inputMode="tel" placeholder="+591..." value={whatsapp}
                aria-describedby={`${baseId}-support-whatsapp-help`} onChange={(event) => setWhatsapp(event.target.value)}
                className={ADMIN_INPUT_CLASS} />
            </ConfigField>
          </div>
          <button type="submit" className={`${ADMIN_CTA_CLASS} w-fit`} disabled={pending}>Guardar contacto</button>
        </form>
        {errors.contact ? <ConfigAlert tone="error">{errors.contact}</ConfigAlert> : null}
      </ConfigCard>

      <ConfigCard title="Moneda"
        description="Moneda por defecto que ve la tienda. El selector del storefront solo ofrece monedas con un medio de pago habilitado.">
        <form onSubmit={handleCurrency} className="flex flex-col gap-3 sm:flex-row sm:items-end" aria-busy={pending}>
          <div className="w-full sm:max-w-xs">
            <ConfigField id={`${baseId}-default-currency`} label="Moneda por defecto"
              help="Guardar una moneda sin medio de pago es válido: la tienda usa la otra hasta que el medio se habilite."
              helpId={`${baseId}-default-currency-help`}>
              <select id={`${baseId}-default-currency`} value={currency}
                aria-describedby={`${baseId}-default-currency-help`}
                onChange={(event) => setCurrency(event.target.value === "USD" ? "USD" : "BOB")}
                className={ADMIN_INPUT_CLASS}>
                <option value="BOB">Bolivianos (BOB)</option>
                <option value="USD">Dólares (USD)</option>
              </select>
            </ConfigField>
          </div>
          <button type="submit" className={`${ADMIN_CTA_CLASS} w-fit`} disabled={pending}>Guardar moneda</button>
        </form>
        {effectiveCurrency === null ? (
          <ConfigAlert tone="warning">
            Ninguna moneda tiene un medio de pago habilitado: la tienda queda sin forma de cobrar hasta habilitar uno.
          </ConfigAlert>
        ) : effectiveCurrency !== currency ? (
          <ConfigAlert tone="warning">
            {currency === "USD" ? "USD" : "BOB"} no tiene un medio de pago habilitado: la tienda va a usar {effectiveCurrency} mientras siga así.
          </ConfigAlert>
        ) : null}
        {errors.currency ? <ConfigAlert tone="error">{errors.currency}</ConfigAlert> : null}
      </ConfigCard>

      <ConfigCard title="Precios y reservas"
        description="Valores únicos de la tienda: redondeo, margen mínimo, comisión del import, descuento revendedor y TTL de reserva del checkout.">
        {priceSettings === null ? (
          <ConfigAlert tone="error">No se pudieron cargar los ajustes de precios; recargá la página.</ConfigAlert>
        ) : (
          <form onSubmit={handlePrices} className="space-y-4" aria-busy={pending}>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {PRICE_FIELDS.map((field) => {
                const id = `${baseId}-${field.key}`;
                const helpId = `${id}-help`;
                return (
                  <ConfigField key={field.key} id={id} label={field.label} help={field.help} helpId={helpId}>
                    <input
                      id={id}
                      type="number"
                      inputMode="decimal"
                      step="any"
                      value={prices[field.key] ?? ""}
                      aria-describedby={helpId}
                      onChange={(event) =>
                        setPrices((current) => ({ ...current, [field.key]: event.target.value }))
                      }
                      className={`${ADMIN_INPUT_CLASS} tabular-nums`}
                    />
                  </ConfigField>
                );
              })}
            </div>
            {errors.prices ? <ConfigAlert tone="error">{errors.prices}</ConfigAlert> : null}
            <div className="flex flex-wrap items-center gap-3">
              <button type="submit" className={ADMIN_CTA_CLASS} disabled={pending}>Guardar precios</button>
              <p className="text-xs text-muted">Cualquier otro campo del body se rechaza en el servidor.</p>
            </div>
          </form>
        )}
      </ConfigCard>

      <AdminFxCard current={fxCurrent} history={fxHistory} />

      <ConfigCard title="Antifraude"
        description="Cómo se evalúan los pedidos pagados y qué señales, umbrales y controles deciden si se liberan, se demoran o quedan retenidos para revisión manual.">
        {!settings.enabled ? (
          <ConfigAlert tone="warning">
            Motor desactivado: guardar estos valores no lo activa. Solo el interruptor «Motor antifraude activado» lo habilita.
          </ConfigAlert>
        ) : null}
        <div className="space-y-2 rounded-xl border border-surface bg-bg/40 p-4">
          <h3 className="text-sm font-semibold tracking-tight text-text">Cómo funciona el motor</h3>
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
            pedido por Bs 600 y los umbrales de monto están en 500 Bs (alto valor) y 2.000 Bs (revisión manual). Suma 20 por cuenta nueva
            + 10 por primera compra + 30 por alto valor = 60 puntos; como el mínimo de retención es 51, el pedido queda retenido para
            revisión manual. Si el mismo pedido fuera por Bs 300, sumaría 20 + 10 = 30 puntos, por debajo del mínimo de demora (31), y se
            liberaría normal. Un pedido desde 2.000 Bs va directo a revisión manual aunque el puntaje sea bajo.
          </p>
        </div>
        <form onSubmit={handleFraud} className="space-y-5" aria-busy={pending}>
          {FRAUD_GROUPS.map((group) => {
            const fields = FRAUD_SETTINGS_FIELDS.filter((field) => field.group === group.title);
            return (
              <ConfigGroup key={group.title} title={group.title} description={group.description}>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {fields.map((field) => {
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
            );
          })}
          {errors.fraud ? <ConfigAlert tone="error">{errors.fraud}</ConfigAlert> : null}
          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" className={ADMIN_CTA_CLASS} disabled={pending}>Guardar antifraude</button>
            <p className="text-xs text-muted">Se guardan los 25 ajustes de la sección; los rangos y reglas cruzadas se validan al guardar.</p>
          </div>
        </form>
      </ConfigCard>

      <ConfigCard title="Correo transaccional"
        description="Estado del SMTP que envía los correos de pedidos y cuenta. Solo se muestra si está configurado; nunca sus valores.">
        <p className="text-sm font-medium text-text">
          {overview.emailSmtpConfigured ? "SMTP configurado" : "SMTP no configurado"}
        </p>
        <p className="text-sm leading-relaxed text-muted">
          {overview.emailSmtpConfigured
            ? "El servidor puede autenticarse contra el SMTP y enviar correos."
            : "Falta la configuración SMTP en el entorno: el envío real y las pruebas quedan deshabilitados."}
        </p>
        <p className="text-sm leading-relaxed text-text">
          <Link href="/admin/plantillas-email" className={ADMIN_LINK_CLASS}>
            Plantillas de email
          </Link>
        </p>
      </ConfigCard>

      <ConfigCard title="Operación"
        description="La decisión de los reembolsos se toma en su pantalla dueña; acá no se ejecuta ninguna.">
        <p className="text-sm leading-relaxed text-text">
          Cola de solicitudes y devoluciones a coordinar:{" "}
          <Link href="/admin/pedidos/reembolsos" className={ADMIN_LINK_CLASS}>Pedidos · Reembolsos</Link>
        </p>
        <p className="text-sm leading-relaxed text-muted">
          Cada solicitud se decide por ítem (saldo o devolución manual). El dinero lo ejecuta Pagos.
        </p>
      </ConfigCard>

      <AdminConfigOwnership />
    </main>
  );
}
