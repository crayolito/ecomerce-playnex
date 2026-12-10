import "server-only";
import {
  createGmailSmtpEmailAdapter,
  type TransactionalEmailPort,
} from "../../checkout/lib/email/transactional-email";
import { createSmtpTransportFromEnv } from "./smtp-transport";

/**
 * Composición del ÚNICO puerto de correo (`TransactionalEmail` de Checkout) con
 * el adapter Gmail SMTP. Cuenta no define un segundo puerto ni un SDK: solo
 * inyecta el transporte que el adapter declara.
 */
let cached: TransactionalEmailPort | null = null;

export function getTransactionalEmailPort(
  env: NodeJS.ProcessEnv = process.env,
): TransactionalEmailPort {
  if (!cached) {
    cached = createGmailSmtpEmailAdapter({
      env,
      transport: createSmtpTransportFromEnv(env),
    });
  }
  return cached;
}

export function __resetEmailPortForTests(): void {
  cached = null;
}
