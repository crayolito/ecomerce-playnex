import type { EmailEventId } from "./types";

/**
 * Plantillas por defecto (la fuente del “Restablecer a valores
 * predeterminados” y de la preview del Admin). Viven en código: sin seed, sin
 * backfill. Los textos parten del correo actual; no agregan promesas, plazos ni
 * links que el mensaje real no pueda cumplir.
 */

export type EmailDefault = { subject: string; bodyText: string };

export const EMAIL_DEFAULTS: Record<EmailEventId, EmailDefault> = {
  "cuenta.email_verify": {
    subject: "Verifica tu email",
    bodyText: [
      "Hola {{fullName}},",
      "",
      "Gracias por crear tu cuenta en PlayNexStore. Para activarla, confirma tu email con este enlace:",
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
      "Recibimos una solicitud para restablecer la contraseña de tu cuenta. Elige una nueva acá:",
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
      "Tu cuenta usa el inicio de sesión con Google. Entra con el botón de Google acá:",
      "",
      "{{loginUrl}}",
      "",
      "Si quieres crear una contraseña para esta cuenta, usa este enlace de un solo uso:",
      "",
      "{{createPasswordUrl}}",
      "",
      "El enlace expira en {{expiresInMinutes}} minutos.",
    ].join("\n"),
  },
  "cuenta.account_exists": {
    subject: "Ya tienes una cuenta",
    bodyText: [
      "Hola {{fullName}},",
      "",
      "Alguien intentó crear una cuenta con este email, pero ya tienes una en PlayNexStore. Puedes ingresar acá:",
      "",
      "{{loginUrl}}",
      "",
      "¿Olvidaste tu contraseña? La puedes restablecer acá:",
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
      "Si tienes dudas sobre el reembolso, responde este correo y te ayudamos.",
    ].join("\n"),
  },
  "pedido.manual_pendiente": {
    subject: "Pedido {{orderCode}}: ítems con entrega manual",
    bodyText: [
      "Hola {{fullName}},",
      "",
      "Registramos el pago del pedido {{orderCode}} por {{orderTotal}}. Algunos ítems se entregan de forma manual, así que nuestro equipo va a coordinar la entrega con vos.",
      "",
      "Abajo está el resumen del pedido.",
    ].join("\n"),
  },
  "pedido.automatico_listo": {
    subject: "Pedido {{orderCode}} listo",
    bodyText: [
      "Hola {{fullName}},",
      "",
      "Tu pedido {{orderCode}} por {{orderTotal}} ya está listo. Revisa abajo cómo se entrega cada ítem.",
      "",
      "Gracias por comprar en PlayNexStore.",
    ].join("\n"),
  },
  "seguridad.payment_config_changed": {
    subject: "Aviso de seguridad: configuración de pagos actualizada",
    bodyText: [
      "Hola,",
      "",
      "Se registró un cambio en la configuración de pagos de PlayNexStore.",
      "",
      "Método: {{methodLabel}}",
      "Tipo de configuración: {{entityKind}}",
      "Cambio: {{change}}",
      "Campo afectado: {{fieldLabel}} {{maskedHint}}",
      "Versión del QR: {{version}} {{sha256Short}}",
      "Actor: {{actorLabel}}",
      "Fecha: {{at}}",
      "Referencia: {{correlationId}}",
      "",
      "Este aviso no incluye valores completos de credenciales ni secretos.",
      "Si no reconoces este cambio, revisa los accesos de administradores cuanto antes.",
      "",
      "Más información: {{supportUrl}}",
    ].join("\n"),
  },
};

export function defaultTemplateFor(id: EmailEventId): EmailDefault {
  return EMAIL_DEFAULTS[id];
}
