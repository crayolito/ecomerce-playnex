import assert from "node:assert/strict";
import { test } from "node:test";
import { toActionError } from "../../src/lib/errors/action-error.ts";
import { FORBIDDEN, INVALID_CREDENTIALS, RATE_LIMITED, UNAUTHENTICATED, ERROR_HTTP_STATUS } from "../../src/lib/errors/codes.ts";
import { newCorrelationId } from "../../src/lib/errors/correlation.ts";
import { toProblemDetails, toProblemResponse } from "../../src/lib/errors/problem.ts";
import { ActionErrorSchema, ProblemDetailsSchema } from "../../src/lib/errors/shapes.ts";

test("AC-S2.3 codes", () => {
  assert.equal(ERROR_HTTP_STATUS[UNAUTHENTICATED], 401);
  assert.equal(ERROR_HTTP_STATUS[FORBIDDEN], 403);
  assert.equal(ERROR_HTTP_STATUS[RATE_LIMITED], 429);
  assert.equal(ERROR_HTTP_STATUS[INVALID_CREDENTIALS], 401);
});
test("AC-S2.3 correlation", () => {
  assert.notEqual(newCorrelationId(), newCorrelationId());
});
test("AC-S2.1/S2.5 problem", () => {
  const corr = newCorrelationId();
  ProblemDetailsSchema.parse(toProblemDetails({ code: UNAUTHENTICATED, correlationId: corr, detail: "Sesión requerida" }));
  const leaked = toProblemDetails({ code: FORBIDDEN, correlationId: corr, detail: "relation sessions does not exist in pg_catalog" });
  assert.doesNotMatch(leaked.detail, /pg_|sessions|stack/i);
});
test("AC-S2.1 Retry-After", async () => {
  const res = toProblemResponse({ code: RATE_LIMITED, correlationId: newCorrelationId(), retryAfterSec: 42 });
  assert.equal(res.status, 429);
  assert.equal(res.headers.get("Retry-After"), "42");
});
test("AC-S2.2/S2.4 action", () => {
  ActionErrorSchema.parse(toActionError({ code: INVALID_CREDENTIALS, correlationId: newCorrelationId() }));
});
