import type { EmailEventId } from "./types";

/**
 * Plantillas por defecto (la fuente del “Restablecer a valores
 * predeterminados” y de la preview del Admin). Viven en código: sin seed, sin
 * backfill. Los textos parten del correo actual; no agregan promesas, plazos ni
 * links que el mensaje real no pueda cumplir.
 */

export type EmailDefault = { subject: string; bodyText: string };

const DEFAULTS: Partial<Record<EmailEventId, EmailDefault>> = {
  "cuenta.email_verify": {
    subject: "Verificá tu email",
    bodyText: [
      "Hola {{fullName}},",
      "",
      "Gracias por crear tu cuenta en PlayNexStore. Para activarla, confirmá tu email con este enlace:",
      "",
      "{{verifyUrl}}",
      "",
      "El enlace expira en {{expiresInHours}} horas. Si no creaste esta cuenta, ignorá este correo.",
    ].join("\n"),
  },
  "cuenta.password_reset": {
    subject: "Restablecer contraseña",
    bodyText: [
      "Hola {{fullName}},",
      "",
      "Recibimos una solicitud para restablecer la contraseña de tu cuenta. Elegí una nueva acá:",
      "",
      "{{resetUrl}}",
      "",
      "El enlace expira en {{expiresInMinutes}} minutos. Si no lo pediste, ignorá este correo: tu contraseña actual sigue funcionando.",
    ].join("\n"),
  },
  "cuenta.google_only": {
    subject: "Tu cuenta usa Google",
    bodyText: [
      "Hola {{fullName}},",
      "",
      "Tu cuenta usa el inicio de sesión con Google. Entrá con el botón de Google acá:",
      "",
      "{{loginUrl}}",
      "",
      "Si querés crear una contraseña para esta cuenta, usá este enlace de un solo uso:",
      "",
      "{{createPasswordUrl}}",
      "",
      "El enlace expira en {{expiresInMinutes}} minutos.",
    ].join("\n"),
  },
  "cuenta.account_exists": {
    subject: "Ya tenés una cuenta",
    bodyText: [
      "Hola {{fullName}},",
      "",
      "Alguien intentó crear una cuenta con este email, pero ya tenés una en PlayNexStore. Podés ingresar acá:",
      "",
      "{{loginUrl}}",
      "",
      "¿Olvidaste tu contraseña? La podés restablecer acá:",
      "",
      "{{forgotUrl}}",
    ].join("\n"),
  },
  "pagos.refund_state": {
    subject: "Actualización de tu reembolso",
    bodyText: [
      "Hola,",
      "",
      "Tu solicitud de reembolso cambió de estado: {{status}}.",
      "",
      "Si tenés dudas sobre el reembolso, respondé este correo y te ayudamos.",
    ].join("\n"),
  },
};

export function defaultTemplateFor(id: EmailEventId): EmailDefault {
  const template = DEFAULTS[id];
  if (!template) {
    throw new Error(`Sin plantilla por defecto para el evento ${id}`);
  }
  return template;
}
