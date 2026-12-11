import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildDeliveryContent,
  externalRefFor,
  findLineByNotes,
  isDeliverable,
  normalizeCreditsBalance,
  normalizeLine,
  normalizeLinesPage,
  normalizePlans,
} from "../../src/features/vemper/domain/zonamovie-shape.ts";

// Formas tomadas de docs/proveedores/zonamovie-samples.md (valores sintéticos).
const PLANS = [
  {
    id: 132,
    name: "ZM DEMO 1H COMPLETO (prueba)",
    plan_type: "trial",
    duration_days: 1,
    duration_hours: null,
    duration_months: null,
    max_connections: 2,
    credit_cost: 0,
    is_trial: true,
    trial_free: 1,
    catchup_days: 0,
    bouquets: [{ id: 1, name: "CANALES GENERAL" }],
  },
  {
    id: 28,
    name: "LT - 1 Mes 4 Dispositivo",
    plan_type: "subscription",
    duration_days: 30,
    max_connections: 4,
    credit_cost: 3,
    is_trial: false,
  },
];

const LINE_PAGE = {
  total: 805,
  page: 1,
  per_page: 5,
  items: [
    {
      id: 142736,
      username: "u1",
      owner_id: 9831,
      owner_username: "owner1",
      plan_id: 28,
      plan_name: "LT - 1 Mes 4 Dispositivo",
      expires_at: "2027-01-10T00:06:30",
      is_active: true,
      is_trial: false,
      is_banned: false,
      max_connections: 4,
      created_at: "2026-12-10T00:06:31",
      last_connection_at: null,
      notes: null,
      contact_email: null,
      contact_phone: null,
    },
  ],
};

test("normalizePlans: array directo, créditos y banda is_trial", () => {
  const plans = normalizePlans(PLANS);
  assert.equal(plans.length, 2);
  assert.equal(plans[0].externalPriceId, "132");
  assert.equal(plans[0].isTrial, true);
  assert.equal(plans[0].credits, 0);
  assert.equal(plans[0].additionalFields.is_trial, true);
  assert.equal(plans[0].additionalFields.plan_type, "trial");
  assert.deepEqual(plans[0].additionalFields.bouquets, [{ id: 1, name: "CANALES GENERAL" }]);
  assert.equal(plans[1].isTrial, false);
  assert.equal(plans[1].credits, 3);
});

test("normalizePlans: tolera `{ data }`, basura y campos ausentes", () => {
  const plans = normalizePlans({ data: [null, {}, { id: 7 }] });
  assert.equal(plans.length, 1);
  assert.equal(plans[0].externalPriceId, "7");
  assert.equal(plans[0].credits, null);
  assert.equal(plans[0].isTrial, false);
  assert.equal(plans[0].title, null);
});

test("normalizeCreditsBalance: créditos del panel", () => {
  assert.equal(normalizeCreditsBalance({ credit_balance: 70, transactions: [] }), 70);
  assert.equal(normalizeCreditsBalance({ credit_balance: "70" }), 70);
  assert.equal(normalizeCreditsBalance({}), null);
  assert.equal(normalizeCreditsBalance(null), null);
});

test("normalizeLinesPage: paginación y items", () => {
  const page = normalizeLinesPage(LINE_PAGE);
  assert.equal(page.total, 805);
  assert.equal(page.page, 1);
  assert.equal(page.perPage, 5);
  assert.equal(page.items.length, 1);
  assert.equal(page.items[0].id, "142736");
  assert.equal(page.items[0].notes, null);
  assert.equal(page.items[0].isActive, true);
});

test("normalizeLine: ficha barata (credentials=false) no trae contraseña", () => {
  const line = normalizeLine({
    ...LINE_PAGE.items[0],
    bouquets: [{ id: 58, name: "LATIN45-TOP HC" }],
    password: null,
    host: "host.interno",
    links: null,
    credentials_included: false,
  });
  assert.ok(line);
  assert.equal(line.password, null);
  assert.equal(line.credentialsIncluded, false);
  assert.equal(line.host, "host.interno");
  assert.equal(isDeliverable(line), false);
});

test("normalizeLine: ficha con credenciales y enlaces", () => {
  const line = normalizeLine({
    ...LINE_PAGE.items[0],
    password: "clave",
    host: "host.interno",
    links: { m3u_ts: "ts-url", m3u_hls: "hls-url", epg: "epg-url" },
  });
  assert.ok(line);
  assert.equal(line.credentialsIncluded, true);
  assert.equal(isDeliverable(line), true);
  assert.deepEqual(line.links, { m3uTs: "ts-url", m3uHls: "hls-url", epg: "epg-url" });
});

test("isDeliverable: baneada o inactiva no se entrega", () => {
  const base = normalizeLine({ ...LINE_PAGE.items[0], password: "clave" });
  assert.ok(base);
  assert.equal(isDeliverable({ ...base, isBanned: true }), false);
  assert.equal(isDeliverable({ ...base, isActive: false }), false);
});

test("buildDeliveryContent: filas legibles, sin ids ni notas del proveedor", () => {
  const line = normalizeLine({
    ...LINE_PAGE.items[0],
    notes: "playnex:abc",
    password: "clave",
    host: "host.interno",
    links: { m3u_ts: "ts-url", m3u_hls: "hls-url", epg: "epg-url" },
  });
  assert.ok(line);
  const content = buildDeliveryContent(line);
  assert.ok(content);
  assert.equal(content.Usuario, "u1");
  assert.equal(content.Contraseña, "clave");
  assert.equal(content.Servidor, "host.interno");
  assert.equal(content["Lista M3U (TS)"], "ts-url");
  assert.equal(content["Guía EPG"], "epg-url");
  const json = JSON.stringify(content);
  assert.equal(json.includes("playnex:abc"), false);
  assert.equal(json.includes("142736"), false);
  assert.equal(json.includes("u1@"), false);
});

test("buildDeliveryContent: sin credenciales devuelve null (no hay nada que entregar)", () => {
  const line = normalizeLine({ ...LINE_PAGE.items[0], password: null });
  assert.ok(line);
  assert.equal(buildDeliveryContent(line), null);
});

test("correlación por notes: sólo la línea con el ref exacto", () => {
  const items = [
    normalizeLine({ ...LINE_PAGE.items[0], id: 1, notes: "playnex:item-a" }),
    normalizeLine({ ...LINE_PAGE.items[0], id: 2, notes: "playnex:item-b" }),
    normalizeLine({ ...LINE_PAGE.items[0], id: 3, notes: null }),
  ].filter((line) => line !== null);
  assert.equal(externalRefFor("item-a"), "playnex:item-a");
  const found = findLineByNotes(items, externalRefFor("item-a"));
  assert.equal(found?.id, "1");
  assert.equal(findLineByNotes(items, externalRefFor("item-z")), null);
});
