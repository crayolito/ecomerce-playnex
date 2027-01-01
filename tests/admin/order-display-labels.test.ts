import assert from "node:assert/strict";
import { test } from "node:test";
import {
  paymentMethodLabel,
  paymentStatusLabel,
  paymentStatusTone,
} from "../../src/features/admin/lib/order-display-labels.ts";

test("S3: métodos y estados de pago se muestran en español con fallback al código", () => {
  assert.equal(paymentMethodLabel("qr_bob"), "QR Boliviano");
  assert.equal(paymentMethodLabel("wallet"), "Saldo de la tienda");
  assert.equal(paymentMethodLabel("binance_pay"), "Binance Pay");
  assert.equal(paymentMethodLabel("otro_metodo"), "otro_metodo");

  assert.equal(paymentStatusLabel("created"), "Iniciado");
  assert.equal(paymentStatusLabel("pending"), "Pendiente");
  assert.equal(paymentStatusLabel("confirmed"), "Confirmado");
  assert.equal(paymentStatusLabel("late_confirmed"), "Confirmado tardío");
  assert.equal(paymentStatusLabel("failed"), "Falló");
  assert.equal(paymentStatusLabel("expired"), "Venció");
  assert.equal(paymentStatusLabel("mismatch"), "Monto no coincide");
  assert.equal(paymentStatusLabel("estado_nuevo"), "estado_nuevo");

  assert.equal(paymentStatusTone("confirmed"), "success");
  assert.equal(paymentStatusTone("late_confirmed"), "success");
  assert.equal(paymentStatusTone("pending"), "warning");
  assert.equal(paymentStatusTone("created"), "warning");
  assert.equal(paymentStatusTone("failed"), "danger");
  assert.equal(paymentStatusTone("mismatch"), "danger");
  assert.equal(paymentStatusTone("expired"), "muted");
  assert.equal(paymentStatusTone("desconocido"), "muted");
});
