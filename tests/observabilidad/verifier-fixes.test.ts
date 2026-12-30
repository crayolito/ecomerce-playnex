/**
 * Regresiones de la corrección posterior a la verificación independiente:
 * `internalFailure` con request debe conservar los IDs de la request y emitir
 * una línea de log con requestId/method/status (AC-OBS-03/07/12).
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { internalFailure } from "../../src/lib/errors/internal-failure.ts";
import { CORRELATION_HEADER, REQUEST_ID_HEADER } from "../../src/lib/errors/correlation.ts";
import { ProblemDetailsSchema } from "../../src/lib/errors/shapes.ts";

async function capture(run: () => Response | Promise<Response>): Promise<{ res: Response; lines: string[] }> {
  const lines: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => lines.push(args.map(String).join(" "));
  try {
    return { res: await run(), lines };
  } finally {
    console.error = original;
  }
}

test("internalFailure(request): conserva x-correlation-id y x-request-id en body/header y log", async () => {
  const correlationId = "corr-verifier-fix-01";
  const requestId = "req-verifier-fix-01";
  const request = new Request("https://example.test/api/webhooks/centralone?token=secreto", {
    method: "POST",
    headers: {
      [CORRELATION_HEADER]: correlationId,
      [REQUEST_ID_HEADER]: requestId,
    },
  });

  const { res, lines } = await capture(() =>
    internalFailure(
      "/api/webhooks/centralone",
      "webhook_centralone_failed",
      new Error("fallo interno postgres://user:sentinel@db.internal:5432/playnex"),
      request,
    ),
  );

  assert.equal(res.status, 500);
  assert.equal(res.headers.get("content-type"), "application/problem+json");
  assert.equal(res.headers.get(CORRELATION_HEADER), correlationId);
  assert.equal(res.headers.get(REQUEST_ID_HEADER), requestId);
  const body = ProblemDetailsSchema.parse(await res.json());
  assert.equal(body.code, "INTERNAL_ERROR");
  assert.equal(body.correlationId, correlationId);

  assert.equal(lines.length, 1);
  const line = JSON.parse(lines[0]!) as Record<string, unknown>;
  assert.equal(line.level, "error");
  assert.equal(line.event, "webhook_centralone_failed");
  assert.equal(line.correlationId, correlationId);
  assert.equal(line.requestId, requestId);
  assert.equal(line.route, "/api/webhooks/centralone");
  assert.equal(line.method, "POST");
  assert.equal(line.status, 500);
  assert.equal(String(line.error).includes("sentinel"), false);
  assert.equal(JSON.stringify(line).includes("secreto"), false);
});
