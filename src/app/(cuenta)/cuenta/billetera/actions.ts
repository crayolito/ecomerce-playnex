"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { loadWalletView } from "@/features/cuenta/lib/wallet-view";
import { getPool } from "@/lib/db/pool";
import { resolveRequestIdsFromHeaders } from "@/lib/errors/correlation";
import { resolveClientIp } from "@/lib/net/client-ip";
import { getSession } from "@/lib/session/get-session";
import {
  runResumeOpenWalletTopupAction,
  runStartWalletTopupAction,
  type WalletTopupActionResult,
} from "@/features/cuenta/lib/wallet-topup-actions-core";
import type { WalletTopupFormState } from "@/features/cuenta/lib/wallet-topup-presentation";

const LOGIN_REDIRECT = "/login?next=/cuenta/billetera";

function receiptUrl(token: string): string {
  return `/cuenta/billetera/recarga/${encodeURIComponent(token)}`;
}

function toFormState(result: WalletTopupActionResult): WalletTopupFormState {
  if (result.ok) return { status: "idle" };
  return {
    status: "error",
    code: result.error.code,
    correlationId: result.error.correlationId,
  };
}

async function requestContext(): Promise<{ ip: string | null; correlationId: string }> {
  const h = await headers();
  const ids = resolveRequestIdsFromHeaders((name) => h.get(name));
  return {
    ip: resolveClientIp({ headers: h }),
    correlationId: ids.correlationId,
  };
}

/**
 * Borde de la recarga (`S3/S4`): la sesión y la IP se resuelven en servidor.
 * The form only sends `amountBob` or `amountUsd` (mode chosen by the server);
 * `userId`, `amountUsdt`, tasa y estado
 * se ignoran si llegan del cliente. `redirect()` corre fuera del try/catch.
 */
export async function startWalletTopupAction(
  _prevState: WalletTopupFormState,
  formData: FormData,
): Promise<WalletTopupFormState> {
  const pool = getPool();
  const session = await getSession({ pool });
  if (!session) redirect(LOGIN_REDIRECT);

  const { ip, correlationId } = await requestContext();
  const result = await runStartWalletTopupAction(
    { amountRaw: formData.get("amountBob"), amountUsdRaw: formData.get("amountUsd") },
    {
      resolveUserId: async () => session.userId,
      resolveIp: async () => ip,
      resolveViewCurrency: async () => (await loadWalletView(pool)).currency,
      pool,
      correlationId,
    },
  );
  if (result.ok) redirect(receiptUrl(result.token));
  return toFormState(result);
}

/**
 * Reabre la recarga abierta del usuario de sesión: el caso de uso reemite el
 * token (refresh) y redirige a la misma pantalla con su token vigente.
 */
export async function resumeWalletTopupAction(
  _prevState: WalletTopupFormState,
): Promise<WalletTopupFormState> {
  const pool = getPool();
  const session = await getSession({ pool });
  if (!session) redirect(LOGIN_REDIRECT);

  const { ip, correlationId } = await requestContext();
  const result = await runResumeOpenWalletTopupAction({
    resolveUserId: async () => session.userId,
    resolveIp: async () => ip,
    pool,
    correlationId,
  });
  if (result.ok) redirect(receiptUrl(result.token));
  return toFormState(result);
}
