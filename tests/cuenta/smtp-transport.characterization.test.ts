import assert from "node:assert/strict";
import test from "node:test";
import {
  createSmtpTransport,
  type SmtpTransportConfig,
} from "../../src/features/cuenta/lib/smtp-transport.ts";
import {
  FakeSmtpSocket,
  smtpResponder,
} from "./smtp-transport.fake.ts";

/**
 * Caracterización del transporte SMTP **antes** del MIME (U-10): fija el
 * diálogo y el mensaje que produce hoy `sendMail`, con un socket en memoria.
 * Es la red que obliga a que U-11 cambie estas aserciones a la vista.
 */

const FROM = "no-reply@playnexstore.com";
const TO = "cliente@test.local";

function configWith(hooks: SmtpTransportConfig["hooks"], overrides: Partial<SmtpTransportConfig> = {}): SmtpTransportConfig {
  return {
    host: "smtp.test.local",
    port: 465,
    secure: true,
    user: FROM,
    pass: "secreto-smtp",
    helo: "mail.playnexstore.com",
    messageIdDomain: "playnexstore.com",
    hooks,
    ...overrides,
  };
}

function dataWrite(socket: FakeSmtpSocket): string {
  const message = socket.writes.find((chunk) => chunk.startsWith("From: "));
  assert.ok(message, "el transporte debe escribir el mensaje en DATA");
  return message;
}

test("caracterización: sin html el mensaje es text/plain 8bit con Date y Message-ID propios", async () => {
  const socket = new FakeSmtpSocket(smtpResponder());
  const transport = createSmtpTransport(
    configWith({ connect: async () => socket }),
  );

  const result = await transport.sendMail({
    from: FROM,
    to: TO,
    subject: "Pedido rápido",
    text: "Hola\n.oculto",
  });

  assert.equal(socket.writes[0], "EHLO mail.playnexstore.com\r\n");
  assert.ok(socket.writes.includes(`MAIL FROM:<${FROM}>\r\n`));
  assert.ok(socket.writes.includes(`RCPT TO:<${TO}>\r\n`));

  const message = dataWrite(socket);
  assert.ok(message.includes('Content-Type: text/plain; charset="utf-8"'), "una sola parte");
  assert.ok(message.includes("Content-Transfer-Encoding: 8bit"));
  assert.ok(!message.includes("multipart/alternative"), "sin html no hay multipart");
  // Headers de entregabilidad propios (U-11).
  assert.ok(/^Date: .+GMT$/m.test(message), "Date propio");
  const messageId = /^Message-ID: (<[0-9a-f-]{36}@playnexstore\.com>)$/m.exec(message);
  assert.ok(messageId, "Message-ID propio del dominio");
  // RFC 2047 cuando el asunto tiene no-ASCII.
  assert.ok(message.includes("Subject: =?UTF-8?B?"), "asunto RFC 2047");
  // dot-stuffing: una línea que empieza con `.` viaja como `..`.
  assert.ok(message.includes("\r\n..oculto"), "dot-stuffing activo");
  // Se devuelve el Message-ID generado, no el texto del `250` del servidor.
  assert.equal(result.messageId, messageId[1]);
});

test("caracterización: sanitizeHeaderValue recorta CR/LF del asunto", async () => {
  const socket = new FakeSmtpSocket(smtpResponder());
  const transport = createSmtpTransport(
    configWith({ connect: async () => socket }),
  );

  await transport.sendMail({
    from: FROM,
    to: TO,
    subject: "Hola\r\nBcc: victim@test.local",
    text: "cuerpo",
  });

  const message = dataWrite(socket);
  assert.ok(!message.includes("\r\nBcc:"), "un salto de línea del asunto no crea un header");
  assert.ok(
    message.includes("Subject: Hola Bcc: victim@test.local\r\n"),
    "el asunto queda en una sola línea",
  );
});

test("caracterización: EHLO del dominio en ambas fases del STARTTLS", async () => {
  const plain = new FakeSmtpSocket(smtpResponder());
  const secure = new FakeSmtpSocket(smtpResponder(), { greet: false });
  const transport = createSmtpTransport(
    configWith(
      {
        connect: async () => plain,
        upgrade: async () => secure,
      },
      { secure: false, port: 587 },
    ),
  );

  await transport.sendMail({
    from: FROM,
    to: TO,
    subject: "Hola",
    text: "cuerpo",
  });

  assert.equal(plain.writes[0], "EHLO mail.playnexstore.com\r\n");
  assert.ok(plain.writes.includes("STARTTLS\r\n"));
  assert.equal(secure.writes[0], "EHLO mail.playnexstore.com\r\n");
  assert.ok(secure.destroyed);
});
