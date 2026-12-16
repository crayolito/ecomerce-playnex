import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";
import type { LoginInput, LoginResult } from "../../src/lib/auth/login";
import type { SessionDTO } from "../../src/lib/session/types";
import { ACCESS_NOT_ALLOWED, INVALID_CREDENTIALS, VALIDATION_FAILED } from "../../src/lib/errors/codes";
import { BusinessError } from "../../src/lib/errors/problem";
import {
  RegisterInputSchema,
  runLoginAction,
  runLogoutAction,
  runRegisterAction,
  type LoginActionDeps,
  type RegisterActionDeps,
} from "../../src/features/auth-pages/actions/auth-core";

/**
 * U-auth: el núcleo de las Server Actions se prueba sin Next ni red inyectando
 * bordes (IP, cookies, antifraude, revocación, registro). `db` nunca se consulta
 * porque `assertLoginAllowedFn` está inyectado: el Pool es solo el tipo.
 */
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

function unusedPool(): Pool {
  // No conecta: el puerto de antifraude está doblegado en cada caso.
  return new Pool({ connectionString: "postgresql://unused:unused@127.0.0.1:1/unused", connectionTimeoutMillis: 1 });
}

function okLogin(
  userId: string,
  cookieValue = "plaintext-cookie",
  role: SessionDTO["role"] = "customer",
): LoginResult {
  const session: SessionDTO = { userId, role };
  return {
    ok: true,
    data: {
      session,
      setCookie: { name: "sid", value: cookieValue, httpOnly: true, secure: false, sameSite: "lax", path: "/", maxAge: 60 },
    },
  };
}

type Recorded = {
  preChecks: Array<{ userId: string | null; ip: string | null }>;
  postChecks: Array<{ userId: string | null; ip: string | null }>;
  loginInputs: LoginInput[];
  setCookies: string[];
  clearCookies: number;
  revoked: Array<string | undefined>;
};

function baseDeps(overrides: Partial<LoginActionDeps> = {}): { deps: LoginActionDeps; rec: Recorded } {
  const rec: Recorded = { preChecks: [], postChecks: [], loginInputs: [], setCookies: [], clearCookies: 0, revoked: [] };
  const deps: LoginActionDeps = {
    resolveIp: async () => "203.0.113.7",
    fingerprintHeader: "fp-abc",
    readCookie: async () => null,
    setCookie: async (value) => {
      rec.setCookies.push(value);
    },
    clearCookie: async () => {
      rec.clearCookies += 1;
    },
    revokeSessionFn: async ({ plaintext }) => {
      rec.revoked.push(plaintext);
      return 1;
    },
    loginFn: async (input) => {
      rec.loginInputs.push(input);
      return okLogin("user-1");
    },
    assertLoginAllowedFn: async (_db, input) => {
      if (input.userId === null) rec.preChecks.push({ userId: input.userId, ip: input.ip });
      else rec.postChecks.push({ userId: input.userId, ip: input.ip });
    },
    db: unusedPool(),
    ...overrides,
  };
  return { deps, rec };
}

test("AC-A2/A4: login ok pre-chequeo, credenciales, post-chequeo y cookie post-commit", async () => {
  const { deps, rec } = baseDeps();
  const result = await runLoginAction({ email: "user@example.com", password: "secreta123" }, deps);
  assert.deepEqual(result, { ok: true, redirectTo: "/cuenta" });
  assert.equal(rec.preChecks.length, 1);
  assert.equal(rec.preChecks[0].userId, null);
  assert.equal(rec.preChecks[0].ip, "203.0.113.7");
  assert.equal(rec.loginInputs.length, 1);
  assert.equal(rec.postChecks.length, 1);
  assert.equal(rec.postChecks[0].userId, "user-1");
  assert.deepEqual(rec.setCookies, ["plaintext-cookie"]);
  assert.equal(rec.clearCookies, 0);
  assert.equal(rec.revoked.length, 0);
});

test("AC-A2: credenciales inválidas no escriben cookie y no llaman al post-chequeo", async () => {
  const { deps, rec } = baseDeps({
    loginFn: async () => ({ ok: false, error: { code: INVALID_CREDENTIALS, correlationId: "c1" } }),
  });
  const result = await runLoginAction({ email: "user@example.com", password: "mala" }, deps);
  assert.equal(result.ok, false);
  assert.equal(!result.ok && result.error.code, INVALID_CREDENTIALS);
  assert.equal(rec.setCookies.length, 0);
  assert.equal(rec.postChecks.length, 0);
});

test("AC-A3: deny previo al lookup corta antes de verificar credenciales", async () => {
  const { deps, rec } = baseDeps({
    assertLoginAllowedFn: async () => {
      throw new BusinessError(ACCESS_NOT_ALLOWED, "IP bloqueada");
    },
  });
  const result = await runLoginAction({ email: "user@example.com", password: "secreta123" }, deps);
  assert.equal(!result.ok && result.error.code, ACCESS_NOT_ALLOWED);
  assert.equal(rec.loginInputs.length, 0);
  assert.equal(rec.setCookies.length, 0);
});

test("AC-A4: deny por usuario revoca la sesión recién creada y NO escribe cookie", async () => {
  const { deps, rec } = baseDeps({
    assertLoginAllowedFn: async (_db, input) => {
      if (input.userId !== null) throw new BusinessError(ACCESS_NOT_ALLOWED, "fingerprint tope");
    },
  });
  const result = await runLoginAction({ email: "user@example.com", password: "secreta123" }, deps);
  assert.equal(!result.ok && result.error.code, ACCESS_NOT_ALLOWED);
  assert.deepEqual(rec.revoked, ["plaintext-cookie"]);
  assert.equal(rec.clearCookies, 1);
  assert.equal(rec.setCookies.length, 0);
});

test("AC-A3: IP no resuelta viaja como null (fail-closed) sin romper el login", async () => {
  const { deps, rec } = baseDeps({
    resolveIp: async () => {
      throw new Error("sin hops confiables");
    },
    assertLoginAllowedFn: async (_db, input) => {
      rec.preChecks.push({ userId: input.userId, ip: input.ip });
    },
  });
  const result = await runLoginAction({ email: "user@example.com", password: "secreta123" }, deps);
  assert.deepEqual(result, { ok: true, redirectTo: "/cuenta" });
  assert.equal(rec.preChecks[0].ip, null);
});

test("destino por rol: admin con zona admin accesible va a /admin", async () => {
  const { deps } = baseDeps({
    loginFn: async () => okLogin("admin-1", "plaintext-cookie", "admin"),
    canViewAdminArea: async () => true,
  });
  const result = await runLoginAction({ email: "admin@example.com", password: "secreta123" }, deps);
  assert.deepEqual(result, { ok: true, redirectTo: "/admin" });
});

test("destino por rol: admin sin puerta accesible cae en /cuenta (sin mandar a 404)", async () => {
  const { deps } = baseDeps({
    loginFn: async () => okLogin("admin-1", "plaintext-cookie", "admin"),
    canViewAdminArea: async () => false,
  });
  const result = await runLoginAction({ email: "admin@example.com", password: "secreta123" }, deps);
  assert.deepEqual(result, { ok: true, redirectTo: "/cuenta" });
});

test("destino por rol: reseller va a /cuenta aunque la zona admin sea accesible", async () => {
  const { deps } = baseDeps({
    loginFn: async () => okLogin("reseller-1", "plaintext-cookie", "reseller"),
    canViewAdminArea: async () => true,
  });
  const result = await runLoginAction({ email: "reseller@example.com", password: "secreta123" }, deps);
  assert.deepEqual(result, { ok: true, redirectTo: "/cuenta" });
});

test("destino por rol: canViewAdminArea que lanza falla cerrado a /cuenta", async () => {
  const { deps } = baseDeps({
    loginFn: async () => okLogin("admin-1", "plaintext-cookie", "admin"),
    canViewAdminArea: async () => {
      throw new Error("cookies fuera de request");
    },
  });
  const result = await runLoginAction({ email: "admin@example.com", password: "secreta123" }, deps);
  assert.deepEqual(result, { ok: true, redirectTo: "/cuenta" });
});

test("destino por rol: nextPath interno seguro se respeta por encima del rol", async () => {
  const { deps } = baseDeps({
    loginFn: async () => okLogin("admin-1", "plaintext-cookie", "admin"),
    canViewAdminArea: async () => true,
  });
  const result = await runLoginAction(
    { email: "admin@example.com", password: "secreta123", nextPath: "/admin/pedidos" },
    deps,
  );
  assert.deepEqual(result, { ok: true, redirectTo: "/admin/pedidos" });
});

test("destino por rol: nextPath protocol-relative o externo se ignora", async () => {
  for (const nextPath of ["//evil.example", "https://evil.example", "cuenta"]) {
    const { deps } = baseDeps();
    const result = await runLoginAction(
      { email: "user@example.com", password: "secreta123", nextPath },
      deps,
    );
    assert.deepEqual(result, { ok: true, redirectTo: "/cuenta" }, `nextPath=${nextPath}`);
  }
});

test("AC-A5: logout revoca la cookie actual y la limpia", async () => {
  const revoked: Array<string | undefined> = [];
  let cleared = 0;
  const result = await runLogoutAction({
    readCookie: async () => "plaintext-cookie",
    clearCookie: async () => {
      cleared += 1;
    },
    revokeSessionFn: async ({ plaintext }) => {
      revoked.push(plaintext);
      return 1;
    },
  });
  assert.deepEqual(result, { ok: true });
  assert.deepEqual(revoked, ["plaintext-cookie"]);
  assert.equal(cleared, 1);
});

test("AC-A5: logout sin sesión es idempotente y limpia cookie igual", async () => {
  const revoked: Array<string | undefined> = [];
  let cleared = 0;
  const result = await runLogoutAction({
    readCookie: async () => {
      throw new Error("cookies fuera de request");
    },
    clearCookie: async () => {
      cleared += 1;
    },
    revokeSessionFn: async ({ plaintext }) => {
      revoked.push(plaintext);
      return 0;
    },
  });
  assert.deepEqual(result, { ok: true });
  assert.equal(revoked.length, 0);
  assert.equal(cleared, 1);
});

function registerDeps(onRegister: RegisterActionDeps["registerUserFn"]): RegisterActionDeps {
  return { resolveIp: async () => "203.0.113.7", registerUserFn: onRegister };
}

test("AC-A6/A11: registro exitoso devuelve { ok: true } sin tocar cookies", async () => {
  let received: Record<string, unknown> | null = null;
  const result = await runRegisterAction(
    {
      fullName: "Ana Pérez",
      email: "Ana@Example.com ",
      phone: "",
      password: "secreta123",
      turnstileToken: "token-turnstile",
      deviceFingerprint: "fp-abc",
    },
    registerDeps(async (input) => {
      received = input as unknown as Record<string, unknown>;
      return { outcome: "new", userId: "u1" };
    }),
  );
  assert.deepEqual(result, { ok: true });
  assert.notEqual(received, null);
  const sent = received as unknown as Record<string, unknown>;
  assert.equal(sent.email, "ana@example.com");
  assert.equal(sent.phone, null);
  assert.equal(sent.ip, "203.0.113.7");
  assert.equal(sent.fingerprintHeader, "fp-abc");
});

test("AC-G1: Zod rechaza contraseña corta con campos y no llama al UC", async () => {
  let called = 0;
  const result = await runRegisterAction(
    {
      fullName: "Ana Pérez",
      email: "ana@example.com",
      phone: "+591 70000000",
      password: "corta",
      turnstileToken: "token-turnstile",
    },
    registerDeps(async () => {
      called += 1;
      return { outcome: "new", userId: "u1" };
    }),
  );
  assert.equal(!result.ok && result.error.code, VALIDATION_FAILED);
  assert.equal(!result.ok && Array.isArray(result.error.fields?.password), true);
  assert.equal(called, 0);
});

test("AC-G7: deny de antifraude se propaga como ACCESS_NOT_ALLOWED", async () => {
  const result = await runRegisterAction(
    {
      fullName: "Ana Pérez",
      email: "ana@example.com",
      password: "secreta123",
      turnstileToken: "token-turnstile",
    },
    registerDeps(async () => {
      throw new BusinessError(ACCESS_NOT_ALLOWED, "IP bloqueada");
    }),
  );
  assert.equal(!result.ok && result.error.code, ACCESS_NOT_ALLOWED);
});

test("registro: error inesperado no se convierte en respuesta silenciosa", async () => {
  await assert.rejects(
    runRegisterAction(
      {
        fullName: "Ana Pérez",
        email: "ana@example.com",
        password: "secreta123",
        turnstileToken: "token-turnstile",
      },
      registerDeps(async () => {
        throw new Error("boom");
      }),
    ),
    /boom/,
  );
});

test("AC-G1: el schema no acepta campos fuera del allowlist (role, email_verified_at)", () => {
  const parsed = RegisterInputSchema.safeParse({
    fullName: "Ana Pérez",
    email: "ana@example.com",
    password: "secreta123",
    turnstileToken: "token-turnstile",
    role: "admin",
    emailVerifiedAt: "2026-01-01",
  });
  assert.equal(parsed.success, true);
  assert.equal(Object.prototype.hasOwnProperty.call(parsed.data, "role"), false);
  assert.equal(Object.prototype.hasOwnProperty.call(parsed.data, "emailVerifiedAt"), false);
});

test("AC-A3/R14: ni las actions ni los forms parsean x-forwarded-for", () => {
  const files = [
    "src/features/auth-pages/actions/auth-core.ts",
    "src/features/auth-pages/actions/auth-actions.ts",
    "src/features/auth-pages/components/login-form.tsx",
    "src/features/auth-pages/components/register-form.tsx",
  ];
  for (const file of files) {
    const source = readFileSync(join(root, file), "utf8");
    assert.equal(source.includes("x-forwarded-for"), false, `${file} no debe leer x-forwarded-for`);
  }
});
