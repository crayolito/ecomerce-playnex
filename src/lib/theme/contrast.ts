import type { HexColor, ThemeColorKey, ThemeColors } from "./tokens";

/**
 * Contraste WCAG 2.x sRGB (specs/tema-sitio D1/D6).
 *
 * Fuente única de pares y umbrales: 14 pares de texto a 4.5 y 2 pares de UI
 * no-texto a 3.0. `pass` se decide sobre el ratio redondeado a 2 decimales
 * (`ratio2 >= threshold`), con bordes falsables 4.50/4.49 y 3.00/2.99.
 */

export const TEXT_THRESHOLD = 4.5;
export const UI_THRESHOLD = 3;

type PairColorRef = ThemeColorKey | "action-text";

export type ContrastPair = {
  readonly id: string;
  readonly fg: PairColorRef;
  readonly bg: ThemeColorKey;
  readonly kind: "text" | "ui";
  readonly threshold: number;
};

export const CONTRAST_TEXT_PAIRS: readonly ContrastPair[] = [
  { id: "text/bg", fg: "text", bg: "bg", kind: "text", threshold: TEXT_THRESHOLD },
  { id: "text/surface", fg: "text", bg: "surface", kind: "text", threshold: TEXT_THRESHOLD },
  { id: "muted/bg", fg: "muted", bg: "bg", kind: "text", threshold: TEXT_THRESHOLD },
  { id: "muted/surface", fg: "muted", bg: "surface", kind: "text", threshold: TEXT_THRESHOLD },
  { id: "text/action", fg: "text", bg: "action", kind: "text", threshold: TEXT_THRESHOLD },
  { id: "text/brand", fg: "text", bg: "brand", kind: "text", threshold: TEXT_THRESHOLD },
  { id: "action-text/bg", fg: "action-text", bg: "bg", kind: "text", threshold: TEXT_THRESHOLD },
  {
    id: "action-text/surface",
    fg: "action-text",
    bg: "surface",
    kind: "text",
    threshold: TEXT_THRESHOLD,
  },
  { id: "success/bg", fg: "success", bg: "bg", kind: "text", threshold: TEXT_THRESHOLD },
  { id: "success/surface", fg: "success", bg: "surface", kind: "text", threshold: TEXT_THRESHOLD },
  { id: "warning/bg", fg: "warning", bg: "bg", kind: "text", threshold: TEXT_THRESHOLD },
  { id: "warning/surface", fg: "warning", bg: "surface", kind: "text", threshold: TEXT_THRESHOLD },
  { id: "danger/bg", fg: "danger", bg: "bg", kind: "text", threshold: TEXT_THRESHOLD },
  { id: "danger/surface", fg: "danger", bg: "surface", kind: "text", threshold: TEXT_THRESHOLD },
];

export const CONTRAST_UI_PAIRS: readonly ContrastPair[] = [
  { id: "action/bg", fg: "action", bg: "bg", kind: "ui", threshold: UI_THRESHOLD },
  { id: "action/surface", fg: "action", bg: "surface", kind: "ui", threshold: UI_THRESHOLD },
];

export type ContrastResult = {
  pair: string;
  fg: string;
  bg: string;
  kind: "text" | "ui";
  threshold: number;
  ratio: number | null;
  pass: boolean;
};

export type ContrastEvaluation = {
  ok: boolean;
  /** Solo pares fallidos: `fields["text/bg"] = ["CONTRAST"]`. */
  failures: Record<string, string[]>;
  results: ContrastResult[];
  text: ContrastResult[];
  ui: ContrastResult[];
  textPassed: number;
  textTotal: number;
  uiPassed: number;
  uiTotal: number;
};

/** Linealiza un canal sRGB normalizado (0..1) según WCAG 2.x. */
export function srgbLinear(channel: number): number {
  return channel <= 0.04045
    ? channel / 12.92
    : ((channel + 0.055) / 1.055) ** 2.4;
}

function hexChannels(hex: string): readonly [number, number, number] {
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) {
    throw new Error("THEME_HEX_INVALID: se esperaba #rrggbb");
  }
  return [
    Number.parseInt(hex.slice(1, 3), 16),
    Number.parseInt(hex.slice(3, 5), 16),
    Number.parseInt(hex.slice(5, 7), 16),
  ];
}

/** Luminancia relativa WCAG 2.x de un sRGB #rrggbb (rango 0..1). */
export function relativeLuminance(hex: string): number {
  const [r, g, b] = hexChannels(hex);
  return (
    0.2126 * srgbLinear(r / 255) +
    0.7152 * srgbLinear(g / 255) +
    0.0722 * srgbLinear(b / 255)
  );
}

/** Ratio de contraste crudo entre dos hex (rango 1..21). */
export function contrastRatio(fg: string, bg: string): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

/** Redondeo a 2 decimales; el umbral se evalúa sobre este valor (spec §8.2). */
export function ratio2(rawRatio: number): number {
  return Math.round(rawRatio * 100) / 100;
}

function ratioOnRounded(rawRatio: number): number {
  return ratio2(rawRatio);
}

function evaluatePair(
  pair: ContrastPair,
  colors: ThemeColors,
  actionText: HexColor | null,
): ContrastResult {
  const fg = pair.fg === "action-text" ? actionText : colors[pair.fg];
  const bg = colors[pair.bg];
  if (fg === null) {
    return {
      pair: pair.id,
      fg: pair.fg,
      bg: pair.bg,
      kind: pair.kind,
      threshold: pair.threshold,
      ratio: null,
      pass: false,
    };
  }
  const ratio = ratioOnRounded(contrastRatio(fg, bg));
  return {
    pair: pair.id,
    fg: pair.fg,
    bg: pair.bg,
    kind: pair.kind,
    threshold: pair.threshold,
    ratio,
    pass: ratio >= pair.threshold,
  };
}

/**
 * Evalúa los 14 pares de texto + 2 de UI no-texto y devuelve TODOS los fallos
 * (nunca corta en el primero). Si `actionText` es null, ambos pares
 * `action-text/*` fallan.
 */
export function evaluateContrast(
  colors: ThemeColors,
  actionText: HexColor | null,
): ContrastEvaluation {
  const textResults = CONTRAST_TEXT_PAIRS.map((pair) =>
    evaluatePair(pair, colors, actionText),
  );
  const uiResults = CONTRAST_UI_PAIRS.map((pair) =>
    evaluatePair(pair, colors, actionText),
  );
  const failures: Record<string, string[]> = {};
  for (const result of [...textResults, ...uiResults]) {
    if (!result.pass) failures[result.pair] = ["CONTRAST"];
  }
  const textPassed = textResults.filter((result) => result.pass).length;
  const uiPassed = uiResults.filter((result) => result.pass).length;
  return {
    ok: textPassed === textResults.length && uiPassed === uiResults.length,
    failures,
    results: [...textResults, ...uiResults],
    text: textResults,
    ui: uiResults,
    textPassed,
    textTotal: textResults.length,
    uiPassed,
    uiTotal: uiResults.length,
  };
}
