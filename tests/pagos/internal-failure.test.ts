/**
 * C-02/C-04: una falla inesperada de una ruta interna responde 500 opaco con
 * una línea JSON de log (correlationId + error) y sin filtrar credenciales.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { internalFailure } from "../../src/lib/errors/internal-failure.ts";

async function capture(run: () => Promise<Response> | Response): Promise<{ res: Response; lines: string[] }> {
  const lines: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => lines.push(args.map(String).join(" "));
  try {
    const res = await run();
    return { res, lines };
  } finally {
    console.error = original;
  }
}

test("internalFailure: 500 INTERNAL_ERROR, problem+json y correlationId en el cuerpo", async () => {
  const { res } = await capture(() =>
    internalFailure("/api/internal/jobs/email-tick", "internal_tick_failed", new Error("boom")),
  );
  assert.equal(res.status, 500);
  assert.match(res.headers.get("content-type") ?? "", /application\/problem\+json/);
  const body = await res.json();
  assert.equal(body.code, "INTERNAL_ERROR");
  assert.equal(body.instance, "/api/internal/jobs/email-tick");
  assert.match(body.correlationId, /\S/);
  // El mensaje real nunca viaja al cliente.
  assert.equal(JSON.stringify(body).includes("boom"), false);
});

test("internalFailure: loguea UNA línea JSON con correlationId que coincide con el cuerpo", async () => {
  const { res, lines } = await capture(() =>
    internalFailure("/api/cron/pagos-tick", "internal_tick_failed", new Error("db down")),
  );
  const body = await res.json();
  assert.equal(lines.length, 1);
  const line = JSON.parse(lines[0]);
  assert.equal(line.level, "error");
  assert.equal(line.event, "internal_tick_failed");
  assert.equal(line.route, "/api/cron/pagos-tick");
  assert.equal(line.correlationId, body.correlationId);
  assert.match(line.error, /db down/);
});

test("internalFailure: redacta credenciales embebidas en un DSN", async () => {
  const { lines } = await capture(() =>
    internalFailure(
      "/api/cron/pagos-tick",
      "internal_tick_failed",
      new Error("connect failed: postgres://playnex:s3cr3t@db:5432/playnex"),
    ),
  );
  const line = JSON.parse(lines[0]);
  assert.equal(line.error.includes("s3cr3t"), false);
  assert.match(line.error, /postgres:\/\/\*\*\*@db:5432/);
});

test("internalFailure: un error que no es Error no rompe ni filtra", async () => {
  const { res, lines } = await capture(() =>
    internalFailure("/x", "internal_tick_failed", { weird: true }),
  );
  assert.equal(res.status, 500);
  assert.equal(JSON.parse(lines[0]).error, "unknown error");
});
