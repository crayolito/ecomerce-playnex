import "server-only";
import { connect as netConnect, type Socket } from "node:net";
import { connect as tlsConnect, type TLSSocket } from "node:tls";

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
  timeoutMs?: number;
  hooks?: SmtpConnectionHooks;
};

export type SmtpSendInput = {
  from: string;
  to: string;
  subject: string;
  text: string;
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

function encodeSubject(subject: string): string {
  const clean = sanitizeHeaderValue(subject);
  // RFC 2047 solo si hay bytes no ASCII; el resto viaja literal.
  if (/^[\x20-\x7E]*$/.test(clean)) return clean;
  return `=?UTF-8?B?${Buffer.from(clean, "utf8").toString("base64")}?=`;
}

function dotStuff(text: string): string {
  return text
    .replace(/\r?\n/g, CRLF)
    .split(CRLF)
    .map((line) => (line.startsWith(".") ? `.${line}` : line))
    .join(CRLF);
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
  const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const opened = await openConnection(config, timeoutMs);
  let socket = opened.connection;
  let reader = createLineReader(socket);

  try {
    await expect(reader, [220], "saludo");

    writeCommand(socket, "EHLO localhost");
    await expect(reader, [250], "EHLO");

    if (!config.secure) {
      writeCommand(socket, "STARTTLS");
      await expect(reader, [220], "STARTTLS");
      socket = await upgradeConnection(opened, config, timeoutMs);
      reader = createLineReader(socket);
      writeCommand(socket, "EHLO localhost");
      await expect(reader, [250], "EHLO/TLS");
    }

    writeCommand(socket, "AUTH LOGIN");
    await expect(reader, [334], "AUTH LOGIN");
    writeCommand(socket, Buffer.from(config.user, "utf8").toString("base64"));
    await expect(reader, [334], "AUTH usuario");
    writeCommand(socket, Buffer.from(config.pass, "utf8").toString("base64"));
    await expect(reader, [235], "AUTH password");

    writeCommand(socket, `MAIL FROM:<${sanitizeHeaderValue(message.from)}>`);
    await expect(reader, [250], "MAIL FROM");
    writeCommand(socket, `RCPT TO:<${sanitizeHeaderValue(message.to)}>`);
    await expect(reader, [250, 251], "RCPT TO");
    writeCommand(socket, "DATA");
    await expect(reader, [354], "DATA");

    const headers = [
      `From: ${sanitizeHeaderValue(message.from)}`,
      `To: ${sanitizeHeaderValue(message.to)}`,
      `Subject: ${encodeSubject(message.subject)}`,
      "MIME-Version: 1.0",
      'Content-Type: text/plain; charset="utf-8"',
      "Content-Transfer-Encoding: 8bit",
    ].join(CRLF);
    socket.write(`${headers}${CRLF}${CRLF}${dotStuff(message.text)}${CRLF}.${CRLF}`);
    const accepted = await expect(reader, [250], "fin de DATA");

    writeCommand(socket, "QUIT");
    return { messageId: accepted.text || undefined };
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
  const port = Number(env.SMTP_PORT?.trim() || "465");
  const secureRaw = (env.SMTP_SECURE ?? "true").trim().toLowerCase();
  return createSmtpTransport({
    host: env.SMTP_HOST?.trim() || "",
    port: Number.isInteger(port) && port > 0 ? port : 465,
    secure: secureRaw === "true" || secureRaw === "1",
    user: env.SMTP_USER?.trim() || "",
    pass: env.SMTP_PASS?.trim() || "",
  });
}
