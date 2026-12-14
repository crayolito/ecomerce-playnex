import assert from "node:assert/strict";
import test from "node:test";
import {
  SMTP_DEFAULTS,
  isSmtpConfigured,
  readSmtpConfig,
  readSmtpStatus,
} from "../../src/lib/email/smtp-config";

/** Env válido mínimo: host + user + pass (las tres que habilitan el envío). */
function baseEnv(overrides: Record<string, string | undefined> = {}): NodeJS.ProcessEnv {
  return {
    ...process.env,
    SMTP_HOST: "smtp.playnexstore.com",
    SMTP_USER: "no-reply@playnexstore.com",
    SMTP_PASS: "secreto-smtp",
    ...overrides,
  };
}

test("AC-EM-14: config completa devuelve el objeto con los defaults del contrato", () => {
  const config = readSmtpConfig(baseEnv());
  assert.ok(config);
  assert.equal(config.host, "smtp.playnexstore.com");
  assert.equal(config.port, SMTP_DEFAULTS.port);
  assert.equal(config.secure, SMTP_DEFAULTS.secure);
  assert.equal(config.user, "no-reply@playnexstore.com");
  assert.equal(config.pass, "secreto-smtp");
  // `from` cae a SMTP_USER y el nombre al default de la marca.
  assert.equal(config.from, "no-reply@playnexstore.com");
  assert.equal(config.fromName, SMTP_DEFAULTS.fromName);
  assert.equal(config.replyTo, null);
});

test("AC-EM-14: sin SMTP_HOST, SMTP_USER o SMTP_PASS la config es null", () => {
  for (const missing of ["SMTP_HOST", "SMTP_USER", "SMTP_PASS"] as const) {
    const env = baseEnv();
    delete env[missing];
    assert.equal(readSmtpConfig(env), null, missing);
  }
  // Vacío/solo whitespace tampoco cuenta como configurado.
  assert.equal(readSmtpConfig(baseEnv({ SMTP_PASS: "   " })), null);
});

test("AC-EM-14: isSmtpConfigured/readSmtpStatus son coherentes y no exponen valores", () => {
  const configured = baseEnv();
  assert.equal(isSmtpConfigured(configured), true);
  assert.deepEqual(readSmtpStatus(configured), { configured: true });

  const missing = baseEnv();
  delete missing.SMTP_PASS;
  assert.equal(isSmtpConfigured(missing), false);
  assert.deepEqual(readSmtpStatus(missing), { configured: false });
  // El status es SOLO el booleano: ni host, ni user, ni pass.
  assert.deepEqual(Object.keys(readSmtpStatus(configured)), ["configured"]);
});

test("AC-EM-14: remitente, nombre, reply-to y EHLO salen de env", () => {
  const config = readSmtpConfig(
    baseEnv({
      SMTP_FROM: "pedidos@playnexstore.com",
      SMTP_FROM_NAME: "PlayNexStore Pedidos",
      SMTP_REPLY_TO: "soporte@playnexstore.com",
      SMTP_HELO: "mail.playnexstore.com",
      SMTP_PORT: "587",
      SMTP_SECURE: "false",
    }),
  );
  assert.ok(config);
  assert.equal(config.from, "pedidos@playnexstore.com");
  assert.equal(config.fromName, "PlayNexStore Pedidos");
  assert.equal(config.replyTo, "soporte@playnexstore.com");
  assert.equal(config.helo, "mail.playnexstore.com");
  assert.equal(config.port, 587);
  assert.equal(config.secure, false);
  assert.equal(config.messageIdDomain, "playnexstore.com");
});

test("AC-EM-20: el EHLO cae al dominio del From y nunca es localhost", () => {
  const fromEnv = readSmtpConfig(baseEnv({ SMTP_FROM: "pedidos@playnexstore.com" }));
  assert.equal(fromEnv?.helo, "playnexstore.com");

  // Sin From: el dominio del usuario autenticado.
  const userEnv = readSmtpConfig(baseEnv());
  assert.equal(userEnv?.helo, "playnexstore.com");

  // Un SMTP_HELO explícito a localhost no se usa en el saludo.
  const loopbackHelo = readSmtpConfig(baseEnv({ SMTP_HELO: "localhost" }));
  assert.notEqual(loopbackHelo?.helo, "localhost");
  assert.equal(loopbackHelo?.helo, "playnexstore.com");

  // Un remitente de desarrollo en localhost tampoco produce EHLO localhost.
  const loopbackFrom = readSmtpConfig(
    baseEnv({ SMTP_USER: "dev@localhost", SMTP_FROM: "dev@localhost" }),
  );
  assert.notEqual(loopbackFrom?.helo, "localhost");
});

test("AC-EM-14: puerto inválido cae al default y secure solo con true/1", () => {
  assert.equal(readSmtpConfig(baseEnv({ SMTP_PORT: "0" }))?.port, SMTP_DEFAULTS.port);
  assert.equal(readSmtpConfig(baseEnv({ SMTP_PORT: "abc" }))?.port, SMTP_DEFAULTS.port);
  assert.equal(readSmtpConfig(baseEnv({ SMTP_PORT: "587" }))?.port, 587);
  assert.equal(readSmtpConfig(baseEnv({ SMTP_SECURE: "1" }))?.secure, true);
  assert.equal(readSmtpConfig(baseEnv({ SMTP_SECURE: "true" }))?.secure, true);
  assert.equal(readSmtpConfig(baseEnv({ SMTP_SECURE: "false" }))?.secure, false);
  assert.equal(readSmtpConfig(baseEnv({ SMTP_SECURE: "0" }))?.secure, false);
});
