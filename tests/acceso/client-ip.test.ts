import assert from "node:assert/strict";
import { test } from "node:test";
import {
  clientIpFromForwardedFor,
  parseTrustProxyHops,
  resolveClientIp,
} from "../../src/lib/net/client-ip.ts";

function requestWith(forwardedFor?: string): { headers: Headers } {
  const headers = new Headers();
  if (forwardedFor !== undefined) {
    headers.set("x-forwarded-for", forwardedFor);
  }
  return { headers };
}

test("parseTrustProxyHops: solo enteros positivos; el resto falla cerrado", () => {
  for (const raw of [
    undefined,
    null,
    "",
    " ",
    "0",
    "-1",
    "1.5",
    "abc",
    "1e2",
    "01",
    "Infinity",
    "9007199254740992",
  ]) {
    assert.equal(parseTrustProxyHops(raw), null, `debe ser null: ${String(raw)}`);
  }
  assert.equal(parseTrustProxyHops("1"), 1);
  assert.equal(parseTrustProxyHops("2"), 2);
  assert.equal(parseTrustProxyHops("12"), 12);
  assert.equal(parseTrustProxyHops(" 3 "), 3);
});

test("clientIpFromForwardedFor: toma el hop desde la derecha (proxy de borde)", () => {
  assert.equal(clientIpFromForwardedFor("203.0.113.7", 1), "203.0.113.7");
  assert.equal(
    clientIpFromForwardedFor("198.51.100.9, 203.0.113.7", 1),
    "203.0.113.7",
  );
  assert.equal(
    clientIpFromForwardedFor("198.51.100.9, 203.0.113.7", 2),
    "198.51.100.9",
  );
});

test("clientIpFromForwardedFor: el valor spoofeado a la izquierda se ignora", () => {
  const spoofed = "6.6.6.6, 198.51.100.9, 203.0.113.7";
  assert.equal(clientIpFromForwardedFor(spoofed, 1), "203.0.113.7");
  assert.equal(clientIpFromForwardedFor(spoofed, 2), "198.51.100.9");
  assert.equal(clientIpFromForwardedFor(spoofed, 3), "6.6.6.6");
});

test("clientIpFromForwardedFor: header ausente, vacío o sin hops suficientes → null", () => {
  for (const raw of [undefined, null, "", "   ", "203.0.113.7"]) {
    assert.equal(clientIpFromForwardedFor(raw, 2), null, `debe ser null: ${String(raw)}`);
  }
});

test("clientIpFromForwardedFor: IPv4, IPv6 y espacios alrededor", () => {
  assert.equal(clientIpFromForwardedFor("  203.0.113.7  ", 1), "203.0.113.7");
  assert.equal(clientIpFromForwardedFor("2001:db8::1", 1), "2001:db8::1");
  assert.equal(
    clientIpFromForwardedFor("2001:db8::1, 203.0.113.7", 2),
    "2001:db8::1",
  );
});

test("clientIpFromForwardedFor: hop elegido inválido → null (no cae a otro hop)", () => {
  assert.equal(clientIpFromForwardedFor("203.0.113.7, basura", 1), null);
  assert.equal(clientIpFromForwardedFor("basura, 203.0.113.7", 2), null);
  assert.equal(clientIpFromForwardedFor("203.0.113.7:8080", 1), null);
  assert.equal(clientIpFromForwardedFor("[2001:db8::1]", 1), null);
});

test("clientIpFromForwardedFor: hops no positivos o no enteros → null", () => {
  for (const hops of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.equal(
      clientIpFromForwardedFor("203.0.113.7", hops),
      null,
      `hops inválido: ${String(hops)}`,
    );
  }
});

test("resolveClientIp: usa el hop confiable y nunca el extremo izquierdo", () => {
  const ip = resolveClientIp(
    requestWith("6.6.6.6, 198.51.100.9, 203.0.113.7"),
    "1",
  );
  assert.equal(ip, "203.0.113.7");

  const twoProxies = resolveClientIp(
    requestWith("6.6.6.6, 198.51.100.9, 203.0.113.7"),
    "2",
  );
  assert.equal(twoProxies, "198.51.100.9");
});

test("resolveClientIp: fail-closed si TRUST_PROXY_HOPS falta o es inválida", () => {
  const request = requestWith("203.0.113.7");
  assert.equal(resolveClientIp(request, undefined), null);
  assert.equal(resolveClientIp(request, ""), null);
  assert.equal(resolveClientIp(request, "0"), null);
  assert.equal(resolveClientIp(request, "nope"), null);
});

test("resolveClientIp: header ausente o inválido → null", () => {
  assert.equal(resolveClientIp(requestWith(), "1"), null);
  assert.equal(resolveClientIp(requestWith("basura"), "1"), null);
});

test("resolveClientIp: por defecto lee TRUST_PROXY_HOPS del entorno", () => {
  const previous = process.env.TRUST_PROXY_HOPS;
  try {
    process.env.TRUST_PROXY_HOPS = "1";
    assert.equal(
      resolveClientIp(requestWith("6.6.6.6, 203.0.113.7")),
      "203.0.113.7",
    );
    delete process.env.TRUST_PROXY_HOPS;
    assert.equal(resolveClientIp(requestWith("203.0.113.7")), null);
  } finally {
    if (previous === undefined) delete process.env.TRUST_PROXY_HOPS;
    else process.env.TRUST_PROXY_HOPS = previous;
  }
});

test("resolveClientIp: varias líneas de header se combinan y el hop sigue siendo el último", () => {
  const headers = new Headers();
  headers.append("x-forwarded-for", "6.6.6.6");
  headers.append("x-forwarded-for", "203.0.113.7");
  assert.equal(resolveClientIp({ headers }, "1"), "203.0.113.7");
});
