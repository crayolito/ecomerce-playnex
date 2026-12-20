/**
 * Contratos de los bordes HTTP y de la UI de Google (AC-OAUTH-1/2/3/7/8,
 * AC-SES-2/3, AC-UI-1..4, AC-SEG-2/4/5, AC-DEV-1/2). Los route handlers son
 * glue sobre módulos ya probados (state/JWKS/use cases): acá se fija el ORDEN
 * de las validaciones y los códigos que se exponen, además de los componentes.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (...parts: string[]): string => readFileSync(join(root, ...parts), "utf8");

const startRoute = read("src/app/api/auth/google/start/route.ts");
const callbackRoute = read("src/app/api/auth/google/callback/route.ts");
const unlinkRoute = read("src/app/api/auth/google/unlink/route.ts");
const googleButton = read("src/features/auth-pages/components/google-auth-button.tsx");
const loginForm = read("src/features/auth-pages/components/login-form.tsx");
const registerForm = read("src/features/auth-pages/components/register-form.tsx");
const accessMethods = read("src/features/cuenta/components/access-methods.tsx");
const passwordForm = read("src/features/cuenta/components/password-form.tsx");
const emailPort = read("src/features/checkout/lib/email/transactional-email.ts");

test("AC-OAUTH-1/2: start genera state/nonce/verifier, cookie firmada y redirect", () => {
  assert.match(startRoute, /requireGoogleOAuthConfig\(\)/);
  for (const fn of ["createOAuthState", "createOAuthNonce", "createCodeVerifier"]) {
    assert.match(startRoute, new RegExp(`${fn}\\(`), fn);
  }
  assert.match(startRoute, /codeChallengeS256\(verifier\)/);
  assert.match(startRoute, /writeOAuthStateCookie\(/);
  assert.match(startRoute, /buildAuthorizationUrl\(/);
  assert.match(startRoute, /Response\.redirect\(authorizationUrl, 302\)/);
  assert.match(startRoute, /checkGoogleRateLimit\(googleStartIpSpec\(ip\)\)/);
  // intent=link exige sesión y su propio rate limit por usuario.
  assert.match(startRoute, /intent === "link"[\s\S]*getSession\(\)/);
  assert.match(startRoute, /googleLinkUserSpec\(session\.userId\)/);
  // returnTo saneado con allowlist, nunca reflejado crudo.
  assert.match(startRoute, /safeReturnTo\(/);
  assert.doesNotMatch(startRoute, /searchParams\.get\("returnTo"\)\s*\|\|/);
  // Config ausente ⇒ CONFIG_MISSING, no 500 con detalle.
  assert.match(startRoute, /requireGoogleOAuthConfig[\s\S]*toProblemResponse/);
});

test("AC-OAUTH-3: el callback consume el state ANTES del intercambio y compara timing-safe", () => {
  const clearAt = callbackRoute.indexOf("clearOAuthStateCookie()");
  const exchangeAt = callbackRoute.indexOf("exchangeAuthorizationCode(");
  assert.ok(clearAt > 0 && exchangeAt > clearAt, "la cookie se consume antes del canje (replay)");
  assert.match(callbackRoute, /verifyOAuthState\(signedState, config\.clientSecret\)/);
  assert.match(callbackRoute, /timingSafeEqualString\(payload\.state, rawState\)/);
  assert.match(callbackRoute, /oauthError !== null \|\| !code \|\| !rawState \|\| !signedState/);
  assert.match(callbackRoute, /failure\("state_mismatch_or_expired"/);
  // intent=link ata la sesión al userId firmado (login-CSRF).
  assert.match(callbackRoute, /!session \|\| session\.userId !== payload\.userId/);
  assert.match(callbackRoute, /failure\("link_csrf_session_mismatch"/);
});

test("AC-OAUTH-5/6/8: el ID token se valida antes de actuar y los fallos son genéricos", () => {
  const verifyAt = callbackRoute.indexOf("verifyGoogleIdTokenWithJwks(");
  const actAt = callbackRoute.indexOf("completeGoogleAuth(");
  assert.ok(verifyAt > 0 && actAt > verifyAt, "claims validados antes de crear/modificar cuentas");
  assert.match(callbackRoute, /error\.reason === "EMAIL_UNVERIFIED"[\s\S]*GOOGLE_EMAIL_NOT_VERIFIED/);
  assert.match(callbackRoute, /failure\(`id_token_\$\{error\.reason\.toLowerCase\(\)\}`/);
  assert.match(callbackRoute, /failure\("token_exchange_failed"/);
  assert.match(callbackRoute, /failure\("jwks_failed"/);
  // Un único código público para no enumerar y sin detalle interno.
  assert.match(callbackRoute, /new BusinessError\(OAUTH_FAILED\)/);
  assert.doesNotMatch(callbackRoute, /new BusinessError\([A-Z_]+, error\.message/);
  assert.doesNotMatch(callbackRoute, /redirect\([^)]*detail/);
});

test("AC-OAUTH-7: al éxito rota sesión (cookie) y redirige a una ruta relativa", () => {
  assert.match(callbackRoute, /if \(result\.setCookie\) await setSessionCookie\(result\.setCookie\.value\)/);
  assert.match(callbackRoute, /Response\.redirect\(new URL\(result\.redirectTo, req\.url\), 303\)/);
  assert.doesNotMatch(callbackRoute, /redirectTo:\s*requestUrl/);
});

test("AC-SES-2: unlink exige sesión, cookie, password actual y no cachea", () => {
  assert.match(unlinkRoute, /const session = await getSession\(\)/);
  assert.match(unlinkRoute, /new BusinessError\(UNAUTHENTICATED\)/);
  assert.match(unlinkRoute, /currentPassword: z\.string\(\)\.min\(1\)\.max\(512\)/);
  assert.match(unlinkRoute, /keepTokenHash: hashOpaqueToken\(plaintext\)/);
  assert.match(unlinkRoute, /await unlinkGoogle\(\{/);
  assert.match(unlinkRoute, /"Cache-Control": "no-store"/);
  assert.match(unlinkRoute, /error instanceof BusinessError[\s\S]*toProblemResponse/);
});

test("AC-SEG-2/4/5: variables solo por nombre, logs sin secretos y auditoría de identidad", () => {
  const envExample = read(".env.example");
  assert.match(envExample, /^# GOOGLE_CLIENT_ID=$/m);
  assert.match(envExample, /^# GOOGLE_CLIENT_SECRET=$/m);
  assert.doesNotMatch(envExample, /NEXT_PUBLIC_GOOGLE/i);
  assert.doesNotMatch(envExample, /GOOGLE_CLIENT_SECRET=.+/);

  const securityLog = read("src/lib/account/security-log.ts");
  for (const event of ["oauth_start", "oauth_callback_failed", "oauth_login", "google_linked", "google_unlinked", "google_replaced", "google_registered"]) {
    assert.match(securityLog, new RegExp(`"${event}"`), event);
  }
  assert.doesNotMatch(securityLog, /token_hash|client_secret|password_hash/i);

  for (const file of ["start", "callback"]) {
    const source = read(`src/app/api/auth/google/${file}/route.ts`);
    assert.doesNotMatch(source, /console\.(log|info)\([^)]*(code|token|secret)/i);
  }
  const useCase = [
    read("src/features/cuenta/application/google-auth.ts"),
    read("src/features/cuenta/application/google-auth-flows.ts"),
  ].join("\n");
  for (const action of ["auth.google.linked", "auth.google.replaced", "auth.google.registered", "auth.google.unlinked"]) {
    assert.match(useCase, new RegExp(`"${action}"`), action);
  }
  assert.match(useCase, /insertAudit\(client, \{/);
});

test("AC-UI-1/2: botón único accesible con estado pending", () => {
  assert.match(googleButton, /Continuar con Google/);
  assert.match(googleButton, /window\.location\.assign\(`\/api\/auth\/google\/start\?intent=\$\{intent\}`\)/);
  assert.match(googleButton, /type="button"/);
  assert.match(googleButton, /disabled=\{pending\}/);
  assert.match(googleButton, /aria-busy=\{pending \|\| undefined\}/);
  assert.match(googleButton, /if \(pending\) return;/);
  for (const form of [loginForm, registerForm]) {
    assert.match(form, /<GoogleAuthButton \/>/);
    assert.match(form, /¿Te registraste con Google\? Usa el botón «Continuar con Google»\./);
  }
});

test("AC-UI-3: los formularios mapean code a copy y nunca renderizan detail", () => {
  for (const [name, source] of [
    ["login-form", loginForm],
    ["register-form", registerForm],
    ["access-methods", accessMethods],
  ] as const) {
    assert.doesNotMatch(source, /\.detail\b/, `${name} no debe renderizar err.detail`);
    assert.match(source, /code/, `${name} debe mapear por code`);
  }
  assert.match(accessMethods, /authActionMessage\(problem\.code \?\? ""\)/);
});

test("AC-UI-4: ajustes lista métodos y permite vincular/desvincular con contraseña", () => {
  assert.match(accessMethods, /\{hasPassword \? "Configurada" : "No configurada"\}/);
  assert.match(accessMethods, /\{googleLinked \? "Vinculado" : "No vinculado"\}/);
  assert.match(accessMethods, /googleLinked \? null : <GoogleAuthButton intent="link" \/>/);
  assert.match(accessMethods, /data-testid="unlink-google"/);
  assert.match(accessMethods, /type="password"/);
  assert.match(accessMethods, /googleLinked && !hasPassword/);
  assert.doesNotMatch(accessMethods, /provider_subject|email_at_provider|providerSubject/);
  assert.match(passwordForm, /Tu cuenta usa Google y todavía no tiene contraseña/);
});

test("AC-REC-2: template cuenta.google_only con enlace de creación de contraseña", () => {
  // El puerto define el contrato (evento + variable) …
  assert.match(emailPort, /template: "cuenta\.google_only"/);
  assert.match(emailPort, /createPasswordUrl: string/);
  // … y el copy vive en el default editable del evento (`plantillas-correo`):
  // antes estaba hardcodeado en `subjectFor`/`renderText` de este módulo.
  const defaults = read("src/lib/email/defaults.ts");
  const googleOnly = /"cuenta\.google_only": \{[\s\S]*?\n  \},/.exec(defaults);
  assert.ok(googleOnly, "falta el default de cuenta.google_only");
  assert.match(googleOnly[0], /subject: "Tu cuenta usa Google"/);
  assert.match(googleOnly[0], /\{\{createPasswordUrl\}\}/);
  assert.match(googleOnly[0], /expira en \{\{expiresInMinutes\}\} minutos/);
});

test("AC-DEV-1/2: runbook operativo con checklist y síntomas", () => {
  const runbook = join(root, "docs/ops/google-oauth.md");
  assert.equal(existsSync(runbook), true, "falta docs/ops/google-oauth.md");
  const source = readFileSync(runbook, "utf8");
  for (const needed of [
    "GOOGLE_CLIENT_ID",
    "GOOGLE_CLIENT_SECRET",
    "/api/auth/google/callback",
    "redirect_uri_mismatch",
    "invalid_client",
    "rotar",
  ]) {
    assert.match(source, new RegExp(needed, "i"), needed);
  }
  assert.doesNotMatch(source, /secret\s*[:=]\s*\S{8,}/i, "el runbook no lleva secretos");
});
