import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";
import type { LoginInput, LoginResult } from "../../src/lib/auth/login";
import type { SessionDTO } from "../../src/lib/session/types";
import { ACCESS_NOT_ALLOWED, CAPTCHA_FAILED, CONFIG_MISSING, INVALID_CREDENTIALS, VALIDATION_FAILED } from "../../src/lib/errors/codes";
import { BusinessError } from "../../src/lib/errors/problem";
import {
  RegisterInputSchema,
  runLoginAction,
  runLogoutAction,
  runRegisterAction,
  type LoginActionDeps,
  type LoginActionResult,
  type RegisterActionDeps,
} from "../../src/features/auth-pages/actions/auth-core";
import { decideLoginCaptcha } from "../../src/features/checkout/lib/turnstile/login-mode";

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
    env: { NODE_ENV: "test" },
    ...overrides,
  };
  return { deps, rec };
}

test("AC-A2/A4: login ok pre-chequeo, credenciales, post-chequeo y cookie post-commit", async () => {
  const { deps, rec } = baseDeps();
  const result = await runLoginAction({ email: "user@example.com", password: "secreta123" }, deps);
  assert.deepEqual(result, { ok: true, redirectTo: "/" });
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
  assert.deepEqual(result, { ok: true, redirectTo: "/" });
  assert.equal(rec.preChecks[0].ip, null);
});

test("destino por rol: admin con puerta asegurada va a /admin y pide asegurar la puerta", async () => {
  let ensured = 0;
  const { deps } = baseDeps({
    loginFn: async () => okLogin("admin-1", "plaintext-cookie", "admin"),
    ensureAdminGateAccess: async () => {
      ensured += 1;
      return true;
    },
  });
  const result = await runLoginAction({ email: "admin@example.com", password: "secreta123" }, deps);
  assert.deepEqual(result, { ok: true, redirectTo: "/admin" });
  assert.equal(ensured, 1);
});

test("destino por rol: admin con puerta no asegurable cae a / (fail-closed, ni /admin ni /cuenta)", async () => {
  for (const ensureAdminGateAccess of [
    async () => false,
    async () => {
      throw new Error("cookies fuera de request");
    },
  ]) {
    const { deps } = baseDeps({
      loginFn: async () => okLogin("admin-1", "plaintext-cookie", "admin"),
      ensureAdminGateAccess,
    });
    const result = await runLoginAction({ email: "admin@example.com", password: "secreta123" }, deps);
    assert.deepEqual(result, { ok: true, redirectTo: "/" });
  }
});

test("destino por rol: admin con nextPath /cuenta o /cuenta/** va a /admin", async () => {
  for (const nextPath of ["/cuenta", "/cuenta/ajustes", "/cuenta?tab=1"]) {
    const { deps } = baseDeps({
      loginFn: async () => okLogin("admin-1", "plaintext-cookie", "admin"),
      ensureAdminGateAccess: async () => true,
    });
    const result = await runLoginAction(
      { email: "admin@example.com", password: "secreta123", nextPath },
      deps,
    );
    assert.deepEqual(result, { ok: true, redirectTo: "/admin" }, `nextPath=${nextPath}`);
  }
});

test("destino por rol: reseller y customer van a / sin invocar el asegurado de puerta", async () => {
  for (const role of ["reseller", "customer"] as const) {
    let ensured = 0;
    const { deps } = baseDeps({
      loginFn: async () => okLogin("user-1", "plaintext-cookie", role),
      ensureAdminGateAccess: async () => {
        ensured += 1;
        return true;
      },
    });
    const result = await runLoginAction({ email: "user@example.com", password: "secreta123" }, deps);
    assert.deepEqual(result, { ok: true, redirectTo: "/" }, role);
    assert.equal(ensured, 0, role);
  }
});

test("destino por rol: nextPath interno seguro se respeta por encima del rol", async () => {
  const { deps } = baseDeps({
    loginFn: async () => okLogin("admin-1", "plaintext-cookie", "admin"),
    ensureAdminGateAccess: async () => true,
  });
  const result = await runLoginAction(
    { email: "admin@example.com", password: "secreta123", nextPath: "/admin/pedidos" },
    deps,
  );
  assert.deepEqual(result, { ok: true, redirectTo: "/admin/pedidos" });
});

test("destino por rol: reseller conserva su nextPath seguro dentro de /cuenta", async () => {
  const { deps } = baseDeps({
    loginFn: async () => okLogin("reseller-1", "plaintext-cookie", "reseller"),
  });
  const result = await runLoginAction(
    { email: "reseller@example.com", password: "secreta123", nextPath: "/cuenta/ordenes" },
    deps,
  );
  assert.deepEqual(result, { ok: true, redirectTo: "/cuenta/ordenes" });
});

test("loginAction: el borde asegura la puerta admin y el layout de /cuenta redirige al admin", () => {
  const actions = readFileSync(
    join(root, "src/features/auth-pages/actions/auth-actions.ts"),
    "utf8",
  );
  assert.match(actions, /adminGateCookieToIssue/);
  assert.match(actions, /ensureAdminGateAccess/);
  const layout = readFileSync(
    join(root, "src/app/(cuenta)/cuenta/layout.tsx"),
    "utf8",
  );
  assert.match(layout, /if \(session\.role === "admin"\) redirect\("\/admin"\)/);
});

test("destino por rol: nextPath protocol-relative o externo se ignora", async () => {
  for (const nextPath of ["//evil.example", "https://evil.example", "cuenta"]) {
    const { deps } = baseDeps();
    const result = await runLoginAction(
      { email: "user@example.com", password: "secreta123", nextPath },
      deps,
    );
    assert.deepEqual(result, { ok: true, redirectTo: "/" }, `nextPath=${nextPath}`);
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

function registerDeps(
  onRegister: RegisterActionDeps["registerUserFn"],
  overrides: Partial<RegisterActionDeps> = {},
): RegisterActionDeps {
  return {
    resolveIp: async () => "203.0.113.7",
    readCookie: async () => null,
    setCookie: async () => {},
    registerUserFn: onRegister,
    ...overrides,
  };
}

test("AC-A6/A11: registro nuevo setea cookie y redirige a /", async () => {
  let received: Record<string, unknown> | null = null;
  const setCookies: string[] = [];
  const result = await runRegisterAction(
    {
      fullName: "Ana Pérez",
      email: "Ana@Example.com ",
      phone: "",
      password: "secreta123",
      turnstileToken: "token-turnstile",
      deviceFingerprint: "fp-abc",
    },
    registerDeps(
      async (input) => {
        received = input as unknown as Record<string, unknown>;
        return { outcome: "new", userId: "u1", sessionPlaintext: "reg-session" };
      },
      {
        setCookie: async (value) => {
          setCookies.push(value);
        },
      },
    ),
  );
  assert.deepEqual(result, { ok: true, redirectTo: "/" });
  assert.deepEqual(setCookies, ["reg-session"]);
  assert.notEqual(received, null);
  const sent = received as unknown as Record<string, unknown>;
  assert.equal(sent.email, "ana@example.com");
  assert.equal(sent.phone, null);
  assert.equal(sent.ip, "203.0.113.7");
  assert.equal(sent.fingerprintHeader, "fp-abc");
});

test("registro correo existente: ok + redirectTo / sin cookie", async () => {
  const setCookies: string[] = [];
  const result = await runRegisterAction(
    {
      fullName: "Ana Pérez",
      email: "ana@example.com",
      password: "secreta123",
      turnstileToken: "token-turnstile",
    },
    registerDeps(
      async () => ({ outcome: "existing", userId: "u1" }),
      {
        setCookie: async (value) => {
          setCookies.push(value);
        },
      },
    ),
  );
  assert.deepEqual(result, { ok: true, redirectTo: "/" });
  assert.deepEqual(setCookies, []);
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

test("registro: Zod acepta teléfono E.164 con dial code antepuesto", () => {
  const parsed = RegisterInputSchema.safeParse({
    fullName: "Ana Pérez",
    email: "ana@example.com",
    phone: "+59170000000",
    password: "secreta123",
    turnstileToken: "token-turnstile",
  });
  assert.equal(parsed.success, true);
  if (parsed.success) assert.equal(parsed.data.phone, "+59170000000");
});

test("teléfono UI: select muestra dialCode y no hay span duplicado; form antepone dial", () => {
  const phoneInput = readFileSync(join(root, "src/features/auth-pages/components/phone-input.tsx"), "utf8");
  assert.match(phoneInput, /\{country\.code\} \{country\.dialCode\}/);
  assert.equal(phoneInput.includes("{selected.dialCode}"), false);
  const form = readFileSync(join(root, "src/features/auth-pages/components/register-form.tsx"), "utf8");
  assert.match(form, /\$\{dialCode\}\$\{national\}/);
  assert.match(form, /onCountryChange=\{/);
  assert.match(form, /router\.replace\(result\.redirectTo\)/);
  assert.equal(form.includes("Revisa tu correo"), false);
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

const SITE = "playnex-site-key";
const SECRET = "playnex-secret-key";
const TEST_SITE = "1x00000000000000000000AA";
const TEST_SECRET = "1x0000000000000000000000000000000AA";

function failure(result: LoginActionResult) {
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("expected failure");
  return result.error;
}

test("Turnstile login: desarrollo sin claves entra; producción sin claves falla cerrado", async () => {
  const dev = baseDeps({ env: { NODE_ENV: "development" } });
  const devResult = await runLoginAction({ email: "user@example.com", password: "secreta123" }, dev.deps);
  assert.equal(devResult.ok, true);
  assert.equal(dev.rec.loginInputs.length, 1);

  const prod = baseDeps({ env: { NODE_ENV: "production", TURNSTILE_LOGIN_MODE: "enforce" } });
  const lines: string[] = [];
  const original = console.error;
  console.error = (line?: unknown) => {
    lines.push(String(line));
  };
  try {
    const result = await runLoginAction({ email: "user@example.com", password: "secreta123" }, prod.deps);
    const error = failure(result);
    assert.equal(error.code, CONFIG_MISSING);
    assert.equal(prod.rec.loginInputs.length, 0);
    assert.equal(prod.rec.setCookies.length, 0);
    assert.equal(prod.rec.preChecks.length, 0);
    assert.match(lines.join("\n"), /TURNSTILE_SITE_KEY/);
    assert.match(lines.join("\n"), /TURNSTILE_SECRET_KEY/);
    assert.equal(lines.join("\n").includes("secreta123"), false);
  } finally {
    console.error = original;
  }
});

test("Turnstile login: interruptor off no exige captcha y deja warn; claves de prueba no sirven en producción", async () => {
  const lines: string[] = [];
  const original = console.warn;
  console.warn = (line?: unknown) => {
    lines.push(String(line));
  };
  try {
    const off = baseDeps({
      env: { NODE_ENV: "production", TURNSTILE_LOGIN_MODE: "off" },
    });
    const result = await runLoginAction({ email: "user@example.com", password: "secreta123" }, off.deps);
    assert.equal(result.ok, true);
    assert.match(lines.join("\n"), /turnstile\.login_mode_off/);
  } finally {
    console.warn = original;
  }

  assert.equal(
    decideLoginCaptcha({
      NODE_ENV: "production",
      TURNSTILE_SITE_KEY: TEST_SITE,
      TURNSTILE_SECRET_KEY: TEST_SECRET,
    }).status,
    "misconfigured",
  );
  assert.equal(decideLoginCaptcha({ NODE_ENV: "test", TURNSTILE_LOGIN_MODE: "maybe" }).status, "skip");
});

test("Turnstile login: token ausente o inválido no crea sesión ni llega a credenciales", async () => {
  const env = { NODE_ENV: "production", TURNSTILE_SITE_KEY: SITE, TURNSTILE_SECRET_KEY: SECRET };
  const missing = baseDeps({ env });
  const missingResult = await runLoginAction(
    { email: "user@example.com", password: "secreta123", turnstileToken: "  " },
    missing.deps,
  );
  const missingError = failure(missingResult);
  assert.equal(missingError.code, VALIDATION_FAILED);
  assert.deepEqual(missingError.fields?.turnstileToken, ["required"]);
  assert.equal(missing.rec.loginInputs.length, 0);

  const calls: string[] = [];
  const invalid = baseDeps({
    env,
    verifyCaptcha: async () => {
      calls.push("verify");
      throw new BusinessError(CAPTCHA_FAILED);
    },
    loginFn: async (input) => {
      calls.push("login");
      return okLogin("user-1");
    },
  });
  const warnLines: string[] = [];
  const original = console.warn;
  console.warn = (line?: unknown) => {
    warnLines.push(String(line));
  };
  try {
    const result = await runLoginAction(
      { email: "user@example.com", password: "secreta123", turnstileToken: "super-token-value" },
      invalid.deps,
    );
    assert.equal(failure(result).code, CAPTCHA_FAILED);
    assert.deepEqual(calls, ["verify"]);
    assert.equal(invalid.rec.setCookies.length, 0);
    assert.equal(invalid.rec.preChecks.length, 0);
    assert.equal(warnLines.join("\n").includes("super-token-value"), false);
    assert.equal(warnLines.join("\n").includes("secreta123"), false);
  } finally {
    console.warn = original;
  }

  const network = baseDeps({
    env,
    verifyCaptcha: async () => {
      throw new Error("network down");
    },
  });
  const networkResult = await runLoginAction(
    { email: "user@example.com", password: "secreta123", turnstileToken: "token-ok" },
    network.deps,
  );
  assert.equal(failure(networkResult).code, CAPTCHA_FAILED);
  assert.equal(network.rec.loginInputs.length, 0);
});

test("Turnstile login: token válido corre antes que el login", async () => {
  const calls: string[] = [];
  const { deps } = baseDeps({
    env: { NODE_ENV: "production", TURNSTILE_SITE_KEY: SITE, TURNSTILE_SECRET_KEY: SECRET },
    verifyCaptcha: async ({ token, remoteIp }) => {
      calls.push(`verify:${token}:${remoteIp}`);
    },
    loginFn: async (input) => {
      calls.push("login");
      return okLogin(input.email);
    },
  });
  const result = await runLoginAction(
    { email: "user@example.com", password: "secreta123", turnstileToken: "token-ok" },
    deps,
  );
  assert.equal(result.ok, true);
  assert.deepEqual(calls, ["verify:token-ok:203.0.113.7", "login"]);
});

test("login muestra el widget solo con site key y la página lo resuelve en el request", () => {
  const page = readFileSync(join(root, "src/app/(auth)/login/page.tsx"), "utf8");
  const form = readFileSync(join(root, "src/features/auth-pages/components/login-form.tsx"), "utf8");
  assert.match(page, /await connection\(\)/);
  assert.match(page, /decideLoginCaptcha\(process\.env\)/);
  assert.match(form, /captchaRequired && turnstileEmpty/);
  assert.match(form, /captchaRequired \? \(/);
});
