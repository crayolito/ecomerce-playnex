/**
 * H2 — buildTypegenEnv: fallback solo cuando la URL pública falta o está vacía.
 * node --test scripts/typecheck.test.mjs
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildTypegenEnv,
  DEFAULT_TYPEGEN_APP_URL,
} from "./typecheck.mjs";

test("env vacío → agrega fallback", () => {
  const env = {};
  const out = buildTypegenEnv(env);
  assert.equal(out.NEXT_PUBLIC_APP_URL, DEFAULT_TYPEGEN_APP_URL);
  assert.deepEqual(env, {}, "no debe mutar el objeto original");
});

test("sin clave → agrega fallback", () => {
  const env = { NODE_ENV: "production" };
  const out = buildTypegenEnv(env);
  assert.equal(out.NEXT_PUBLIC_APP_URL, DEFAULT_TYPEGEN_APP_URL);
  assert.equal(out.NODE_ENV, "production");
  assert.equal("NEXT_PUBLIC_APP_URL" in env, false);
});

test("clave vacía o solo espacios → agrega fallback", () => {
  for (const value of ["", "   ", "\t\n"]) {
    const out = buildTypegenEnv({ NEXT_PUBLIC_APP_URL: value });
    assert.equal(out.NEXT_PUBLIC_APP_URL, DEFAULT_TYPEGEN_APP_URL);
  }
});

test("valor válido → se pasa tal cual sin mutar", () => {
  const env = { NEXT_PUBLIC_APP_URL: "https://shop.example.com" };
  const out = buildTypegenEnv(env);
  assert.equal(out.NEXT_PUBLIC_APP_URL, "https://shop.example.com");
  assert.notEqual(out, env);
  env.NEXT_PUBLIC_APP_URL = "https://mutated.example.com";
  assert.equal(out.NEXT_PUBLIC_APP_URL, "https://shop.example.com");
});

test("valor inválido/loopback definido → no se reemplaza", () => {
  for (const value of ["http://localhost:3000", "no-es-url", "ftp://example.com"]) {
    const out = buildTypegenEnv({ NEXT_PUBLIC_APP_URL: value });
    assert.equal(out.NEXT_PUBLIC_APP_URL, value);
  }
});
