import { renderEmail } from "../../../lib/email/render";
import { sampleOrderSystemBlock, sampleVariablesFor } from "../../../lib/email/samples";
import type {
  EmailEventId,
  RenderResult,
  TemplateErrorCode,
  TemplateValidationError,
} from "../../../lib/email/types";

/**
 * Preview isomorfa del Admin (AC-EM-12): el MISMO `renderEmail` del servidor,
 * con variables de muestra deterministas y sin llamar a la API. Vive fuera del
 * componente cliente para poder testear la regla "si el render falla no hay
 * `srcDoc`" sin un DOM.
 *
 * El `appUrl` lo pasa el server (nunca se inventa en el navegador) y el año se
 * calcula una sola vez por render para que SSR y cliente coincidan.
 */
export function buildTemplatePreview(input: {
  eventId: EmailEventId;
  subject: string;
  bodyText: string;
  appUrl: string;
  year: number;
}): RenderResult {
  return renderEmail({
    eventId: input.eventId,
    subject: input.subject,
    bodyText: input.bodyText,
    variables: sampleVariablesFor(input.eventId),
    // El renderer lo ignora en eventos sin bloque de pedido.
    system: sampleOrderSystemBlock(),
    context: {
      appUrl: input.appUrl,
      storeName: "PlayNexStore",
      supportEmail: null,
      supportUrl: `${input.appUrl}/soporte`,
      year: input.year,
    },
  });
}

const TEMPLATE_ERROR_LABELS: Record<TemplateErrorCode, string> = {
  EMPTY_TEMPLATE: "El cuerpo no puede estar vacío.",
  TEMPLATE_TOO_LONG: "El cuerpo supera los 20 000 caracteres.",
  UNKNOWN_VARIABLE: "La variable no está permitida en este evento.",
  MISSING_VARIABLE: "Falta el valor de muestra de la variable.",
  MISSING_REQUIRED_IN_BODY: "La variable es obligatoria en el cuerpo de este evento.",
  VALUE_TOO_LONG: "El valor de muestra de la variable es demasiado largo.",
  INVALID_VALUE: "El valor de muestra de la variable no es válido.",
  INVALID_URL: "El enlace de la variable no es una URL válida.",
  SUBJECT_INVALID: "El asunto está vacío, tiene saltos de línea o supera los 200 caracteres.",
};

/** Mensaje estable para la UI; el código del renderer es la fuente, no una copia. */
export function templateErrorMessage(error: TemplateValidationError): string {
  const base = TEMPLATE_ERROR_LABELS[error.code];
  return error.variable === undefined ? base : `${base} ({{${error.variable}}})`;
}
