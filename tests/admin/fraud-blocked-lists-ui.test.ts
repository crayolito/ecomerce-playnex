/**
 * S2 — listas de IPs bloqueadas y dominios de email desechables editables
 * desde /admin/configuracion/antifraude, usando las actions admin existentes.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { loadComponent, renderToHtml, React } from "../home-editable/render-helper.mjs";

const ROOT = new URL("../../", import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, ROOT), "utf8");

const PAGE = read("src/app/(admin)/admin/configuracion/antifraude/page.tsx");
const LISTS = read("src/features/admin/components/admin-fraud-blocked-lists.tsx");
const { AdminFraudBlockedLists } = loadComponent(
  "src/features/admin/components/admin-fraud-blocked-lists.tsx",
);

const INITIAL = {
  ips: [
    {
      id: "11111111-1111-4111-8111-111111111111",
      ip: "203.0.113.10",
      reason: "Fraude confirmado",
      createdAt: "2026-12-22 10:00:00+00",
      createdBy: null,
    },
  ],
  domains: [
    {
      id: "22222222-2222-4222-8222-222222222222",
      domain: "mailinator.com",
      reason: null,
      createdAt: "2026-12-22 09:00:00+00",
      createdBy: null,
    },
  ],
};

test("S2: la página antifraude carga las listas bloqueadas y monta la sección editable", () => {
  assert.match(PAGE, /Promise\.all/);
  assert.match(PAGE, /listBlockedLists\(/);
  assert.match(PAGE, /AdminFraudBlockedLists/);
  assert.match(PAGE, /initialLoadError/);
});

test("S2: renderiza secciones, formularios accesibles y filas con Quitar", () => {
  const html = renderToHtml(
    React.createElement(AdminFraudBlockedLists, { initial: INITIAL }),
  );
  assert.match(html, /IPs bloqueadas/);
  assert.match(html, /Dominios de email desechables/);
  assert.match(html, /IP a bloquear/);
  assert.match(html, /Dominio a bloquear/);
  assert.match(html, /Motivo \(opcional\)/);
  assert.match(html, /Agregar IP/);
  assert.match(html, /Agregar dominio/);
  assert.match(html, /203\.0\.113\.10/);
  assert.match(html, /Fraude confirmado/);
  assert.match(html, /mailinator\.com/);
  assert.match(html, /2026-12-22/);
  assert.equal((html.match(/>Quitar</g) ?? []).length, 2);
  assert.match(html, /aria-live="polite"/);
  assert.match(html, /<label[^>]*for="[^"]*-ip"[^>]*>IP a bloquear<\/label>/);
  assert.match(html, /<label[^>]*for="[^"]*-domain"[^>]*>Dominio a bloquear<\/label>/);
  assert.match(html, /aria-describedby="[^"]*-ip-help"/);
});

test("S2: los estados vacíos se distinguen por primer uso", () => {
  const html = renderToHtml(
    React.createElement(AdminFraudBlockedLists, {
      initial: { ips: [], domains: [] },
    }),
  );
  assert.match(html, /No hay IPs bloqueadas todavía\./);
  assert.match(html, /No hay dominios bloqueados todavía\./);
});

test("S2: error de carga muestra alerta con Reintentar sin ocultar los formularios", () => {
  const html = renderToHtml(
    React.createElement(AdminFraudBlockedLists, {
      initial: null,
      initialLoadError: { code: "CATALOG_UNAVAILABLE", correlationId: "corr-123" },
    }),
  );
  assert.match(html, /role="alert"/);
  assert.match(html, /Reintentar/);
  assert.match(html, /corr-123/);
  assert.match(html, /Agregar IP/);
  assert.match(html, /Agregar dominio/);
});

test("S2: usa las actions existentes, pending deshabilita y no hay HTML crudo ni literales de color", () => {
  for (const action of [
    "addFraudBlockedIpAction",
    "removeFraudBlockedIpAction",
    "addFraudBlockedDomainAction",
    "removeFraudBlockedDomainAction",
    "listFraudBlockedListsAction",
  ]) {
    assert.match(LISTS, new RegExp(`${action}\\(`), `${action} debe usarse en la sección`);
  }
  assert.match(LISTS, /useTransition/);
  assert.match(LISTS, /disabled=\{ipsPending \|\| loadPending\}/);
  assert.match(LISTS, /disabled=\{domainsPending \|\| loadPending\}/);
  assert.doesNotMatch(LISTS, /dangerouslySetInnerHTML/);
  assert.doesNotMatch(LISTS, /#[0-9a-fA-F]{3,8}\b/);
  assert.match(LISTS, /Bloquear IPs de la lista/);
  assert.match(LISTS, /Bloquear emails desechables de la lista/);
});
