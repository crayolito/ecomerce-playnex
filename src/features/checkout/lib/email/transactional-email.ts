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
      /** Cuenta solo-Google (AC-REC-2/D-G2): informa el método y ofrece crear contraseña. */
      template: "cuenta.google_only";
      to: string;
      variables: {
        fullName: string;
        loginUrl: string;
        createPasswordUrl: string;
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
    }
  /**
   * Estado del reembolso (AC-RE-2). Texto simple: el estado traducido y, si el
   * consumidor lo resolvió, el código público del pedido. Nunca motivo interno
   * de rechazo, montos internos, tokens ni datos de otro usuario.
   */
  | {
      template: "pagos.refund_state";
      to: string;
      variables: {
        status: "solicitado" | "aprobado" | "completado" | "rechazado";
        orderCode?: string | null;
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
    case "cuenta.google_only":
      return "Tu cuenta usa Google";
    case "cuenta.account_exists":
      return "Ya tenés una cuenta";
    case "pagos.refund_state":
      return "Actualización de tu reembolso";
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
    case "cuenta.google_only":
      return `Hola ${message.variables.fullName},\n\nTu cuenta usa Google. Entrá con el botón de Google: ${message.variables.loginUrl}\n\nSi querés crear una contraseña, usá este enlace de un solo uso: ${message.variables.createPasswordUrl}\nExpira en ${message.variables.expiresInMinutes} min.`;
    case "cuenta.account_exists":
      return `Hola ${message.variables.fullName},\n\nLogin: ${message.variables.loginUrl}\nOlvidé: ${message.variables.forgotUrl}`;
    case "pagos.refund_state": {
      const line = `Estado de tu solicitud de reembolso: ${message.variables.status}.`;
      return message.variables.orderCode
        ? `${line}\nPedido: ${message.variables.orderCode}`
        : line;
    }
    default:
      return "";
  }
}
