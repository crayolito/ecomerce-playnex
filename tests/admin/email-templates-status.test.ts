/**
 * Nivel 1–2 — U-25: estado SMTP en Configuración y acceso a plantillas.
 *
 * AC-EM-14: `emailSmtpConfigured` es un booleano calculado desde env; el DTO y
 * el DOM no llevan host/usuario/password. El assert negativo sobre el VALOR
 * literal del entorno es lo que hace real el AC, no solo "no renderizar el campo".
 * AC-EM-12: el acceso a `/admin/plantillas-email` es visible en nav y Configuración.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  withSmtpStatus,
  type AdminConfigOverview,
} from "../../src/features/admin/application/config.ts";
import type { ConfigOverview } from "../../src/features/admin/data/settings.ts";

const ROOT = new URL("../../", import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, ROOT), "utf8");

const CONFIG_APP = read("src/features/admin/application/config.ts");
const CONFIG_VIEW = read("src/features/admin/components/admin-config-view.tsx");
const SIDEBAR = read("src/features/admin/components/admin-sidebar.tsx");
const ICONS = read("src/features/admin/components/admin-nav-icons.tsx");

/** Valores sembrados: si alguno aparece en el DTO/DOM, el AC-EM-14 está roto. */
const ENV_SEED = {
  SMTP_HOST: "smtp.sembrado-secreto.test",
  SMTP_USER: "usuario-sembrado@playnexstore.com",
  SMTP_PASS: "pass-sembrado-9f3a",
} as const;

const OVERVIEW: ConfigOverview = {
  lowStockThreshold: 3,
  supportEmail: null,
  supportWhatsapp: null,
  defaultCurrency: "BOB",
  sellableCurrencies: ["BOB"],
  priceRoundingStep: "0.50",
  resellerDiscountPct: "5.00",
  minMarginPct: "10.00",
  manualFulfillmentAlertMinutes: 120,
  reservationTtlMinutes: 30,
  providerLowBalanceUsd: null,
  fx: null,
  fxMissing: true,
};

test("getConfigOverview suma el booleano de SMTP desde env, nunca desde la DB", () => {
  assert.match(CONFIG_APP, /isSmtpConfigured\(/);
  assert.match(CONFIG_APP, /emailSmtpConfigured/);
  assert.match(CONFIG_APP, /readConfigOverview\(db\)/, "la config de tienda sigue viniendo de la DB");
  assert.doesNotMatch(CONFIG_APP, /readSmtpConfig/, "los valores SMTP no se leen para el DTO");
  assert.doesNotMatch(CONFIG_APP, /SMTP_(HOST|USER|PASS)/, "ningún nombre de credencial viaja al DTO");
});

test("con las tres credenciales el estado es true y sin SMTP_PASS es false", () => {
  const configured = withSmtpStatus(OVERVIEW, { NODE_ENV: "test", ...ENV_SEED });
  assert.equal(configured.emailSmtpConfigured, true);
  const unconfigured = withSmtpStatus(OVERVIEW, {
    NODE_ENV: "test",
    SMTP_HOST: ENV_SEED.SMTP_HOST,
    SMTP_USER: ENV_SEED.SMTP_USER,
  });
  assert.equal(unconfigured.emailSmtpConfigured, false);
});

test("el DTO serializado no contiene ningún valor del entorno", () => {
  const dto: AdminConfigOverview = withSmtpStatus(OVERVIEW, { NODE_ENV: "test", ...ENV_SEED });
  const json = JSON.stringify(dto);
  for (const value of Object.values(ENV_SEED)) {
    assert.equal(json.includes(value), false, `el DTO filtra ${value}`);
  }
  assert.equal(typeof dto.emailSmtpConfigured, "boolean");
  assert.deepEqual(
    Object.keys(dto).filter((key) => /smtp|host|user|pass/i.test(key)),
    ["emailSmtpConfigured"],
    "el único campo de credenciales del DTO es el booleano",
  );
});

test("la card de Configuración muestra el estado y enlaza a la pantalla", () => {
  assert.match(CONFIG_VIEW, /title="Correo transaccional"/);
  assert.match(CONFIG_VIEW, /overview\.emailSmtpConfigured \? "SMTP configurado" : "SMTP no configurado"/);
  assert.match(CONFIG_VIEW, /href="\/admin\/plantillas-email"/);
  assert.match(CONFIG_VIEW, /overview: ConfigOverview & \{ emailSmtpConfigured: boolean \}/);
  assert.doesNotMatch(CONFIG_VIEW, /SMTP_(HOST|USER|PASS)/, "la vista no nombra credenciales");
  assert.doesNotMatch(CONFIG_VIEW, /readSmtpConfig/, "la vista no lee configuración SMTP");
});

test("el nav admin tiene el item con ícono SVG, sin emoji", () => {
  assert.match(SIDEBAR, /href: "\/admin\/plantillas-email"/);
  assert.match(SIDEBAR, /label: "Plantillas de email"/);
  assert.match(SIDEBAR, /AdminEmailIcon/);
  assert.match(ICONS, /export function AdminEmailIcon/);
  const icon = ICONS.slice(ICONS.indexOf("export function AdminEmailIcon"), ICONS.indexOf("export function AdminSettingsIcon"));
  assert.match(icon, /<svg \{\.\.\.base\(className\)\}>/);
  assert.match(icon, /<rect /);
  assert.match(icon, /<path /);
});
