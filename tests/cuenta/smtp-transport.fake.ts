import { EventEmitter } from "node:events";
import type { SmtpSocket } from "../../src/features/cuenta/lib/smtp-transport.ts";

/**
 * Servidor SMTP falso en memoria: captura el diálogo que escribe el transporte
 * y responde como un servidor real, sin abrir red. Se usa con los `hooks` del
 * transporte (`connect`/`upgrade`) para fijar el comportamiento en tests.
 */

export type FakeSmtpCommand = (command: string) => string | null;

export type FakeSmtpOptions = {
  /** El saludo `220` del servidor solo existe al abrir la conexión, no tras STARTTLS. */
  greet?: boolean;
};

export class FakeSmtpSocket extends EventEmitter implements SmtpSocket {
  readonly writes: string[] = [];
  readonly dataLines: string[] = [];
  destroyed = false;
  private readonly respond: FakeSmtpCommand;
  private inData = false;

  constructor(respond: FakeSmtpCommand, options: FakeSmtpOptions = {}) {
    super();
    this.respond = respond;
    if (options.greet !== false) {
      // El saludo no se emite al construir: se espera a que el transporte
      // enganche su lector (`data`), como haría un `220` llegando por la red.
      let greeted = false;
      this.on("newListener", (event) => {
        if (event !== "data" || greeted) return;
        greeted = true;
        queueMicrotask(() => {
          if (!this.destroyed) {
            this.emit("data", Buffer.from("220 smtp.test.local ESMTP\r\n"));
          }
        });
      });
    }
  }

  write(data: string): boolean {
    this.writes.push(data);
    for (const line of data.split("\r\n")) {
      if (line.length === 0) continue;
      if (this.inData) {
        if (line === ".") {
          this.inData = false;
          this.reply(this.respond("."));
        } else {
          this.dataLines.push(line);
        }
        continue;
      }
      const response = this.respond(line);
      if (line === "DATA") this.inData = true;
      this.reply(response);
    }
    return true;
  }

  setTimeout(): this {
    return this;
  }

  destroy(): this {
    this.destroyed = true;
    return this;
  }

  /** Cuerpo DATA recibido, con el dot-stuffing ya revertido. */
  receivedData(): string {
    return this.dataLines
      .map((line) => (line.startsWith("..") ? line.slice(1) : line))
      .join("\r\n");
  }

  private reply(response: string | null): void {
    if (response === null) return;
    queueMicrotask(() => this.emit("data", Buffer.from(response)));
  }
}

/** Respuestas deterministas de un servidor SMTP con AUTH LOGIN. */
export function smtpResponder(): FakeSmtpCommand {
  let authStep = 0;
  return (command: string): string | null => {
    if (command.startsWith("EHLO") || command.startsWith("HELO")) {
      return "250-smtp.test.local\r\n250-SIZE 35882577\r\n250 AUTH LOGIN PLAIN\r\n";
    }
    if (command === "STARTTLS") return "220 2.0.0 Ready to start TLS\r\n";
    if (command === "AUTH LOGIN") {
      authStep = 1;
      return "334 VXNlcm5hbWU6\r\n";
    }
    if (authStep === 1) {
      authStep = 2;
      return "334 UGFzc3dvcmQ6\r\n";
    }
    if (authStep === 2) {
      authStep = 0;
      return "235 2.7.0 Accepted\r\n";
    }
    if (command.startsWith("MAIL FROM:")) return "250 2.1.0 Ok\r\n";
    if (command.startsWith("RCPT TO:")) return "250 2.1.5 Ok\r\n";
    if (command === "DATA") return "354 End data with <CR><LF>.<CR><LF>\r\n";
    if (command === ".") return "250 2.0.0 Ok: queued as ABC123\r\n";
    if (command === "QUIT") return "221 2.0.0 Bye\r\n";
    return null;
  };
}
