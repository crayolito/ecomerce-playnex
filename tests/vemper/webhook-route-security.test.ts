/**
 * Unidad 7 de `secretos-en-reposo` — AC-SEC-1: el webhook de Vemper audita sus
 * rechazos (firma inválida y rate limit) por el sink de seguridad, sin body ni
 * datos del payload, y no toca la BD en esos caminos.
 *
 * Caracterización previa: con el código anterior ambos rechazos devolvían
 * 401/429 y `console.warn` NO recibía ningún `{type:"security"}` (este test
 * quedaba rojo). El contrato cambió por spec (`spec.md`: AC-SEC-1), no por
 * conveniencia; el assert de abajo es el contrato nuevo.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { VEMPER_SIGNATURE_HEADER } from "../../src/features/vemper/domain/webhook-signature.ts";

const { POST } = await import("../../src/app/api/webhooks/vemper/route.ts");

/** Secreto de prueba del proceso; nunca se lee `.env` (regla dura). */
const TEST_SECRET = `test-${randomUUID()}`;

const originalSecret = process.env.VEMPER_WEBHOOK_SECRET;
const originalHops = process.env.TRUST_PROXY_HOPS;

before(() => {
  process.env.VEMPER_WEBHOOK_SECRET = TEST_SECRET;
  // Un hop confiable: el extremo derecho del X-Forwarded-For es la IP del test.
  process.env.TRUST_PROXY_HOPS = "1";
});

after(() => {
  if (originalSecret === undefined) delete process.env.VEMPER_WEBHOOK_SECRET;
  else process.env.VEMPER_WEBHOOK_SECRET = originalSecret;
  if (originalHops === undefined) delete process.env.TRUST_PROXY_HOPS;
  else process.env.TRUST_PROXY_HOPS = originalHops;
});

function request(input: { body: string; ip: string; header?: string }): Request {
  const headers: Record<string, string> = { "x-forwarded-for": input.ip };
  if (input.header) headers[VEMPER_SIGNATURE_HEADER] = input.header;
  return new Request("http://localhost/api/webhooks/vemper", {
    method: "POST",
    body: input.body,
    headers,
  });
}

/** Captura solo las líneas `{type:"security"}` escritas por el sink. */
async function withSecuritySpy<T>(fn: () => Promise<T>): Promise<{ out: T; events: Record<string, unknown>[] }> {
  const events: Record<string, unknown>[] = [];
  const original = console.warn;
  console.warn = (...args: unknown[]) => {
    for (const arg of args) {
      if (typeof arg !== "string") continue;
      try {
        const parsed: unknown = JSON.parse(arg);
        if (
          typeof parsed === "object" &&
          parsed !== null &&
          "type" in parsed &&
          parsed.type === "security"
        ) {
          events.push(parsed as Record<string, unknown>);
        }
      } catch {
        // Línea no JSON: no es un evento de seguridad.
      }
    }
  };
  try {
    return { out: await fn(), events };
  } finally {
    console.warn = original;
  }
}

test("AC-SEC-1: firma ausente/inválida ⇒ 401 y un evento de seguridad sin body", async () => {
  const sentinel = `SENTINEL-${randomUUID()}`;
  const body = `{"order_id":"${sentinel}","status":"completed"}`;
  const ip = "198.51.100.10";

  for (const header of [undefined, "sha256=deadbeef", "sin-prefijo"]) {
    const { out: response, events } = await withSecuritySpy(() =>
      POST(request({ body, ip, header })),
    );
    assert.equal(response.status, 401);
    assert.equal(events.length, 1, `un rechazo = un evento (header=${header ?? "ausente"})`);

    const event = events[0];
    assert.equal(event.event, "webhook_signature_invalid");
    assert.equal(event.action, "webhook.vemper");
    assert.equal(event.userId, null);
    assert.equal(event.ip, ip);
    assert.equal(typeof event.at, "string");
    assert.equal(Number.isNaN(Date.parse(String(event.at))), false);

    // Nada del body ni del payload en la línea de seguridad.
    const line = JSON.stringify(event);
    assert.equal(line.includes(sentinel), false);
    assert.equal(line.includes("order_id"), false);
  }
});

test("AC-SEC-1: rate limit ⇒ 429 y un evento rate_limited (no ejecuta el caso de uso)", async () => {
  const ip = "198.51.100.11";
  const body = '{"status":"completed"}';

  // 120 requests son la ventana completa; el 121 es el rechazo.
  for (let i = 0; i < 120; i += 1) {
    const response = await POST(request({ body, ip }));
    assert.equal(response.status, 401);
  }

  const { out: response, events } = await withSecuritySpy(() =>
    POST(request({ body, ip })),
  );
  assert.equal(response.status, 429);
  assert.equal(events.length, 1);
  assert.equal(events[0].event, "rate_limited");
  assert.equal(events[0].action, "webhook.vemper");
  assert.equal(events[0].userId, null);
  assert.equal(events[0].ip, ip);
});
