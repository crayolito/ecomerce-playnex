/**
 * AC-R1-3 — useOrderStatus reutiliza el poller extendido sin duplicar lógica
 * ni agregar intervalos extra.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (relativePath: string) => readFileSync(join(root, relativePath), "utf8");

test("useOrderStatus reutiliza poller con eventos de visibilidad", () => {
  const hook = read("src/features/checkout/lib/use-order-status.ts");
  assert.match(hook, /startOrderStatusPoll/);
  assert.equal(hook.includes("setInterval"), false);
  assert.equal(hook.includes("addEventListener"), false);
  assert.match(hook, /clearPendingOrderIfToken/);
});
