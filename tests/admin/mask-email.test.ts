import assert from "node:assert/strict";
import { test } from "node:test";
import { maskEmail } from "../../src/lib/pii/mask-email.ts";

test("maskEmail: email normal conserva dominio y primera letra", () => {
  assert.equal(maskEmail("juan@test.com"), "j•••@test.com");
  assert.equal(
    maskEmail("revendedor.largo@playnexstore.com"),
    `r${"•".repeat("revendedor.largo".length - 1)}@playnexstore.com`,
  );
});

test("maskEmail: local de un carácter y sin @", () => {
  assert.equal(maskEmail("a@x.com"), "a•••@x.com");
  assert.equal(maskEmail("sin-arroba"), "•••");
  assert.equal(maskEmail(""), "•••");
  assert.equal(maskEmail("@dominio.com"), "•••");
});

test("maskEmail: no muta el dominio ni el largo mínimo de 3 puntos", () => {
  assert.equal(maskEmail("ab@test.local"), "a•••@test.local");
});
