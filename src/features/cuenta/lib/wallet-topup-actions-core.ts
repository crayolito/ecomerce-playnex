import "server-only";
import { UNAUTHENTICATED, WALLET_TOPUP_NOT_FOUND } from "../../../lib/errors/codes";
import type { ActionErrorShape } from "../../../lib/errors/action-error";
import { toActionError } from "../../../lib/errors/action-error";
import { BusinessError } from "../../../lib/errors/problem";
import {
  createWalletTopup,
  getOpenWalletTopupForUser,
  type WalletTopupDeps,
} from "../../payments/lib/wallet-topup";
import { toAccesoError } from "./errors";

/**
 * Núcleo testeable de las Server Actions de recarga (S3/S4). No importa
 * `next/headers`: el borde inyecta sesión, IP y correlación. El `userId` sale
 * siempre de la sesión resuelta por el servidor, nunca del cliente.
 */

export type WalletTopupActionOk = { ok: true; token: string };
export type WalletTopupActionResult = WalletTopupActionOk | ActionErrorShape;

export type WalletTopupActionDeps = {
  resolveUserId: () => Promise<string | null>;
  resolveIp: () => Promise<string | null>;
  pool: WalletTopupDeps["pool"];
  createTopup?: typeof createWalletTopup;
  getOpenTopup?: typeof getOpenWalletTopupForUser;
  clock?: { now(): Date };
  correlationId?: string;
};

function businessError(error: unknown): ActionErrorShape | null {
  if (error instanceof BusinessError) return toActionError(toAccesoError(error));
  return null;
}

function unauthenticated(): ActionErrorShape {
  return toActionError(toAccesoError(new BusinessError(UNAUTHENTICATED)));
}

/**
 * Crea (o refresca) la recarga del usuario de sesión. El monto entra crudo
 * y lo valida el caso de uso; un rechazo de negocio se devuelve como `code`.
 */
export async function runStartWalletTopupAction(
  input: { amountRaw: unknown },
  deps: WalletTopupActionDeps,
): Promise<WalletTopupActionResult> {
  const userId = await deps.resolveUserId();
  if (!userId) return unauthenticated();

  const ip = await deps.resolveIp();
  const createTopup = deps.createTopup ?? createWalletTopup;
  try {
    const result = await createTopup(
      { pool: deps.pool },
      {
        userId,
        amountBobRaw: input.amountRaw,
        ip,
        correlationId: deps.correlationId,
        clock: deps.clock,
      },
    );
    return { ok: true, token: result.token };
  } catch (error) {
    const mapped = businessError(error);
    if (mapped) return mapped;
    throw error;
  }
}

/**
 * Reemite el token de la recarga abierta del usuario de sesión llamando al
 * refresh de `createWalletTopup` (misma recarga, monto y vencimiento). Nunca
 * acepta un identificador de recarga ni de usuario del cliente.
 */
export async function runResumeOpenWalletTopupAction(
  deps: WalletTopupActionDeps,
): Promise<WalletTopupActionResult> {
  const userId = await deps.resolveUserId();
  if (!userId) return unauthenticated();

  const getOpenTopup = deps.getOpenTopup ?? getOpenWalletTopupForUser;
  const createTopup = deps.createTopup ?? createWalletTopup;
  try {
    const open = await getOpenTopup(deps.pool, userId, { clock: deps.clock });
    if (!open) {
      return toActionError(toAccesoError(new BusinessError(WALLET_TOPUP_NOT_FOUND)));
    }
    const ip = await deps.resolveIp();
    const result = await createTopup(
      { pool: deps.pool },
      {
        userId,
        amountBobRaw: open.amountBob,
        ip,
        correlationId: deps.correlationId,
        clock: deps.clock,
      },
    );
    return { ok: true, token: result.token };
  } catch (error) {
    const mapped = businessError(error);
    if (mapped) return mapped;
    throw error;
  }
}
