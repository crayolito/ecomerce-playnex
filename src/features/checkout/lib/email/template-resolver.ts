import "server-only";

import type { Queryable } from "../../../../lib/db/queryable";
import type { EmailEventId } from "../../../../lib/email/types";
import {
  readEffectiveTemplate,
  type EffectiveEmailTemplate,
} from "../../../../lib/email/template-store";

/**
 * Resolución de la plantilla efectiva de un evento: fila activa en
 * `email_templates` o el default de código (`template-store`). El adaptador de
 * correo la usa antes de renderizar; sin base disponible el pool llega desde el
 * composition root, nunca desde acá.
 */

export type TemplateResolver = (id: EmailEventId) => Promise<EffectiveEmailTemplate>;

export function createTemplateResolver(db: Queryable): TemplateResolver {
  return (id) => readEffectiveTemplate(db, id);
}
