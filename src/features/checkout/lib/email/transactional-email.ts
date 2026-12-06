import "server-only";

export type TransactionalEmailMessage =
  | {
      template: "cuenta.email_verify";
      to: string;
      variables: {
        fullName: string;
        verifyUrl: string;
        expiresInHours: number;
      };
    }
  | {
      template: "cuenta.password_reset";
      to: string;
      variables: {
        fullName: string;
        resetUrl: string;
        expiresInMinutes: number;
      };
    }
  | {
      template: "cuenta.account_exists";
      to: string;
      variables: {
        fullName: string;
        loginUrl: string;
        forgotUrl: string;
      };
    };

export type SendResult =
  | { ok: true; providerMessageId: string | null }
  | { ok: false; code: string; retryable: boolean };

export type TransactionalEmailPort = {
  send(
    message: TransactionalEmailMessage & {
      correlationId: string;
      idempotencyKey: string;
    },
  ): Promise<SendResult>;
};

/**
 * Adaptador Gmail SMTP (nodemailer-free): usa fetch no; usa `node:net`/`tls` sería demasiado.
 * Implementación mínima con `smtp` vía dynamic import de undici no — usamos spawn-free
 * API basada en variables SMTP_* y un transport inyectable para tests.
 */
export type SmtpTransport = {
  sendMail(input: {
    from: string;
    to: string;
    subject: string;
    text: string;
  }): Promise<{ messageId?: string }>;
};

export function createGmailSmtpEmailAdapter(opts: {
  env?: NodeJS.ProcessEnv;
  transport: SmtpTransport;
}): TransactionalEmailPort {
  const env = opts.env ?? process.env;
  return {
    async send(message) {
      const host = env.SMTP_HOST?.trim();
      const user = env.SMTP_USER?.trim();
      const pass = env.SMTP_PASS?.trim();
      if (!host || !user || !pass) {
        return { ok: false, code: "SMTP_CONFIG_MISSING", retryable: false };
      }
      const from = user;
      const subject = subjectFor(message.template);
      const text = renderText(message);
      try {
        const out = await opts.transport.sendMail({
          from,
          to: message.to,
          subject,
          text,
        });
        return { ok: true, providerMessageId: out.messageId ?? null };
      } catch {
        return { ok: false, code: "SMTP_SEND_FAILED", retryable: true };
      }
    },
  };
}

function subjectFor(template: TransactionalEmailMessage["template"]): string {
  switch (template) {
    case "cuenta.email_verify":
      return "Verificá tu email";
    case "cuenta.password_reset":
      return "Restablecer contraseña";
    case "cuenta.account_exists":
      return "Ya tenés una cuenta";
    default:
      return "PlayNexStore";
  }
}

function renderText(message: TransactionalEmailMessage): string {
  // No loguear variables (pueden contener tokens). Solo armar el cuerpo.
  switch (message.template) {
    case "cuenta.email_verify":
      return `Hola ${message.variables.fullName},\n\nVerificá: ${message.variables.verifyUrl}\nExpira en ${message.variables.expiresInHours}h.`;
    case "cuenta.password_reset":
      return `Hola ${message.variables.fullName},\n\nReset: ${message.variables.resetUrl}\nExpira en ${message.variables.expiresInMinutes} min.`;
    case "cuenta.account_exists":
      return `Hola ${message.variables.fullName},\n\nLogin: ${message.variables.loginUrl}\nOlvidé: ${message.variables.forgotUrl}`;
    default:
      return "";
  }
}
