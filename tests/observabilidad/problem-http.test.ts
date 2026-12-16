/**
 * AC-OBS-03 — coherencia de correlación entre cabecera y cuerpo `problem+json`
 * y contrato RFC 9457 vigente (429 conserva Retry-After).
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { INTERNAL_ERROR, RATE_LIMITED } from "../../src/lib/errors/codes.ts";
import {
  CORRELATION_HEADER,
  REQUEST_ID_HEADER,
  newCorrelationId,
  requestIdsFromRequest,
} from "../../src/lib/errors/correlation.ts";
import { BusinessError, toProblemResponse } from "../../src/lib/errors/problem.ts";
import { ProblemDetailsSchema } from "../../src/lib/errors/shapes.ts";

const UUID_V4_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

test("AC-OBS-03: toProblemResponse setea x-correlation-id igual al body y conserva 429/Retry-After", async () => {
  const correlationId = newCorrelationId();
  const response = toProblemResponse({
    code: RATE_LIMITED,
    correlationId,
    retryAfterSec: 42,
  });
  assert.equal(response.status, 429);
  assert.equal(response.headers.get("Retry-After"), "42");
  assert.equal(response.headers.get("Content-Type"), "application/problem+json");
  assert.equal(response.headers.get(CORRELATION_HEADER), correlationId);
  assert.equal(response.headers.get(REQUEST_ID_HEADER), null);

  const body = ProblemDetailsSchema.parse(await response.json());
  assert.equal(body.correlationId, correlationId);
  assert.equal(body.code, RATE_LIMITED);
});

test("AC-OBS-03: opts.instance y opts.requestId se reflejan en body/header", async () => {
  const correlationId = newCorrelationId();
  const requestId = "0f8fad5b-d9cb-469f-a165-70867728950e";
  const response = toProblemResponse(
    { code: RATE_LIMITED, correlationId },
    { instance: "/api/example", requestId },
  );
  assert.equal(response.headers.get(REQUEST_ID_HEADER), requestId);
  assert.equal(response.headers.get(CORRELATION_HEADER), correlationId);
  const body = ProblemDetailsSchema.parse(await response.json());
  assert.equal(body.instance, "/api/example");
  assert.equal(body.correlationId, correlationId);
});

test("AC-OBS-03: handler directo sin proxy: header y body coinciden con la request", async () => {
  async function handler(request: Request): Promise<Response> {
    const ids = requestIdsFromRequest(request);
    try {
      throw new Error("relation orders does not exist in pg_catalog");
    } catch {
      return toProblemResponse(
        new BusinessError(INTERNAL_ERROR, undefined, ids.correlationId),
        { instance: "/api/example", requestId: ids.requestId },
      );
    }
  }

  const correlationId = newCorrelationId();
  const response = await handler(
    new Request("http://localhost/api/example", {
      headers: { [CORRELATION_HEADER]: correlationId },
    }),
  );
  assert.equal(response.status, 500);
  assert.equal(response.headers.get("Content-Type"), "application/problem+json");
  const body = ProblemDetailsSchema.parse(await response.json());
  assert.equal(body.code, INTERNAL_ERROR);
  assert.equal(body.correlationId, correlationId);
  assert.equal(response.headers.get(CORRELATION_HEADER), correlationId);
  assert.ok(response.headers.get(REQUEST_ID_HEADER));
  assert.doesNotMatch(body.detail, /orders|pg_catalog|relation/i);

  const anonymous = await handler(new Request("http://localhost/api/example"));
  const anonymousBody = ProblemDetailsSchema.parse(await anonymous.json());
  assert.match(anonymousBody.correlationId, UUID_V4_RE);
  assert.equal(anonymous.headers.get(CORRELATION_HEADER), anonymousBody.correlationId);
});
