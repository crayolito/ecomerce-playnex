import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { buildSessionCookieOptions } from "../../src/lib/session/cookie-options.ts";
import { evaluateSessionRow } from "../../src/lib/session/session-policy.ts";
import { ROTATION_ORDER, assertRotationOrder } from "../../src/lib/session/rotation-order.ts";
import { SESSION_COOKIE_NAME, SESSION_IDLE_TTL_MS, type Clock } from "../../src/lib/session/types.ts";

function baseRow(over: Record<string, unknown> = {}) {
  return {
    id: "11111111-1111-1111-1111-111111111111",
    expires_at: "2026-12-20T00:00:00.000Z",
    last_seen_at: "2026-12-02T10:00:00.000Z",
    revoked_at: null,
    user_id: "22222222-2222-2222-2222-222222222222",
    role: "customer", status: "active", deleted_at: null,
    reseller_authorized_by: null, reseller_authorized_at: null, ...over,
  };
}
const clockAt = (iso: string): Clock => ({ now: () => new Date(iso) });

test("AC-S4.5 shape", () => {
  const now = clockAt("2026-12-02T12:00:00.000Z");
  assert.equal(evaluateSessionRow(baseRow({ role: "customer" }), now)?.session.role, "customer");
  assert.equal(evaluateSessionRow(baseRow({ role: "admin" }), now)?.session.role, "admin");
  assert.equal(evaluateSessionRow(baseRow({
    role: "reseller",
    reseller_authorized_by: "33333333-3333-3333-3333-333333333333",
    reseller_authorized_at: "2026-01-01T00:00:00.000Z",
  }), now)?.session.role, "reseller");
  assert.equal(evaluateSessionRow(null, now), null);
});

test("AC-S4.4 fail-closed", () => {
  const now = clockAt("2026-12-02T12:00:00.000Z");
  assert.equal(evaluateSessionRow(baseRow({ revoked_at: "2026-12-01T00:00:00.000Z" }), now), null);
  assert.equal(evaluateSessionRow(baseRow({ expires_at: "2026-12-01T00:00:00.000Z" }), now), null);
  assert.equal(evaluateSessionRow(baseRow({
    last_seen_at: new Date(Date.parse("2026-12-02T12:00:00.000Z") - SESSION_IDLE_TTL_MS - 1).toISOString(),
  }), now), null);
  assert.equal(evaluateSessionRow(baseRow({ status: "suspended" }), now), null);
  assert.equal(evaluateSessionRow(baseRow({ deleted_at: "2026-12-01T00:00:00.000Z" }), now), null);
  assert.equal(evaluateSessionRow(baseRow({ role: "reseller" }), now), null);
});

test("AC-S4.14 order", () => {
  assert.equal(assertRotationOrder([...ROTATION_ORDER]), true);
  assert.equal(assertRotationOrder(["set_cookie", "begin", "commit", "revoke_existing", "insert_new"]), false);
});

test("AC-S4.6 cookie", () => {
  const opts = buildSessionCookieOptions("opaque", { secure: true });
  assert.equal(opts.name, SESSION_COOKIE_NAME);
  assert.equal(opts.httpOnly, true);
  assert.equal(opts.sameSite, "lax");
});

test("cookie de sesión: Secure solo en producción, sin Domain, y el borrado usa los mismos atributos", () => {
  const prod = buildSessionCookieOptions("opaque", { env: { NODE_ENV: "production" } });
  assert.equal(prod.name, "playnex_session");
  assert.equal(prod.httpOnly, true);
  assert.equal(prod.secure, true);
  assert.equal(prod.sameSite, "lax");
  assert.equal(prod.path, "/");
  assert.equal(prod.maxAge, 30 * 24 * 60 * 60);
  assert.equal(Object.hasOwn(prod, "domain"), false);

  const dev = buildSessionCookieOptions("opaque", { env: { NODE_ENV: "development" } });
  assert.equal(dev.secure, false);
  const forced = buildSessionCookieOptions("opaque", {
    env: { NODE_ENV: "development", PLAYNEX_COOKIE_SECURE: "1" },
  });
  assert.equal(forced.secure, true);

  const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
  const source = readFileSync(join(root, "src/lib/session/cookie.ts"), "utf8");
  const clear = source.slice(source.indexOf("export async function clearSessionCookie"));
  assert.match(clear, /httpOnly: true/);
  assert.match(clear, /sameSite: "lax"/);
  assert.match(clear, /path: "\/"/);
  assert.match(clear, /maxAge: 0/);
  assert.match(clear, /NODE_ENV === "production"/);
  assert.equal(clear.includes("domain"), false);
});

test("no role cache", () => {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
  const src = readFileSync(join(root, "src/lib/session/get-session.ts"), "utf8");
  assert.doesNotMatch(src, /roleCache|cachedRole/i);
  assert.match(src, /JOIN users/i);
});
