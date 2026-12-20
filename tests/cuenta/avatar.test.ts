/**
 * S15 — avatares Michi persistidos en `users.avatar`:
 * allowlist de presets, default estable cuando es NULL, lectura/escritura real
 * en PG, picker en Ajustes y avatar visible en shell/header con sesión.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import { resolve } from "node:path";
import type { Pool } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";
import {
  MICHI_AVATAR_SRCS,
  pickMichiAvatar,
} from "../../src/features/account/lib/michi-avatars.ts";
import {
  isMichiAvatarPreset,
  resolveUserAvatar,
} from "../../src/features/account/lib/user-avatar.ts";
import {
  loadUserAvatar,
  updateUserAvatar,
} from "../../src/features/account/server/user-avatar.ts";
import { loadComponent, renderToHtml, React } from "../home-editable/render-helper.mjs";

const root = resolve(process.cwd());
const read = (...parts: string[]): string => readFileSync(resolve(root, ...parts), "utf8");

let sharedPool: Pool | null = null;

async function testPool(): Promise<Pool> {
  if (!sharedPool) {
    const url = resolveTestDatabaseUrl();
    assert.ok(url);
    ensureSchemaOnce(url);
    sharedPool = await openHarnessPool(url);
  }
  return sharedPool;
}

after(async () => {
  if (sharedPool) await sharedPool.end();
});

test("S15: allowlist de presets y default Michi estable", () => {
  assert.equal(MICHI_AVATAR_SRCS.length, 10);
  for (const src of MICHI_AVATAR_SRCS) {
    assert.equal(isMichiAvatarPreset(src), true, src);
    assert.equal(resolveUserAvatar(src, "user-123"), src);
  }
  for (const invalid of [
    "/michis/michi11.jpg",
    "/michis/michi0.jpg",
    "/michis/../michi1.jpg",
    "https://example.com/michi1.jpg",
    "",
    null,
    undefined,
  ]) {
    assert.equal(isMichiAvatarPreset(invalid), false, String(invalid));
  }
  const fallback = pickMichiAvatar("user-123");
  assert.equal(resolveUserAvatar(null, "user-123"), fallback);
  assert.equal(resolveUserAvatar(undefined, "user-123"), fallback);
  assert.equal(resolveUserAvatar("/michis/michi11.jpg", "user-123"), fallback);
  assert.equal(resolveUserAvatar(null, "user-123"), resolveUserAvatar(null, "user-123"));
  assert.ok(MICHI_AVATAR_SRCS.includes(resolveUserAvatar(null, "user-123")));
});

test("S15 integración: persiste, lee y quita el avatar de la propia cuenta", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const inserted = await c.query<{ id: string }>(
      `INSERT INTO users (email, password_hash, role)
       VALUES ($1, 'fixture-hash', 'customer')
       RETURNING id`,
      [`avatar-${randomUUID()}@test.local`],
    );
    const userId = inserted.rows[0].id;

    assert.equal(await loadUserAvatar(c, userId), null, "default: NULL en DB");

    const saved = await updateUserAvatar(c, userId, "/michis/michi4.jpg");
    assert.deepEqual(saved, { avatar: "/michis/michi4.jpg" });
    assert.equal(await loadUserAvatar(c, userId), "/michis/michi4.jpg");

    await updateUserAvatar(c, userId, "/michis/michi10.jpg");
    assert.equal(await loadUserAvatar(c, userId), "/michis/michi10.jpg");

    const cleared = await updateUserAvatar(c, userId, null);
    assert.deepEqual(cleared, { avatar: null });
    assert.equal(await loadUserAvatar(c, userId), null, "quitar vuelve al default");

    await assert.rejects(
      () => updateUserAvatar(c, userId, "/michis/michi99.jpg"),
      /allowlist/,
    );
    assert.equal(await updateUserAvatar(c, randomUUID(), "/michis/michi1.jpg"), null);
    assert.equal(await loadUserAvatar(c, randomUUID()), null);
  });
});

test("S15 UI: AvatarForm muestra los 10 michis, guardar y quitar", () => {
  const { AvatarForm } = loadComponent(
    "src/features/cuenta/components/avatar-form.tsx",
  );
  const withPreset = renderToHtml(
    React.createElement(AvatarForm, {
      initialAvatar: "/michis/michi3.jpg",
      defaultAvatar: pickMichiAvatar("seed"),
    }),
  );
  for (let i = 1; i <= 10; i += 1) {
    assert.match(withPreset, new RegExp(`data-testid="avatar-preset-${i}"`));
  }
  assert.match(withPreset, /aria-label="Michi 1"/);
  assert.match(withPreset, /aria-label="Michi 10"/);
  assert.match(withPreset, /<button[^>]*aria-pressed="true"[^>]*data-testid="avatar-preset-3"/);
  assert.match(withPreset, /<button[^>]*aria-pressed="false"[^>]*data-testid="avatar-preset-1"/);
  assert.match(withPreset, /Guardar avatar/);
  assert.match(withPreset, /Quitar avatar/);
  assert.match(withPreset, /src="\/michis\/michi3.jpg"/);

  const withoutPreset = renderToHtml(
    React.createElement(AvatarForm, {
      initialAvatar: null,
      defaultAvatar: "/michis/michi7.jpg",
    }),
  );
  assert.match(withoutPreset, /src="\/michis\/michi7.jpg"/);
  assert.match(withoutPreset, /<button[^>]*disabled=""[^>]*data-testid="avatar-clear"/);
});

test("S15: API/route valida allowlist y exige sesión de la propia cuenta", () => {
  const route = read("src/app/api/account/profile/route.ts");
  assert.match(route, /z\.enum\(MICHI_AVATAR_SRCS\)\.nullable\(\)\.optional\(\)/);
  assert.match(route, /getSession\(\{ pool \}\)/);
  assert.match(route, /updateUserAvatar\(/);
  assert.match(route, /session\.userId/);
  assert.doesNotMatch(route, /parsed\.data\.userId|body\.userId/);
});

test("S15: shell, header y ajustes muestran/cablean el avatar real", () => {
  const layout = read("src/app/(cuenta)/cuenta/layout.tsx");
  assert.match(layout, /loadUserAvatar/);
  assert.match(layout, /resolveUserAvatar\(avatar, session\.userId\)/);
  assert.match(layout, /avatarSrc=/);

  const shell = read("src/features/cuenta/components/cuenta-shell.tsx");
  assert.match(shell, /AccountRoundAvatar/);
  assert.match(shell, /avatarSrc/);

  const shopLayout = read("src/app/(shop)/layout.tsx");
  assert.match(shopLayout, /loadHeaderAvatarSrc/);
  assert.match(shopLayout, /loadUserAvatar/);
  assert.match(shopLayout, /avatarSrc=\{avatarSrc\}/);

  const header = read("src/features/shop-home/components/store-header.tsx");
  assert.match(header, /avatarSrc\?: string \| null/);
  assert.match(header, /AccountRoundAvatar/);

  const ajustes = read("src/app/(cuenta)/cuenta/ajustes/page.tsx");
  assert.match(ajustes, /<AvatarForm[\s\S]*initialAvatar=\{persistedAvatar\}/);
  assert.match(ajustes, /resolveUserAvatar\(null, session\.userId\)/);
});
