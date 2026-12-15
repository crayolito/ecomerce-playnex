import "server-only";

import { getAppUrl } from "../../../../lib/email/app-url";
import { readSmtpConfig } from "../../../../lib/email/smtp-config";
import type { EffectiveEmailTemplate } from "../../../../lib/email/template-store";
import type {
  EmailEventId,
  EmailVariables,
  OrderEmailSystemBlock,
  RenderInput,
  RenderResult,
} from "../../../../lib/email/types";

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
    }
  /** Variables del correo de pedido: las del allowlist del evento, sin IDs internos. */
  | {
      template: "pedido.manual_pendiente" | "pedido.automatico_listo";
      to: string;
      variables: OrderEmailVariables;
      system: OrderEmailSystemBlock;
    }
  /** Aviso de seguridad por cambios de configuración de pagos (sin secretos). */
  | {
      template: "seguridad.payment_config_changed";
      to: string;
      variables: {
        methodLabel: string;
        entityKind: "credential" | "qr";
        fieldLabel: string;
        version: string;
        change: string;
        maskedHint: string;
        sha256Short: string;
        actorLabel: string;
        at: string;
        correlationId: string;
        supportUrl: string;
      };
    };

export type OrderEmailVariables = {
  fullName: string;
  orderCode: string;
  orderTotal: string;
  orderUrl: string;
  supportUrl: string;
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
 * Contrato mínimo del transporte SMTP que consumen Cuenta/Pagos: el adapter
 * arma el mensaje ya renderizado y el transporte solo lo entrega.
 */
export type SmtpTransport = {
  sendMail(input: {
    from: string;
    to: string;
    subject: string;
    text: string;
    html?: string;
    replyTo?: string;
  }): Promise<{ messageId?: string }>;
};

/** Variables del renderer: solo las del allowlist del evento, nunca el objeto DB. */
function variablesFor(message: TransactionalEmailMessage): EmailVariables {
  switch (message.template) {
    case "cuenta.email_verify":
      return {
        fullName: message.variables.fullName,
        verifyUrl: message.variables.verifyUrl,
        expiresInHours: String(message.variables.expiresInHours),
      };
    case "cuenta.password_reset":
      return {
        fullName: message.variables.fullName,
        resetUrl: message.variables.resetUrl,
        expiresInMinutes: String(message.variables.expiresInMinutes),
      };
    case "cuenta.google_only":
      return {
        fullName: message.variables.fullName,
        loginUrl: message.variables.loginUrl,
        createPasswordUrl: message.variables.createPasswordUrl,
        expiresInMinutes: String(message.variables.expiresInMinutes),
      };
    case "cuenta.account_exists":
      return {
        fullName: message.variables.fullName,
        loginUrl: message.variables.loginUrl,
        forgotUrl: message.variables.forgotUrl,
      };
    case "pagos.refund_state": {
      const variables: Record<string, string> = {
        status: message.variables.status,
      };
      if (message.variables.orderCode) {
        variables.orderCode = message.variables.orderCode;
      }
      return variables;
    }
    case "pedido.manual_pendiente":
    case "pedido.automatico_listo":
      return { ...message.variables };
    case "seguridad.payment_config_changed":
      return { ...message.variables };
  }
}

/**
 * Contexto de presentación del correo: marca, links absolutos y año dinámico.
 * `supportEmail` queda en `null`: el remitente de soporte de `store_settings` lo
 * resuelve el worker del pedido, no el adaptador (que no lee la DB).
 */
function contextFor(env: NodeJS.ProcessEnv): RenderInput["context"] {
  const appUrl = getAppUrl(env);
  return {
    appUrl,
    storeName: "PlayNexStore",
    supportEmail: null,
    supportUrl: `${appUrl}/soporte`,
    year: new Date().getFullYear(),
  };
}

export function createGmailSmtpEmailAdapter(opts: {
  env?: NodeJS.ProcessEnv;
  transport: SmtpTransport;
  resolveTemplate: (id: EmailEventId) => Promise<EffectiveEmailTemplate>;
  renderEmail: (input: RenderInput) => RenderResult;
}): TransactionalEmailPort {
  const env = opts.env ?? process.env;
  return {
    async send(message) {
      const config = readSmtpConfig(env);
      if (!config) {
        return { ok: false, code: "SMTP_CONFIG_MISSING", retryable: false };
      }

      let template: EffectiveEmailTemplate;
      try {
        template = await opts.resolveTemplate(message.template);
      } catch {
        // Fallo transitorio de la DB: el worker puede reintentar.
        return { ok: false, code: "SMTP_SEND_FAILED", retryable: true };
      }

      const rendered = opts.renderEmail({
        eventId: message.template,
        subject: template.subject,
        bodyText: template.bodyText,
        variables: variablesFor(message),
        ...(message.template === "pedido.manual_pendiente" ||
        message.template === "pedido.automatico_listo"
          ? { system: message.system }
          : {}),
        context: contextFor(env),
      });
      if (!rendered.ok) {
        // Plantilla publicada que no renderiza: dato corrupto, no reintentable.
        return { ok: false, code: "TEMPLATE_INVALID", retryable: false };
      }

      const from =
        config.fromName.length > 0 ? `${config.fromName} <${config.from}>` : config.from;
      try {
        const out = await opts.transport.sendMail({
          from,
          to: message.to,
          subject: rendered.subject,
          text: rendered.text,
          html: rendered.html,
          ...(config.replyTo ? { replyTo: config.replyTo } : {}),
        });
        return { ok: true, providerMessageId: out.messageId ?? null };
      } catch {
        return { ok: false, code: "SMTP_SEND_FAILED", retryable: true };
      }
    },
  };
}
