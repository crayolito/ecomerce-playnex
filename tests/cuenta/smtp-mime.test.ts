import assert from "node:assert/strict";
import test from "node:test";
import {
  createSmtpTransport,
  type SmtpTransportConfig,
} from "../../src/features/cuenta/lib/smtp-transport.ts";
import { FakeSmtpSocket, smtpResponder } from "./smtp-transport.fake.ts";

/**
 * Nivel 2 — AC-EM-20: parsea el mensaje crudo que el transporte escribe en DATA
 * y verifica MIME multipart, headers de entregabilidad y `EHLO` del dominio.
 */

const FROM = "PlayNexStore Atención al Cliente <pedidos@playnexstore.com>";
const TO = "cliente@test.local";
const REPLY_TO = "soporte@playnexstore.com";
const TEXT = "Hola Ana,\n\nTu pedido está listo.";
const HTML =
  '<!doctype html><html><body><p>Hola <strong>Ana</strong></p></body></html>';

function configWith(
  hooks: SmtpTransportConfig["hooks"],
  overrides: Partial<SmtpTransportConfig> = {},
): SmtpTransportConfig {
  return {
    host: "smtp.test.local",
    port: 465,
    secure: true,
    user: "pedidos@playnexstore.com",
    pass: "secreto-smtp",
    helo: "mail.playnexstore.com",
    messageIdDomain: "playnexstore.com",
    hooks,
    ...overrides,
  };
}

function sentMessage(socket: FakeSmtpSocket): string {
  const message = socket.writes.find((chunk) => chunk.startsWith("From: "));
  assert.ok(message, "el transporte debe escribir el mensaje en DATA");
  return message;
}

function headerLines(raw: string): string[] {
  const [head] = raw.split("\r\n\r\n");
  return head.split("\r\n");
}

function headerValue(raw: string, name: string): string | undefined {
  const line = headerLines(raw).find((entry) => entry.startsWith(`${name}: `));
  return line?.slice(name.length + 2);
}

function bodyAndBoundary(raw: string): { body: string; boundary: string } {
  const boundaryHeader = headerValue(raw, "Content-Type");
  assert.ok(boundaryHeader, "falta Content-Type");
  const match = /^multipart\/alternative; boundary="([^"]+)"$/.exec(boundaryHeader);
  assert.ok(match, `Content-Type inesperado: ${boundaryHeader}`);
  const [, boundary] = match;
  const body = raw.slice(raw.indexOf("\r\n\r\n") + 4);
  return { body, boundary };
}

function decodeRfc2047(value: string): string {
  const match = /^=\?UTF-8\?B\?([A-Za-z0-9+/=]+)\?=$/.exec(value);
  return match ? Buffer.from(match[1], "base64").toString("utf8") : value;
}

function parsePart(body: string, boundary: string, contentType: string): string {
  const section = body
    .split(`--${boundary}`)
    .find((part) => part.includes(`Content-Type: ${contentType}`));
  assert.ok(section, `falta la parte ${contentType}`);
  const [, payload = ""] = section.split("\r\n\r\n");
  const base64 = payload
    .split("\r\n")
    .filter((line) => line.length > 0 && line !== "--")
    .join("");
  return Buffer.from(base64, "base64").toString("utf8");
}

test("AC-EM-20: multipart/alternative con ambas partes en base64 a 76 columnas", async () => {
  const socket = new FakeSmtpSocket(smtpResponder());
  const transport = createSmtpTransport(configWith({ connect: async () => socket }));

  const result = await transport.sendMail({
    from: FROM,
    to: TO,
    subject: "Pedido PX-000123: ñandú listo",
    text: TEXT,
    html: HTML,
    replyTo: REPLY_TO,
  });

  const raw = sentMessage(socket);
  assert.ok(
    socket.writes.includes("MAIL FROM:<pedidos@playnexstore.com>\r\n"),
    "el sobre usa la dirección, no el display name",
  );
  const { body, boundary } = bodyAndBoundary(raw);
  assert.match(boundary, /^pnx_[0-9a-f]{32}$/, "boundary pnx_<32hex>");
  assert.ok(body.includes(`--${boundary}--`), "el boundary cierra");
  assert.equal(parsePart(body, boundary, 'text/plain; charset="utf-8"'), TEXT);
  assert.equal(parsePart(body, boundary, 'text/html; charset="utf-8"'), HTML);

  for (const line of headerLines(raw)) {
    assert.ok(Buffer.byteLength(line, "utf8") <= 998, "header bajo el límite SMTP");
  }
  for (const line of body.split("\r\n")) {
    if (/^[A-Za-z0-9+/=]+$/.test(line) && line.length > 0) {
      assert.ok(line.length <= 76, `línea base64 de ${line.length} columnas`);
    }
  }
  const dataBody = body.endsWith("\r\n.\r\n") ? body.slice(0, -5) : body;
  assert.ok(
    !dataBody.split("\r\n").some((line) => line.startsWith(".")),
    "base64 nunca produce una línea que empiece con punto",
  );
  assert.ok(result.messageId?.startsWith("<"), "devuelve el Message-ID generado");
});

test("AC-EM-20: orden de headers, Subject RFC 2047 y From con display name", async () => {
  const socket = new FakeSmtpSocket(smtpResponder());
  const transport = createSmtpTransport(configWith({ connect: async () => socket }));

  const result = await transport.sendMail({
    from: FROM,
    to: TO,
    subject: "Pedido PX-000123: ñandú listo",
    text: TEXT,
    html: HTML,
    replyTo: REPLY_TO,
  });
  const raw = sentMessage(socket);

  const names = headerLines(raw).map((line) => line.slice(0, line.indexOf(":")));
  assert.deepEqual(names, [
    "From",
    "To",
    "Reply-To",
    "Subject",
    "Date",
    "Message-ID",
    "MIME-Version",
    "Content-Type",
  ]);

  const from = headerValue(raw, "From");
  assert.ok(from);
  const fromMatch = /^(=\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=) <pedidos@playnexstore\.com>$/.exec(from);
  assert.ok(fromMatch, `From con display name RFC 2047: ${from}`);
  assert.equal(
    decodeRfc2047(fromMatch[1]),
    "PlayNexStore Atención al Cliente",
    "el nombre se decodifica",
  );

  const subject = headerValue(raw, "Subject");
  assert.ok(subject);
  assert.equal(
    decodeRfc2047(subject),
    "Pedido PX-000123: ñandú listo",
    "el asunto con acentos se decodifica",
  );
  assert.equal(headerValue(raw, "Reply-To"), REPLY_TO);
  assert.equal(headerValue(raw, "To"), TO);

  const date = headerValue(raw, "Date");
  assert.ok(date);
  assert.ok(!Number.isNaN(Date.parse(date)), `Date parseable: ${date}`);

  const messageId = headerValue(raw, "Message-ID");
  assert.ok(messageId);
  assert.match(messageId, /^<[0-9a-f-]{36}@playnexstore\.com>$/);
  assert.equal(result.messageId, messageId, "el id devuelto es el del header");
});

test("AC-EM-20: EHLO del SMTP_HELO en ambas fases y nunca localhost", async () => {
  const plain = new FakeSmtpSocket(smtpResponder());
  const secure = new FakeSmtpSocket(smtpResponder(), { greet: false });
  const transport = createSmtpTransport(
    configWith(
      { connect: async () => plain, upgrade: async () => secure },
      { secure: false, port: 587 },
    ),
  );

  await transport.sendMail({
    from: FROM,
    to: TO,
    subject: "Hola",
    text: TEXT,
    html: HTML,
  });

  assert.equal(plain.writes[0], "EHLO mail.playnexstore.com\r\n");
  assert.ok(plain.writes.includes("STARTTLS\r\n"));
  assert.equal(secure.writes[0], "EHLO mail.playnexstore.com\r\n");
  assert.ok(
    !plain.writes.some((command) => command.includes("EHLO localhost")),
    "sin EHLO localhost",
  );
  assert.ok(
    !secure.writes.some((command) => command.includes("EHLO localhost")),
    "sin EHLO localhost tras STARTTLS",
  );
});

test("compatibilidad: sin html el mensaje es text/plain 8bit con dot-stuffing", async () => {
  const socket = new FakeSmtpSocket(smtpResponder());
  const transport = createSmtpTransport(configWith({ connect: async () => socket }));

  const result = await transport.sendMail({
    from: FROM,
    to: TO,
    subject: "Sin html",
    text: "Hola\n.oculto",
  });
  const raw = sentMessage(socket);

  assert.equal(headerValue(raw, "Content-Type"), 'text/plain; charset="utf-8"');
  assert.equal(headerValue(raw, "Content-Transfer-Encoding"), "8bit");
  assert.ok(!raw.includes("multipart/alternative"), "una sola parte");
  assert.ok(raw.includes("\r\n..oculto"), "dot-stuffing activo");
  assert.match(result.messageId ?? "", /^<[0-9a-f-]{36}@playnexstore\.com>$/);
});

test("un header vacío tras sanitizar es un error (no se envía un correo mutilado)", async () => {
  const socket = new FakeSmtpSocket(smtpResponder());
  const transport = createSmtpTransport(configWith({ connect: async () => socket }));

  await assert.rejects(
    transport.sendMail({ from: "  \r\n ", to: TO, subject: "Hola", text: TEXT }),
    /From vacío/,
  );
  assert.equal(socket.writes.length, 0, "no abre el diálogo SMTP con un From inválido");
});
