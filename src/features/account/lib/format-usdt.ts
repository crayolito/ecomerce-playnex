/**
 * Convierte saldo en centavos de Bs a display USDT usando tasa mock entera.
 * El cociente se muestra con 2 decimales; la fuente sigue siendo enteros.
 */
export function formatUsdtFromBs(
  saldoCentavos: number,
  usdtBsCentavos: number,
): string {
  if (!Number.isInteger(saldoCentavos) || saldoCentavos < 0) {
    throw new Error("formatUsdtFromBs: saldoCentavos debe ser entero >= 0");
  }
  if (!Number.isInteger(usdtBsCentavos) || usdtBsCentavos <= 0) {
    throw new Error("formatUsdtFromBs: usdtBsCentavos debe ser entero > 0");
  }

  const whole = Math.trunc(saldoCentavos / usdtBsCentavos);
  const remainder = saldoCentavos % usdtBsCentavos;
  const fraction = Math.trunc((remainder * 100) / usdtBsCentavos);
  const fractionPad = fraction < 10 ? `0${fraction}` : String(fraction);

  return `${whole}.${fractionPad} USDT`;
}
