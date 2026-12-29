import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { loadComponent, renderToHtml, React } from "../home-editable/render-helper.mjs";

const tableModule = loadComponent("src/features/admin/components/admin-customers-table.tsx");
const modalModule = loadComponent("src/features/admin/components/admin-customers-wallet-modal.tsx");
const { AdminCustomersTable } = tableModule;
const { AdminCustomersWalletModal } = modalModule;

const row = {
  id: "u1",
  name: "Cliente Uno",
  email: "uno@test.local",
  role: "customer",
  status: "active",
  anonymized: false,
  createdAt: "2026-01-01T00:00:00.000Z",
  lastLoginAt: null,
  spentBob: "0.00",
  spentUsd: "0.00",
  walletBalanceUsd: "25.50",
};

test("S1/S3: la tabla muestra la columna Saldo en USD y ofrece Ajustar saldo solo en acciones moderables", () => {
  const html = renderToHtml(
    React.createElement(AdminCustomersTable, {
      items: [row],
      canModerate: () => true,
      onStatusChange: () => {},
      onResellerChange: () => {},
      onWalletAdjust: () => {},
    }),
  );
  assert.match(html, /<th[^>]*>Saldo<\/th>/);
  assert.match(html, /25\.50 USD/);

  const blocked = renderToHtml(
    React.createElement(AdminCustomersTable, {
      items: [row],
      canModerate: () => false,
      onStatusChange: () => {},
      onResellerChange: () => {},
      onWalletAdjust: () => {},
    }),
  );
  assert.match(blocked, /<th[^>]*>Saldo<\/th>/);
  assert.equal(blocked.includes('aria-label="Acciones para'), false);

  const src = readFileSync("src/features/admin/components/admin-customers-table.tsx", "utf8");
  assert.match(src, /Ajustar saldo/);
  assert.match(src, /onWalletAdjust/);
  assert.match(src, /walletBalanceUsd/);
});

test("S3: modal accesible con saldo actual, acreditar/debitar, monto, nota, error visible y submit bloqueado", () => {
  const closed = renderToHtml(
    React.createElement(AdminCustomersWalletModal, {
      open: false,
      row,
      pending: false,
      error: null,
      onClose: () => {},
      onSubmit: () => {},
    }),
  );
  assert.equal(closed, "");

  const html = renderToHtml(
    React.createElement(AdminCustomersWalletModal, {
      open: true,
      row,
      pending: false,
      error: null,
      onClose: () => {},
      onSubmit: () => {},
    }),
  );
  assert.match(html, /role="dialog"/);
  assert.match(html, /aria-modal="true"/);
  assert.match(html, /Ajustar saldo/);
  assert.match(html, /Saldo actual/);
  assert.match(html, /25\.50 USD/);
  assert.match(html, /Acreditar/);
  assert.match(html, /Debitar/);
  assert.match(html, /Monto \(USD\)/);
  assert.match(html, /Nota \(1\.\.200\)/);
  assert.match(html, /required/);
  assert.match(html, /<button type="submit" disabled=""/);
  assert.equal(html.includes('role="alert"'), false);

  const withError = renderToHtml(
    React.createElement(AdminCustomersWalletModal, {
      open: true,
      row,
      pending: true,
      error: "INSUFFICIENT_WALLET: Saldo insuficiente",
      onClose: () => {},
      onSubmit: () => {},
    }),
  );
  assert.match(withError, /role="alert"/);
  assert.match(withError, /INSUFFICIENT_WALLET: Saldo insuficiente/);
  assert.match(withError, /disabled=""/);
  assert.match(withError, /Procesando…/);

  const src = readFileSync(
    "src/features/admin/components/admin-customers-wallet-modal.tsx",
    "utf8",
  );
  assert.match(src, /crypto\.randomUUID\(\)/);
  assert.match(src, /event\.key === "Escape"/);
  assert.match(src, /pending \? "Procesando…" : "Aplicar ajuste"/);

  const viewSrc = readFileSync(
    "src/features/admin/components/admin-customers-view.tsx",
    "utf8",
  );
  assert.match(viewSrc, /adjustCustomerWalletAction/);
  assert.match(viewSrc, /toast\.success/);
  assert.match(viewSrc, /router\.refresh\(\)/);
});
