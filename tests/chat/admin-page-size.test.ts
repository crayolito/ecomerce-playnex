import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ADMIN_CONVERSATIONS_PAGE_SIZE } from "../../src/features/chat/domain/page-size.ts";

test("bandeja admin: el tamaño de página es un entero positivo usable como LIMIT", () => {
  assert.equal(Number.isInteger(ADMIN_CONVERSATIONS_PAGE_SIZE), true);
  assert.ok(ADMIN_CONVERSATIONS_PAGE_SIZE > 0 && ADMIN_CONVERSATIONS_PAGE_SIZE <= 50);
});

test("bandeja admin: la página server importa la constante desde el módulo compartido, no desde el componente cliente", () => {
  const page = readFileSync("src/app/(admin)/admin/conversaciones/page.tsx", "utf8");
  assert.match(page, /from\s+["']@\/features\/chat\/domain\/page-size["']/);
  assert.doesNotMatch(page, /import\s*\{[^}]*ADMIN_CONVERSATIONS_PAGE_SIZE[^}]*\}\s*from\s*["']@\/features\/chat\/components\/admin-conversations-list["']/);
  const client = readFileSync(
    "src/features/chat/components/admin-conversations-list.tsx",
    "utf8",
  );
  assert.doesNotMatch(client, /const\s+ADMIN_CONVERSATIONS_PAGE_SIZE\s*=/);
  assert.match(client, /from\s+["']\.\.\/domain\/page-size["']/);
});
