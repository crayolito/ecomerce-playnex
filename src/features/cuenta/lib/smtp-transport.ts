import "server-only";
import { randomBytes, randomUUID } from "node:crypto";
import { connect as netConnect, type Socket } from "node:net";
import { connect as tlsConnect, type TLSSocket } from "node:tls";
import { readSmtpConfig } from "../../../lib/email/smtp-config";

/**
 * Transporte SMTP mínimo (sin SDK): Gmail sobre 465 (TLS implícito) o 587
 * (STARTTLS). Solo lo que el puerto `TransactionalEmail` necesita — MAIL,
 * RCPT, DATA — y errores como excepción para que el adapter los clasifique.
 */
/**
 * Superficie mínima del socket que usa el transporte. `net.Socket` y
 * `tls.TLSSocket` la cumplen: solo existe para poder inyectar un socket en
 * memoria en los tests, sin abrir red real.
 */
export type SmtpSocketEventValue = Buffer | Error;

export type SmtpSocket = {
  write(data: string): boolean;
  on(event: string, listener: (value: SmtpSocketEventValue) => void): unknown;
  once(event: string, listener: (value: SmtpSocketEventValue) => void): unknown;
  off(event: string, listener: (value: SmtpSocketEventValue) => void): unknown;
  destroy(): void;
  setTimeout(timeoutMs: number, callback: () => void): unknown;
};

/** **Solo para tests**: reemplaza la conexión de red y el upgrade a TLS. */
export type SmtpConnectionHooks = {
  connect?: (config: SmtpTransportConfig, timeoutMs: number) => Promise<SmtpSocket>;
  upgrade?: (
    socket: SmtpSocket,
    config: SmtpTransportConfig,
    timeoutMs: number,
  ) => Promise<SmtpSocket>;
};

export type SmtpTransportConfig = {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  /** Nombre del saludo `EHLO`: `SMTP_HELO` o el dominio del remitente, nunca localhost. */
  helo: string;
  /** Dominio del `Message-ID` generado (`<uuid@dominio>`). */
  messageIdDomain: string;
  timeoutMs?: number;
  hooks?: SmtpConnectionHooks;
};

export type SmtpSendInput = {
  /** Ya formateado por el adapter: `"PlayNexStore <pedidos@dominio>"` o el email pelado. */
  from: string;
  to: string;
  subject: string;
  text: string;
  html?: string;
  replyTo?: string;
};

type LineReader = {
  next: () => Promise<string>;
  failure: () => Error | null;
};

type OpenedConnection = {
  connection: SmtpSocket;
  /** Socket real, solo cuando la conexión la abrió este módulo (STARTTLS). */
  native: Socket | TLSSocket | null;
};

const DEFAULT_TIMEOUT_MS = 15_000;
const CRLF = "\r\n";

function createLineReader(socket: SmtpSocket): LineReader {
  let buffer = "";
  const queue: string[] = [];
  let pending: ((line: string) => void) | null = null;
  let failure: Error | null = null;

  socket.on("data", (value: SmtpSocketEventValue) => {
    if (!(value instanceof Buffer)) return;
    buffer += value.toString("utf8");
    let index = buffer.indexOf("\n");
    while (index >= 0) {
      const line = buffer.slice(0, index).replace(/\r$/, "");
      buffer = buffer.slice(index + 1);
      if (pending) {
        const resolve = pending;
        pending = null;
        resolve(line);
      } else {
        queue.push(line);
      }
      index = buffer.indexOf("\n");
    }
  });

  socket.on("error", (value: SmtpSocketEventValue) => {
    const error = value instanceof Error ? value : new Error("SMTP: error de socket");
    failure = error;
    const resolve = pending;
    if (resolve) {
      pending = null;
      resolve("");
    }
  });

  return {
    next: () =>
      new Promise<string>((resolve, reject) => {
        if (failure) return reject(failure);
        const queued = queue.shift();
        if (queued !== undefined) return resolve(queued);
        pending = (line) => (failure ? reject(failure) : resolve(line));
      }),
    failure: () => failure,
  };
}

/** Lee una respuesta SMTP completa (soporta multilínea `250-...`). */
async function readReply(reader: LineReader): Promise<{ code: number; text: string }> {
  let code = 0;
  const lines: string[] = [];
  for (;;) {
    const line = await reader.next();
    const failure = reader.failure();
    if (failure) throw failure;
    if (line === "") throw new Error("SMTP: conexión cerrada por el servidor");
    const match = /^(\d{3})([ -])(.*)$/.exec(line);
    if (!match) throw new Error("SMTP: respuesta inválida");
    code = Number(match[1]);
    lines.push(match[3]);
    if (match[2] === " ") break;
  }
  return { code, text: lines.join(" ") };
}

async function expect(
  reader: LineReader,
  expected: number[],
  step: string,
): Promise<{ code: number; text: string }> {
  const reply = await readReply(reader);
  if (!expected.includes(reply.code)) {
    throw new Error(`SMTP ${step}: ${reply.code} ${reply.text}`);
  }
  return reply;
}

function writeCommand(socket: SmtpSocket, command: string): void {
  socket.write(`${command}${CRLF}`);
}

function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

/** Un header vacío después de sanitizar es un error de programación, no un correo válido. */
function requireHeaderValue(value: string, field: string): string {
  const clean = sanitizeHeaderValue(value);
  if (clean.length === 0) throw new Error(`SMTP: ${field} vacío`);
  return clean;
}

/** RFC 2047 solo si hay bytes no ASCII; el resto viaja literal. */
function encodeRfc2047(value: string): string {
  if (/^[\x20-\x7E]*$/.test(value)) return value;
  return `=?UTF-8?B?${Buffer.from(value, "utf8").toString("base64")}?=`;
}

/** Asunto en una sola línea (CR/LF colapsados) y RFC 2047 si tiene acentos. */
function encodeSubject(subject: string): string {
  return encodeRfc2047(sanitizeHeaderValue(subject));
}

/**
 * `"Nombre <email>"`: el display name se codifica RFC 2047 (una tilde ahí
 * rompería el header), la dirección viaja literal. Sin nombre, email pelado.
 */
function encodeMailbox(value: string): string {
  const clean = sanitizeHeaderValue(value);
  const match = /^(.*)<([^<>]+)>$/.exec(clean);
  if (!match) return encodeRfc2047(clean);
  const name = match[1].trim();
  const address = match[2].trim();
  if (address.length === 0) return encodeRfc2047(clean);
  return name.length > 0 ? `${encodeRfc2047(name)} <${address}>` : address;
}

/** Dirección para el sobre SMTP: `"Nombre <email>"` viaja como `email`. */
function envelopeAddress(value: string): string {
  const clean = sanitizeHeaderValue(value);
  const match = /<([^<>]+)>$/.exec(clean);
  return (match ? match[1] : clean).trim();
}

/** `EHLO` nunca `localhost`: si el nombre configurado no sirve, usa el dominio del correo. */
function heloName(config: SmtpTransportConfig): string {
  const candidates = [config.helo, config.messageIdDomain];
  for (const candidate of candidates) {
    const name = sanitizeHeaderValue(candidate);
    if (name.length > 0 && !/^(localhost|127\.0\.0\.1|\[?::1\]?)$/i.test(name)) {
      return name;
    }
  }
  return "playnexstore.com";
}

function dotStuff(text: string): string {
  return text
    .replace(/\r?\n/g, CRLF)
    .split(CRLF)
    .map((line) => (line.startsWith(".") ? `.${line}` : line))
    .join(CRLF);
}

/** Base64 a 76 columnas: ninguna línea empieza con `.`, así el dot-stuffing es idempotente. */
function base64Part(value: string): string {
  const encoded = Buffer.from(value, "utf8").toString("base64");
  const lines: string[] = [];
  for (let index = 0; index < encoded.length; index += 76) {
    lines.push(encoded.slice(index, index + 76));
  }
  return lines.join(CRLF);
}

function buildMultipart(boundary: string, text: string, html: string): string {
  return [
    `--${boundary}`,
    'Content-Type: text/plain; charset="utf-8"',
    "Content-Transfer-Encoding: base64",
    "",
    base64Part(text),
    `--${boundary}`,
    'Content-Type: text/html; charset="utf-8"',
    "Content-Transfer-Encoding: base64",
    "",
    base64Part(html),
    `--${boundary}--`,
  ].join(CRLF);
}

type BuiltMessage = { messageId: string; raw: string };

function buildMessage(
  config: SmtpTransportConfig,
  message: SmtpSendInput,
): BuiltMessage {
  const messageId = `<${randomUUID()}@${config.messageIdDomain}>`;
  const boundary = `pnx_${randomBytes(16).toString("hex")}`;
  const headers = [
    `From: ${encodeMailbox(requireHeaderValue(message.from, "From"))}`,
    `To: ${encodeMailbox(requireHeaderValue(message.to, "To"))}`,
    ...(message.replyTo
      ? [`Reply-To: ${encodeMailbox(requireHeaderValue(message.replyTo, "Reply-To"))}`]
      : []),
    `Subject: ${encodeSubject(requireHeaderValue(message.subject, "Subject"))}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: ${messageId}`,
    "MIME-Version: 1.0",
    ...(message.html
      ? [`Content-Type: multipart/alternative; boundary="${boundary}"`]
      : ['Content-Type: text/plain; charset="utf-8"', "Content-Transfer-Encoding: 8bit"]),
  ].join(CRLF);

  const body = message.html
    ? buildMultipart(boundary, message.text, message.html)
    : message.text;
  return {
    messageId,
    raw: `${headers}${CRLF}${CRLF}${dotStuff(body)}${CRLF}.${CRLF}`,
  };
}

function connectSocket(config: SmtpTransportConfig, timeoutMs: number): Promise<Socket | TLSSocket> {
  return new Promise((resolve, reject) => {
    const socket = config.secure
      ? tlsConnect({ host: config.host, port: config.port, servername: config.host })
      : netConnect({ host: config.host, port: config.port });
    const onError = (error: Error) => {
      socket.destroy();
      reject(error);
    };
    socket.once("error", onError);
    socket.setTimeout(timeoutMs, () => {
      socket.destroy();
      reject(new Error("SMTP: timeout"));
    });
    socket.once(config.secure ? "secureConnect" : "connect", () => {
      socket.off("error", onError);
      resolve(socket);
    });
  });
}

async function upgradeToTls(
  socket: Socket,
  config: SmtpTransportConfig,
  timeoutMs: number,
): Promise<TLSSocket> {
  return new Promise((resolve, reject) => {
    const secure = tlsConnect({ socket, servername: config.host });
    secure.setTimeout(timeoutMs, () => {
      secure.destroy();
      reject(new Error("SMTP: timeout en STARTTLS"));
    });
    secure.once("error", reject);
    secure.once("secureConnect", () => resolve(secure));
  });
}

async function openConnection(
  config: SmtpTransportConfig,
  timeoutMs: number,
): Promise<OpenedConnection> {
  if (config.hooks?.connect) {
    return { connection: await config.hooks.connect(config, timeoutMs), native: null };
  }
  const socket = await connectSocket(config, timeoutMs);
  return { connection: socket, native: socket };
}

async function upgradeConnection(
  opened: OpenedConnection,
  config: SmtpTransportConfig,
  timeoutMs: number,
): Promise<SmtpSocket> {
  if (config.hooks?.upgrade) {
    return config.hooks.upgrade(opened.connection, config, timeoutMs);
  }
  if (!opened.native) {
    throw new Error("SMTP: no hay socket nativo para STARTTLS");
  }
  return upgradeToTls(opened.native, config, timeoutMs);
}

async function sendMail(config: SmtpTransportConfig, message: SmtpSendInput): Promise<{ messageId?: string }> {
  // Los headers se validan antes de abrir el socket: un correo mutilado no se envía.
  requireHeaderValue(message.from, "From");
  requireHeaderValue(message.to, "To");
  requireHeaderValue(message.subject, "Subject");
  if (message.replyTo) requireHeaderValue(message.replyTo, "Reply-To");

  const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const opened = await openConnection(config, timeoutMs);
  let socket = opened.connection;
  let reader = createLineReader(socket);

  try {
    await expect(reader, [220], "saludo");

    writeCommand(socket, `EHLO ${heloName(config)}`);
    await expect(reader, [250], "EHLO");

    if (!config.secure) {
      writeCommand(socket, "STARTTLS");
      await expect(reader, [220], "STARTTLS");
      socket = await upgradeConnection(opened, config, timeoutMs);
      reader = createLineReader(socket);
      writeCommand(socket, `EHLO ${heloName(config)}`);
      await expect(reader, [250], "EHLO/TLS");
    }

    writeCommand(socket, "AUTH LOGIN");
    await expect(reader, [334], "AUTH LOGIN");
    writeCommand(socket, Buffer.from(config.user, "utf8").toString("base64"));
    await expect(reader, [334], "AUTH usuario");
    writeCommand(socket, Buffer.from(config.pass, "utf8").toString("base64"));
    await expect(reader, [235], "AUTH password");

    writeCommand(socket, `MAIL FROM:<${envelopeAddress(message.from)}>`);
    await expect(reader, [250], "MAIL FROM");
    writeCommand(socket, `RCPT TO:<${envelopeAddress(message.to)}>`);
    await expect(reader, [250, 251], "RCPT TO");
    writeCommand(socket, "DATA");
    await expect(reader, [354], "DATA");

    const built = buildMessage(config, message);
    socket.write(built.raw);
    await expect(reader, [250], "fin de DATA");

    writeCommand(socket, "QUIT");
    // AC-EM-20: el id que se propaga es el `Message-ID` propio, no el texto del `250`.
    return { messageId: built.messageId };
  } finally {
    socket.destroy();
  }
}

export function createSmtpTransport(config: SmtpTransportConfig): {
  sendMail: (input: SmtpSendInput) => Promise<{ messageId?: string }>;
} {
  return { sendMail: (input) => sendMail(config, input) };
}

/**
 * Transporte desde env (`SMTP_*`). Falta de configuración NO explota al
 * construir: el adapter devuelve `SMTP_CONFIG_MISSING` al enviar.
 */
export function createSmtpTransportFromEnv(env: NodeJS.ProcessEnv = process.env): {
  sendMail: (input: SmtpSendInput) => Promise<{ messageId?: string }>;
} {
  const runtime = readSmtpConfig(env);
  if (runtime) return createSmtpTransport(runtime);

  // Sin credenciales el adapter corta antes de enviar; el resto de los campos
  // existe solo para que el transporte se pueda construir como hoy.
  const port = Number(env.SMTP_PORT?.trim() || "465");
  const secureRaw = (env.SMTP_SECURE ?? "true").trim().toLowerCase();
  return createSmtpTransport({
    host: env.SMTP_HOST?.trim() || "",
    port: Number.isInteger(port) && port > 0 ? port : 465,
    secure: secureRaw === "true" || secureRaw === "1",
    user: env.SMTP_USER?.trim() || "",
    pass: env.SMTP_PASS?.trim() || "",
    helo: "playnexstore.com",
    messageIdDomain: "playnexstore.com",
  });
}
