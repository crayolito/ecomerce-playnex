/**
 * Prorrateo puro del monto pagado entre las líneas del pedido (AC-R-21).
 *
 * Cada línea aporta `round_half_up(line_total / Σ line_total × paidBob, 14,2)`;
 * el resto del redondeo queda en la ÚLTIMA línea para que Σ mapa = paidBob exacto.
 * Sin `pg`, sin reloj. Aritmética en centavos con `BigInt`, nunca `Number`.
 */
import { amountBobFromOrder } from "./money";
import { fromCents, toCents } from "./refund-state";

export class RefundProrationError extends Error {
  readonly code = "REFUND_NO_REFUNDABLE_LINES";
  constructor(message: string) {
    super(message);
    this.name = "RefundProrationError";
  }
}

function halfUpDiv(numerator: bigint, denominator: bigint): bigint {
  const quotient = numerator / denominator;
  const remainder = numerator % denominator;
  return remainder * BigInt(2) >= denominator ? quotient + BigInt(1) : quotient;
}

/**
 * Mapa `itemId → monto reembolsable en BOB`. `lineTotal` viene en la moneda del
 * pedido; se convierte por línea con el fx congelado antes de prorratear.
 */
export function refundableBobByLine(input: {
  lines: ReadonlyArray<{ itemId: string; lineTotal: string }>;
  paidBob: string;
  currency: "BOB" | "USD";
  fxRateToBob: string;
}): Record<string, string> {
  if (input.lines.length === 0) {
    throw new RefundProrationError("pedido sin líneas no reembolsa");
  }

  const weights = input.lines.map((line) =>
    toCents(
      amountBobFromOrder({
        currency: input.currency,
        total: line.lineTotal,
        fxRateToBob: input.fxRateToBob,
      }),
    ),
  );
  const totalWeight = weights.reduce((acc, weight) => acc + weight, BigInt(0));
  if (totalWeight === BigInt(0)) {
    throw new RefundProrationError("Σ line_total = 0: pedido sin monto reembolsable");
  }

  const paid = toCents(input.paidBob);
  const result: Record<string, string> = {};
  let assigned = BigInt(0);

  // Todas menos la última se redondean half-up.
  for (let i = 0; i < input.lines.length - 1; i++) {
    const share = halfUpDiv(paid * weights[i], totalWeight);
    result[input.lines[i].itemId] = fromCents(share);
    assigned += share;
  }
  // La última absorbe el resto del redondeo: Σ exacto = paidBob.
  const last = input.lines[input.lines.length - 1];
  result[last.itemId] = fromCents(paid - assigned);
  return result;
}
