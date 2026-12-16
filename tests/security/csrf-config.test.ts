import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("Server Actions no agregan allowedOrigins ni comodines", () => {
  const source = readFileSync("next.config.ts", "utf8");
  assert.equal(source.includes("allowedOrigins"), false);
  assert.equal(source.includes("serverActions"), false);
});
