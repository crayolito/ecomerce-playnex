import { emailBrand } from "./brand";
import { eventSpec } from "./events";
import {
  assertHttpUrl,
  escapeHtml,
  replaceTemplateTokens,
  sanitizeTextValue,
  scanTemplateTokens,
  validateBody,
  validateSubject,
} from "./validate";
import type {
  EmailEventSpec,
  EmailVariableKind,
  EmailVariables,
  OrderEmailSystemBlock,
  RenderInput,
  RenderResult,
  TemplateErrorCode,
} from "./types";

/**
 * Renderer isomorfo del correo: recibe asunto + cuerpo editable (texto plano con
 * `{{variable}}`) y devuelve asunto interpolado, HTML con shell y texto plano.
 * Nunca devuelve partes parciales cuando hay error.
 */

type ValueResolution =
  | { ok: true; values: Map<string, string> }
  | { ok: false; code: TemplateErrorCode; variable?: string };

type TokenReplacer = (name: string, match: string) => string;

function resolveValues(
  spec: EmailEventSpec,
  usedTokens: readonly string[],
  variables: EmailVariables,
): ValueResolution {
  const used = new Set(usedTokens);
  const values = new Map<string, string>();

  for (const variable of spec.variables) {
    if (!used.has(variable.name)) continue;
    const raw: string | undefined = variables[variable.name];
    if (typeof raw !== "string") {
      return { ok: false, code: "MISSING_VARIABLE", variable: variable.name };
    }

    if (variable.kind === "url") {
      if (/\s/.test(raw)) {
        return { ok: false, code: "INVALID_VALUE", variable: variable.name };
      }
      // Stryker disable next-line MethodExpression: cualquier whitespace ya se rechazó arriba, así que trim() no puede cambiar el valor.
      const url = raw.trim();
      if (url.length > variable.maxLength) {
        return { ok: false, code: "VALUE_TOO_LONG", variable: variable.name };
      }
      if (!assertHttpUrl(url)) {
        return { ok: false, code: "INVALID_URL", variable: variable.name };
      }
      values.set(variable.name, url);
      continue;
    }

    const sanitized = sanitizeTextValue(raw, variable.maxLength);
    if (!sanitized.ok) {
      return { ok: false, code: sanitized.code, variable: variable.name };
    }
    values.set(variable.name, sanitized.value);
  }

  return { ok: true, values };
}

/** En HTML una variable `url` se vuelve un enlace; el resto, texto escapado. */
function htmlReplacer(
  values: Map<string, string>,
  kinds: Map<string, EmailVariableKind>,
): TokenReplacer {
  return (name, match) => {
    const value = values.get(name);
    // Stryker disable next-line ConditionalExpression: la allowlist ya validó los tokens y `resolveValues` cubrió todos los usados; la rama es defensiva e inalcanzable.
    if (value === undefined) return match;
    const escaped = escapeHtml(value);
    if (kinds.get(name) === "url") {
      return `<a href="${escaped}" rel="noopener noreferrer" style="color:${emailBrand.action};text-decoration:underline">${escaped}</a>`;
    }
    return escaped;
  };
}

function textReplacer(values: Map<string, string>): TokenReplacer {
  return (name, match) => values.get(name) ?? match;
}

function renderBodyHtml(bodyText: string, replace: TokenReplacer): string {
  return bodyText
    .split(/\n\s*\n/)
    .map((paragraph) => {
      const escaped = escapeHtml(paragraph).replace(/\n/g, "<br>");
      const content = replaceTemplateTokens(escaped, replace);
      return `<p style="margin:0 0 16px;font-size:15px;line-height:24px;color:${emailBrand.text}">${content}</p>`;
    })
    .join("");
}

function renderOrderBlockHtml(system: OrderEmailSystemBlock): string {
  const items = system.items
    .map(
      (item) => `
              <tr>
                <td style="padding:8px 0;border-top:1px solid ${emailBrand.border};font-size:14px;line-height:20px;color:${emailBrand.text}">
                  <strong>${escapeHtml(item.productTitle)}</strong><br>
                  <span style="font-size:12px;color:${emailBrand.muted}">${item.hideVariant ? "" : `${escapeHtml(item.variantName)} · `}×${item.quantity} · ${escapeHtml(item.statusLabel)} · ${escapeHtml(item.deliveryLabel)}</span>
                </td>
                <td align="right" style="padding:8px 0;border-top:1px solid ${emailBrand.border};font-size:14px;color:${emailBrand.text};white-space:nowrap">${escapeHtml(item.lineTotal)}</td>
              </tr>`,
    )
    .join("");

  const support = system.supportEmail
    ? `<a href="mailto:${escapeHtml(system.supportEmail)}" rel="noopener noreferrer" style="color:${emailBrand.action};text-decoration:underline">${escapeHtml(system.supportEmail)}</a> · <a href="${escapeHtml(system.supportUrl)}" rel="noopener noreferrer" style="color:${emailBrand.action};text-decoration:underline">Centro de ayuda</a>`
    : `<a href="${escapeHtml(system.supportUrl)}" rel="noopener noreferrer" style="color:${emailBrand.action};text-decoration:underline">Centro de ayuda</a>`;

  return `
            <div style="margin:0 0 24px;padding:16px;background:${emailBrand.pageBg};border:1px solid ${emailBrand.border};border-radius:8px">
              <p style="margin:0 0 4px;font-size:12px;letter-spacing:0.04em;text-transform:uppercase;color:${emailBrand.muted}">Resumen del pedido</p>
              <p style="margin:0 0 4px;font-size:14px;line-height:20px;color:${emailBrand.text}">Pedido <strong>${escapeHtml(system.orderCode)}</strong></p>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%">${items}
              </table>
              <p style="margin:12px 0 16px;font-size:14px;line-height:20px;color:${emailBrand.text}">Total: <strong>${escapeHtml(system.total)}</strong></p>
              <a href="${escapeHtml(system.orderUrl)}" rel="noopener noreferrer" style="display:inline-block;background:${emailBrand.action};color:${emailBrand.actionText};padding:12px 20px;border-radius:8px;font-size:14px;font-weight:600;text-decoration:none">Ver mi pedido</a>
              <p style="margin:16px 0 0;font-size:12px;line-height:18px;color:${emailBrand.muted}">Soporte: ${support}</p>
            </div>`;
}

function renderOrderBlockText(system: OrderEmailSystemBlock): string {
  const items = system.items.map(
    (item) =>
      `— ${item.productTitle}${item.hideVariant ? "" : ` — ${item.variantName}`} ×${item.quantity} — ${item.lineTotal} — ${item.statusLabel} — ${item.deliveryLabel}`,
  );
  const support = system.supportEmail
    ? `Soporte: ${system.supportUrl} (${system.supportEmail})`
    : `Soporte: ${system.supportUrl}`;
  return [
    "Resumen del pedido",
    `Pedido: ${system.orderCode}`,
    ...items,
    `Total: ${system.total}`,
    `Ver mi pedido: ${system.orderUrl}`,
    support,
  ].join("\n");
}

function renderFooterHtml(context: RenderInput["context"]): string {
  const support = context.supportEmail
    ? `<a href="mailto:${escapeHtml(context.supportEmail)}" rel="noopener noreferrer" style="color:${emailBrand.action};text-decoration:underline">${escapeHtml(context.supportEmail)}</a> · <a href="${escapeHtml(context.supportUrl)}" rel="noopener noreferrer" style="color:${emailBrand.action};text-decoration:underline">Centro de ayuda</a>`
    : `<a href="${escapeHtml(context.supportUrl)}" rel="noopener noreferrer" style="color:${emailBrand.action};text-decoration:underline">Centro de ayuda</a>`;

  return `
            <hr style="border:none;border-top:1px solid ${emailBrand.border};margin:28px 0 16px">
            <p style="margin:0 0 8px;font-size:13px;line-height:18px;font-weight:600;color:${emailBrand.text}">${escapeHtml(context.storeName)}</p>
            <p style="margin:0 0 8px;font-size:12px;line-height:18px;color:${emailBrand.muted}">Soporte: ${support}</p>
            <p style="margin:0 0 8px;font-size:12px;line-height:18px;color:${emailBrand.muted}">© ${context.year} ${escapeHtml(context.storeName)}</p>
            <p style="margin:0;font-size:12px;line-height:18px;color:${emailBrand.muted}">Recibes este correo porque hiciste una compra o una acción en PlaynexStore.</p>`;
}

function renderFooterText(context: RenderInput["context"]): string {
  const support = context.supportEmail
    ? `Soporte: ${context.supportUrl} (${context.supportEmail})`
    : `Soporte: ${context.supportUrl}`;
  return [
    context.storeName,
    support,
    `© ${context.year} ${context.storeName}`,
    "Recibes este correo porque hiciste una compra o una acción en PlaynexStore.",
  ].join("\n");
}

function buildHtmlDocument(params: {
  bodyHtml: string;
  orderHtml: string;
  footerHtml: string;
  context: RenderInput["context"];
}): string {
  const { context } = params;
  const logoUrl = `${context.appUrl.replace(/\/$/, "")}/brand/logo.jpeg`;

  return `<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>${escapeHtml(context.storeName)}</title>
  </head>
  <body style="margin:0;padding:0;background:${emailBrand.pageBg};font-family:${emailBrand.fontFamily};color:${emailBrand.text}">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;background:${emailBrand.pageBg};padding:32px 16px">
      <tr>
        <td align="center">
          <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="width:100%;max-width:560px;background:${emailBrand.cardBg};border:1px solid ${emailBrand.border};border-radius:12px">
            <tr>
              <td style="padding:28px 24px">
                <img src="${escapeHtml(logoUrl)}" width="48" height="48" alt="${escapeHtml(context.storeName)}" style="display:block;margin:0 0 12px;border-radius:8px">
                <p style="margin:0 0 24px;font-size:18px;font-weight:600;line-height:24px;color:${emailBrand.text}"><span style="color:${emailBrand.text}">Playnex</span><span style="color:${emailBrand.action}">Store</span></p>
                ${params.bodyHtml}${params.orderHtml}${params.footerHtml}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export function renderEmail(input: RenderInput): RenderResult {
  const subjectError = validateSubject(input.subject);
  if (subjectError) return { ok: false, code: subjectError };

  const bodyError = validateBody(input.bodyText);
  if (bodyError) return { ok: false, code: bodyError };

  const spec = eventSpec(input.eventId);
  const bodyTokens = scanTemplateTokens("", input.bodyText);
  const usedTokens = scanTemplateTokens(input.subject, input.bodyText);

  const allowlist = new Set(spec.variables.map((variable) => variable.name));
  for (const token of usedTokens) {
    if (!allowlist.has(token)) {
      return { ok: false, code: "UNKNOWN_VARIABLE", variable: token };
    }
  }

  for (const variable of spec.variables) {
    if (variable.requiredInBody && !bodyTokens.includes(variable.name)) {
      return {
        ok: false,
        code: "MISSING_REQUIRED_IN_BODY",
        variable: variable.name,
      };
    }
  }

  const resolution = resolveValues(spec, usedTokens, input.variables);
  if (!resolution.ok) return resolution;
  const { values } = resolution;

  const kinds = new Map(
    spec.variables.map((variable) => [variable.name, variable.kind] as const),
  );
  const html = htmlReplacer(values, kinds);
  const text = textReplacer(values);

  const orderHtml =
    spec.systemBlock === "order" && input.system
      ? renderOrderBlockHtml(input.system)
      : "";
  const orderText =
    spec.systemBlock === "order" && input.system
      ? renderOrderBlockText(input.system)
      : "";

  const bodyText = replaceTemplateTokens(input.bodyText, text);
  const textParts = [bodyText.trim()];
  if (orderText) textParts.push(orderText);
  textParts.push(renderFooterText(input.context));

  return {
    ok: true,
    subject: replaceTemplateTokens(input.subject, text),
    html: buildHtmlDocument({
      bodyHtml: renderBodyHtml(input.bodyText, html),
      orderHtml,
      footerHtml: renderFooterHtml(input.context),
      context: input.context,
    }),
    text: textParts.join("\n\n"),
  };
}
