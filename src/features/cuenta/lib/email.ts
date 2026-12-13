import "server-only";
import {
  createGmailSmtpEmailAdapter,
  type TransactionalEmailPort,
} from "../../checkout/lib/email/transactional-email";
import { createTemplateResolver } from "../../checkout/lib/email/template-resolver";
import { getPool } from "../../../lib/db/pool";
import type { Queryable } from "../../../lib/db/queryable";
import { renderEmail } from "../../../lib/email/render";
import { createSmtpTransportFromEnv } from "./smtp-transport";

/**
 * Composición del ÚNICO puerto de correo (`TransactionalEmail` de Checkout) con
 * el adapter Gmail SMTP. Cuenta no define un segundo puerto ni un SDK: solo
 * inyecta el transporte, el resolver de plantillas y el renderer.
 */
let cached: TransactionalEmailPort | null = null;

export function getTransactionalEmailPort(
  env: NodeJS.ProcessEnv = process.env,
  db: Queryable = getPool(),
): TransactionalEmailPort {
  if (!cached) {
    cached = createGmailSmtpEmailAdapter({
      env,
      transport: createSmtpTransportFromEnv(env),
      resolveTemplate: createTemplateResolver(db),
      renderEmail,
    });
  }
  return cached;
}

export function __resetEmailPortForTests(): void {
  cached = null;
}
