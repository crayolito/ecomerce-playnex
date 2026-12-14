import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import pg from "pg";
import { DEFAULT_HOME_CONTENT } from "../../data/home-editable";
import type { HomeContent } from "../../data/home-editable.types";
import { seedHomeEditable } from "../../scripts/seed-home-editable.mts";
import { respondHomePreview } from "../../src/features/admin/data/home-preview-route";
import { saveHomeDraft } from "../../src/features/admin/data/home";
import { loadHomePreview } from "../../src/features/shop-home/data/home-preview";
import type { AdminDeps } from "../../src/features/admin/data/admin-mutation";
import type { SecurityEvent } from "../../src/lib/log/security-event";
import type { SessionDTO } from "../../src/lib/session/types";

test("T-22 route handler preview: 401/403/404 exactos, headers no-store/noindex y rewrite", async () => {
  const events: SecurityEvent[] = [];
  const sink = (event: SecurityEvent) => events.push(event);
  const request = (url: string) => new Request(url);
  const base = "https://playnexstore.com/admin/home/preview";

  const unauth = await respondHomePreview(request(base), {
    getSession: async () => null,
    securitySink: sink,
  });
  assert.equal(unauth.status, 401);
  assert.equal(unauth.headers.get("cache-control"), "no-store");
  assert.equal(unauth.headers.get("x-robots-tag"), "noindex, nofollow");
  assert.equal(unauth.headers.get("referrer-policy"), "no-referrer");
  assert.equal(events[0]?.event, "authn_missing");

  for (const role of ["customer", "reseller"] as const) {
    const denied = await respondHomePreview(request(`${base}?version=2`), {
      getSession: async () => ({ userId: randomUUID(), role }),
      securitySink: sink,
    });
    assert.equal(denied.status, 403);
    assert.equal(denied.headers.get("cache-control"), "no-store");
  }
  assert.equal(events.filter((e) => e.event === "authz_denied").length, 2);

  const admin = { userId: randomUUID(), role: "admin" as const };
  for (const bad of ["0", "-1", "abc", "1.5", "99999999"]) {
    const res = await respondHomePreview(request(`${base}?version=${bad}`), {
      getSession: async () => admin,
      securitySink: sink,
    });
    assert.equal(res.status, 404, `version=${bad}`);
    assert.equal(res.headers.get("cache-control"), "no-store");
  }

  const ok = await respondHomePreview(request(`${base}?version=3`), {
    getSession: async () => admin,
    securitySink: sink,
  });
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get("x-middleware-rewrite") ?? "", /\/admin-preview\/home\?version=3$/);
  assert.equal(ok.headers.get("cache-control"), "no-store");
  assert.equal(ok.headers.get("x-robots-tag"), "noindex, nofollow");
  assert.equal(ok.headers.get("referrer-policy"), "no-referrer");

  const noVersion = await respondHomePreview(request(base), {
    getSession: async () => admin,
    securitySink: sink,
  });
  assert.match(noVersion.headers.get("x-middleware-rewrite") ?? "", /\/admin-preview\/home$/);
});

test("T-22 carga preview: draft vigente vs ?version, sin caché, versión inexistente", async () => {
  if (!process.env.DATABASE_URL_TEST) return;
  const harness = await import("../../scripts/pg-test-harness.mjs");
  if (!harness.isHappyPathAvailable()) return;
  const { url } = await harness.createEphemeralTestDatabase("previewhome");
  const pool = new pg.Pool({ connectionString: url, max: 2 });
  try {
    await seedHomeEditable(pool);
    const adminId = randomUUID();
    await pool.query(
      `INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', 'admin')`,
      [adminId, `preview-${adminId}@test.local`],
    );
    const session: SessionDTO = { userId: adminId, role: "admin" };
    const deps: AdminDeps = {
      getSession: async () => session,
      getIp: async () => "203.0.113.40",
      pool,
      invalidate: () => {},
      securitySink: () => {},
    };
    const content = structuredClone(DEFAULT_HOME_CONTENT) as HomeContent;
    content.chrome.header.promo = {
      message: "CENTINELA-DRAFT",
      ctaLabel: "Ver",
      destination: { type: "none" },
      icon: "gift",
      active: true,
    };
    const saved = await saveHomeDraft(deps, { content, revision: 1 });
    assert.equal(saved.ok, true, JSON.stringify(saved));

    const draft = await loadHomePreview({ version: null, session, db: pool, currency: "BOB", currentYear: 2026 });
    assert.equal(draft.kind, "ok");
    if (draft.kind === "ok") {
      assert.equal(draft.source.status, "draft");
      assert.equal(draft.view.chrome.header.promo?.message, "CENTINELA-DRAFT");
      assert.equal(draft.view.sourceVersion, draft.source.version);
    }

    const v1 = await loadHomePreview({ version: 1, session, db: pool, currency: "BOB", currentYear: 2026 });
    assert.equal(v1.kind, "ok");
    if (v1.kind === "ok") {
      assert.equal(v1.source.version, 1);
      assert.equal(v1.source.status, "published");
      assert.notEqual(v1.view.chrome.header.promo?.message, "CENTINELA-DRAFT");
    }

    const missing = await loadHomePreview({ version: 999, session, db: pool, currency: "BOB" });
    assert.equal(missing.kind, "not_found");
  } finally {
    await pool.end();
  }
});
