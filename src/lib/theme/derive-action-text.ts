import { srgbLinear } from "./contrast";
import type { HexColor, ThemeColors } from "./tokens";

/**
 * Deriva determinista de `action-text` (specs/tema-sitio D1, decisión T1).
 *
 * Busca el color RGB más cercano a `action` que cumpla contraste CRUDO >= 4.5
 * como texto sobre `bg` y `surface` a la vez. Se evalúa sobre el ratio sin
 * redondear: el borde 4.5013 de `#2782f1` contra `surface` es válido, pero un
 * 4.49 nunca entra. Búsqueda exacta sobre r,g ∈ [0,255] con LUT de luminancia
 * y búsqueda binaria de b dentro de los intervalos factibles.
 */

const REQUIRED_RATIO = 4.5;
const R_BASE = 0.2126;
const G_BASE = 0.7152;
const B_BASE = 0.0722;
const EPSILON = 1e-9;
const CACHE_LIMIT = 64;

const LUT: readonly number[] = Array.from({ length: 256 }, (_, value) =>
  srgbLinear(value / 255),
);

const cache = new Map<string, HexColor | null>();

type LuminanceInterval = readonly [number, number];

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

function toHexByte(value: number): string {
  return value.toString(16).padStart(2, "0");
}

function formatHex(r: number, g: number, b: number): HexColor {
  return `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
}

function luminanceOfChannels(r: number, g: number, b: number): number {
  return R_BASE * LUT[r]! + G_BASE * LUT[g]! + B_BASE * LUT[b]!;
}

function ratioWithLuminance(a: number, b: number): number {
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** Intervalos cerrados de luminancia que cumplen >=4.5 contra un fondo. */
function feasibleIntervals(backgroundLuminance: number): LuminanceInterval[] {
  const low =
    (backgroundLuminance + 0.05) / REQUIRED_RATIO - 0.05;
  const high =
    REQUIRED_RATIO * (backgroundLuminance + 0.05) - 0.05;
  const intervals: LuminanceInterval[] = [];
  if (low >= 0) intervals.push([0, Math.min(1, low)]);
  if (high <= 1) intervals.push([Math.max(0, high), 1]);
  return intervals;
}

function intersectIntervals(
  first: readonly LuminanceInterval[],
  second: readonly LuminanceInterval[],
): LuminanceInterval[] {
  const out: LuminanceInterval[] = [];
  for (const [aLo, aHi] of first) {
    for (const [bLo, bHi] of second) {
      const lo = Math.max(aLo, bLo);
      const hi = Math.min(aHi, bHi);
      if (lo <= hi + EPSILON) {
        out.push([Math.max(0, lo - EPSILON), Math.min(1, hi + EPSILON)]);
      }
    }
  }
  return out;
}

/** Primer índice b con LUT[b] >= target (255 si ninguno). */
function lowerBoundLut(target: number): number {
  let lo = 0;
  let hi = 255;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (LUT[mid]! >= target) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

/** Último índice b con LUT[b] <= target (-1 si ninguno). */
function upperBoundLut(target: number): number {
  let lo = 0;
  let hi = 255;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (LUT[mid]! <= target) lo = mid;
    else hi = mid - 1;
  }
  return LUT[lo]! <= target ? lo : -1;
}

function deriveUncached(colors: ThemeColors): HexColor | null {
  const [actionR, actionG, actionB] = hexChannels(colors.action);
  const backgroundLuminance = luminanceOfChannels(
    ...hexChannels(colors.bg),
  );
  const surfaceLuminance = luminanceOfChannels(
    ...hexChannels(colors.surface),
  );
  const actionLuminance = luminanceOfChannels(actionR, actionG, actionB);

  // Si `action` ya es accesible como texto contra ambos fondos, es el más cercano posible.
  if (
    ratioWithLuminance(actionLuminance, backgroundLuminance) >= REQUIRED_RATIO &&
    ratioWithLuminance(actionLuminance, surfaceLuminance) >= REQUIRED_RATIO
  ) {
    return formatHex(actionR, actionG, actionB);
  }

  const intervals = intersectIntervals(
    feasibleIntervals(backgroundLuminance),
    feasibleIntervals(surfaceLuminance),
  );
  if (intervals.length === 0) return null;

  let bestR = -1;
  let bestG = -1;
  let bestB = -1;
  let bestDistance = Number.POSITIVE_INFINITY;

  for (let r = 0; r < 256; r += 1) {
    const rPart = R_BASE * LUT[r]!;
    const dr = r - actionR;
    const dr2 = dr * dr;
    if (dr2 > bestDistance) continue;

    for (let g = 0; g < 256; g += 1) {
      const dg = g - actionG;
      const partialDistance = dr2 + dg * dg;
      if (partialDistance > bestDistance) continue;
      const base = rPart + G_BASE * LUT[g]!;

      for (const [loLum, hiLum] of intervals) {
        const needLow = (loLum - base) / B_BASE;
        const needHigh = (hiLum - base) / B_BASE;
        if (needHigh < 0 || needLow > 1) continue;
        const lowIndex = needLow <= 0 ? 0 : lowerBoundLut(needLow);
        const highIndex = needHigh >= 1 ? 255 : upperBoundLut(needHigh);
        if (lowIndex > highIndex) continue;

        const boundedB = Math.min(highIndex, Math.max(lowIndex, actionB));
        const luminance = base + B_BASE * LUT[boundedB]!;
        if (
          ratioWithLuminance(luminance, backgroundLuminance) < REQUIRED_RATIO ||
          ratioWithLuminance(luminance, surfaceLuminance) < REQUIRED_RATIO
        ) {
          continue;
        }

        const db = boundedB - actionB;
        const distance = partialDistance + db * db;
        const isBetter =
          distance < bestDistance ||
          (distance === bestDistance &&
            (r < bestR ||
              (r === bestR &&
                (g < bestG || (g === bestG && boundedB < bestB)))));
        if (isBetter) {
          bestDistance = distance;
          bestR = r;
          bestG = g;
          bestB = boundedB;
        }
      }
    }
  }

  if (bestR < 0) return null;
  return formatHex(bestR, bestG, bestB);
}

function remember(key: string, value: HexColor | null): void {
  if (cache.size >= CACHE_LIMIT) {
    const oldest = cache.keys().next();
    if (!oldest.done) cache.delete(oldest.value);
  }
  cache.set(key, value);
}

/**
 * Devuelve `action-text` normalizado para un tema, o `null` si no existe
 * ningún color accesible contra `bg` y `surface` (se rechaza la publicación).
 */
export function deriveActionText(colors: ThemeColors): HexColor | null {
  const key = `${colors.action.toLowerCase()}|${colors.bg.toLowerCase()}|${colors.surface.toLowerCase()}`;
  if (cache.has(key)) {
    const cached = cache.get(key);
    return cached ?? null;
  }
  const result = deriveUncached(colors);
  remember(key, result);
  return result;
}
