/**
 * U4 — IP del cliente (AC-SF-28): hop confiable desde la derecha, nunca el extremo
 * izquierdo de `x-forwarded-for`, validada con `isIP` y fail-closed sin configuración.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  clientIpFromForwardedFor,
  parseTrustProxyHops,
  resolveClientIp,
} from "../../src/lib/net/client-ip.ts";

test("parseTrustProxyHops solo acepta enteros positivos", () => {
  assert.equal(parseTrustProxyHops("1"), 1);
  assert.equal(parseTrustProxyHops(" 2 "), 2);
  assert.equal(parseTrustProxyHops("0"), null);
  assert.equal(parseTrustProxyHops("-1"), null);
  assert.equal(parseTrustProxyHops("1.5"), null);
  assert.equal(parseTrustProxyHops(""), null);
  assert.equal(parseTrustProxyHops(undefined), null);
});

test("cuenta hops desde la derecha e ignora el extremo izquierdo spoofeado", () => {
  const forwarded = "203.0.113.7, 198.51.100.9";
  assert.equal(clientIpFromForwardedFor(forwarded, 1), "198.51.100.9");
  assert.equal(clientIpFromForwardedFor(forwarded, 2), "203.0.113.7");
  assert.equal(clientIpFromForwardedFor("6.6.6.6, 10.0.0.1, 172.16.0.9", 1), "172.16.0.9");
});

test("sin hops declarados o con menos hops que los pedidos → null (fail-closed)", () => {
  assert.equal(clientIpFromForwardedFor("203.0.113.7", null), null);
  assert.equal(clientIpFromForwardedFor("203.0.113.7", 0), null);
  assert.equal(clientIpFromForwardedFor("203.0.113.7", 2), null);
  assert.equal(clientIpFromForwardedFor(null, 1), null);
  assert.equal(clientIpFromForwardedFor("", 1), null);
});

test("candidato que no es IP válida → null, aunque el hop exista", () => {
  assert.equal(clientIpFromForwardedFor("not-an-ip, 198.51.100.9", 1), "198.51.100.9");
  assert.equal(clientIpFromForwardedFor("198.51.100.9, not-an-ip", 1), null);
  assert.equal(clientIpFromForwardedFor("198.51.100.9, ::1", 1), "::1");
});

test("resolveClientIp lee el header y falla cerrado sin TRUST_PROXY_HOPS", () => {
  const request = new Request("http://localhost/api/orders", {
    headers: { "x-forwarded-for": "203.0.113.7, 198.51.100.9" },
  });
  assert.equal(resolveClientIp(request, "1"), "198.51.100.9");
  assert.equal(resolveClientIp(request, undefined), null);
  assert.equal(resolveClientIp(request, "3"), null);
});
