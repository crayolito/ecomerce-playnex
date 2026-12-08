"use server";

import { headers } from "next/headers";
import { getPool } from "@/lib/db/pool";
import { resolveClientIp } from "@/lib/net/client-ip";
import { clearSessionCookie, readSessionCookie, setSessionCookie } from "@/lib/session/cookie";
import { assertLoginAllowed } from "@/features/antifraud/application/assert-login-allowed";
import {
  runLoginAction,
  runLogoutAction,
  runRegisterAction,
  type AuthActionResult,
  type RegisterActionInput,
} from "./auth-core";

/**
 * Borde de las Server Actions de auth (`V-auth`, D17/D18): resuelve IP y cookies
 * con `next/headers` y delega en el núcleo testeable. Ningún valor de sesión ni
 * interno cruza al cliente: solo `{ ok: true }` o el shape de error público.
 */
async function requestContext(): Promise<{ ip: string | null; fingerprintHeader: string | null }> {
  const h = await headers();
  return {
    ip: resolveClientIp({ headers: h }),
    fingerprintHeader: h.get("x-device-fingerprint"),
  };
}

export async function loginAction(input: {
  email: string;
  password: string;
  deviceFingerprint?: string;
}): Promise<AuthActionResult> {
  const ctx = await requestContext();
  return runLoginAction(
    { email: input.email, password: input.password },
    {
      resolveIp: async () => ctx.ip,
      fingerprintHeader: ctx.fingerprintHeader ?? input.deviceFingerprint ?? null,
      readCookie: readSessionCookie,
      setCookie: setSessionCookie,
      clearCookie: clearSessionCookie,
      db: getPool(),
      assertLoginAllowedFn: assertLoginAllowed,
    },
  );
}

export async function logoutAction(): Promise<{ ok: true }> {
  return runLogoutAction({
    readCookie: readSessionCookie,
    clearCookie: clearSessionCookie,
  });
}

export async function registerAction(input: RegisterActionInput): Promise<AuthActionResult> {
  const ctx = await requestContext();
  return runRegisterAction(
    { ...input, deviceFingerprint: input.deviceFingerprint ?? ctx.fingerprintHeader ?? undefined },
    { resolveIp: async () => ctx.ip },
  );
}
