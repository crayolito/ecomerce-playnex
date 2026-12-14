import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  HOME_IMAGE_FORMATS,
  HOME_IMAGE_MAX_BYTES,
  signHomeImageUpload,
} from "../../src/features/admin/data/home-image";
import type { AdminDeps } from "../../src/features/admin/data/admin-mutation";
import {
  FORBIDDEN,
  HOME_UPLOAD_UNAVAILABLE,
  RATE_LIMITED,
  UNAUTHENTICATED,
} from "../../src/lib/errors/codes";
import type { SessionDTO } from "../../src/lib/session/types";

function depsFor(session: SessionDTO | null, audit: unknown[][] = []): AdminDeps {
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      if (/INSERT INTO audit_log/.test(sql)) audit.push(params ?? []);
      return { rows: [], rowCount: 0 };
    },
    release: () => {},
  };
  return {
    getSession: async () => session,
    getIp: async () => "203.0.113.20",
    pool: {
      connect: async () => client as never,
      query: async () => ({ rows: [], rowCount: 0 }) as never,
    },
    invalidate: () => {},
    securitySink: () => {},
  };
}

test("T-20 firma de imagen: admin OK sin secreto, faltante 503, authz 401/403, rate limit", async () => {
  const keys = ["CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET", "CLOUDINARY_UPLOAD_FOLDER"] as const;
  const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  const restore = () => {
    for (const k of keys) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  };
  try {
    process.env.CLOUDINARY_CLOUD_NAME = "test-cloud";
    process.env.CLOUDINARY_API_KEY = "test-key";
    process.env.CLOUDINARY_API_SECRET = "super-secret-value";
    const audit: unknown[][] = [];
    const admin = depsFor({ userId: randomUUID(), role: "admin" }, audit);
    const ok = await signHomeImageUpload(admin);
    assert.equal(ok.ok, true, JSON.stringify(ok));
    if (ok.ok) {
      assert.equal(ok.data.cloudName, "test-cloud");
      assert.equal(ok.data.apiKey, "test-key");
      assert.equal(ok.data.folder, "playnexstore/home");
      assert.equal(ok.data.allowedFormats, HOME_IMAGE_FORMATS);
      assert.equal(ok.data.maxBytes, HOME_IMAGE_MAX_BYTES);
      assert.equal(ok.data.transformation, "c_limit,w_2400,h_2400,q_auto:good,f_auto");
      assert.match(ok.data.signature, /^[0-9a-f]{40}$/);
      assert.equal(JSON.stringify(ok.data).includes("super-secret-value"), false);
      assert.equal("apiSecret" in ok.data, false);
      assert.equal("api_secret" in ok.data, false);
      assert.equal(ok.data.signature.length, 40);
    }
    assert.equal(audit.length, 1);
    assert.equal(audit[0][1], "home.image_sign");
    const afterJson = JSON.stringify(audit[0]);
    assert.equal(afterJson.includes("super-secret-value"), false);
    assert.equal(afterJson.includes("signature"), false);

    const noSession = await signHomeImageUpload(depsFor(null));
    assert.equal(noSession.ok, false);
    if (!noSession.ok) assert.equal(noSession.error.code, UNAUTHENTICATED);
    const customer = await signHomeImageUpload(depsFor({ userId: randomUUID(), role: "customer" }));
    assert.equal(customer.ok, false);
    if (!customer.ok) assert.equal(customer.error.code, FORBIDDEN);
    const reseller = await signHomeImageUpload(depsFor({ userId: randomUUID(), role: "reseller" }));
    assert.equal(reseller.ok, false);
    if (!reseller.ok) assert.equal(reseller.error.code, FORBIDDEN);

    delete process.env.CLOUDINARY_API_SECRET;
    const unavailable = await signHomeImageUpload(depsFor({ userId: randomUUID(), role: "admin" }));
    assert.equal(unavailable.ok, false);
    if (!unavailable.ok) assert.equal(unavailable.error.code, HOME_UPLOAD_UNAVAILABLE);

    process.env.CLOUDINARY_API_SECRET = "super-secret-value";
    const rlUser = randomUUID();
    const rlDeps = depsFor({ userId: rlUser, role: "admin" });
    for (let i = 0; i < 10; i += 1) {
      const r = await signHomeImageUpload(rlDeps);
      assert.equal(r.ok, true, `attempt ${i}`);
    }
    const limited = await signHomeImageUpload(rlDeps);
    assert.equal(limited.ok, false);
    if (!limited.ok) {
      assert.equal(limited.error.code, RATE_LIMITED);
      assert.ok((limited.error.retryAfterSec ?? 0) > 0);
    }
    const otherUser = await signHomeImageUpload(depsFor({ userId: randomUUID(), role: "admin" }));
    assert.equal(otherUser.ok, true, "bucket por userId");
  } finally {
    restore();
  }
});

test("T-20 assert estático: delegación sin HMAC ni secreto duplicado", () => {
  const data = readFileSync("src/features/admin/data/home-image.ts", "utf8");
  assert.match(data, /signCloudinaryUpload/);
  assert.equal(/createHmac|CLOUDINARY_API_SECRET|api_secret/.test(data), false);
  const shopHome = [
    "src/features/shop-home/content/canonical.ts",
    "src/features/shop-home/content/schema.ts",
    "src/features/shop-home/data/legal.ts",
  ].map((f) => readFileSync(f, "utf8")).join("\n");
  assert.equal(/createHmac|CLOUDINARY_API_SECRET/.test(shopHome), false);
});
