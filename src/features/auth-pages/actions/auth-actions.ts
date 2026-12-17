"use server";

import { cookies, headers } from "next/headers";
import { getPool } from "@/lib/db/pool";
import { resolveClientIp } from "@/lib/net/client-ip";
import { clearSessionCookie, readSessionCookie, setSessionCookie } from "@/lib/session/cookie";
import { assertLoginAllowed } from "@/features/antifraud/application/assert-login-allowed";
import {
  ADMIN_GATE_COOKIE_NAME,
  adminGateCookieToIssue,
  readAdminGateSecret,
} from "@/features/admin/lib/admin-gate";
import {
  runLoginAction,
  runLogoutAction,
  runRegisterAction,
  type LoginActionResult,
  type RegisterActionInput,
  type RegisterActionResult,
} from "./auth-core";

/**
 * Borde de las Server Actions de auth (`V-auth`, D17/D18): resuelve IP y cookies
 * con `next/headers` y delega en el núcleo testeable. Ningún valor de sesión ni
 * interno cruza al cliente: solo `{ ok: true, redirectTo }` (destino de
 * navegación calculado en servidor) o el shape de error público.
 */
async function ensureAdminGateAccess(): Promise<boolean> {
  const secret = readAdminGateSecret();
  if (!secret) return true; // puerta apagada (fail-open, igual que proxy.ts)
  const jar = await cookies();
  const issued = adminGateCookieToIssue(
    secret,
    jar.get(ADMIN_GATE_COOKIE_NAME)?.value,
  );
  if (issued) {
    jar.set({ name: issued.name, value: issued.value, ...issued.options });
  }
  return true;
}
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
  nextPath?: string | null;
  turnstileToken?: string | null;
}): Promise<LoginActionResult> {
  const ctx = await requestContext();
  return runLoginAction(
    {
      email: input.email,
      password: input.password,
      nextPath: input.nextPath ?? null,
      turnstileToken: input.turnstileToken,
    },
    {
      resolveIp: async () => ctx.ip,
      fingerprintHeader: ctx.fingerprintHeader ?? input.deviceFingerprint ?? null,
      readCookie: readSessionCookie,
      setCookie: setSessionCookie,
      clearCookie: clearSessionCookie,
      db: getPool(),
      assertLoginAllowedFn: assertLoginAllowed,
      ensureAdminGateAccess,
    },
  );
}

export async function logoutAction(): Promise<{ ok: true }> {
  return runLogoutAction({
    readCookie: readSessionCookie,
    clearCookie: clearSessionCookie,
  });
}

export async function registerAction(input: RegisterActionInput): Promise<RegisterActionResult> {
  const ctx = await requestContext();
  return runRegisterAction(
    { ...input, deviceFingerprint: input.deviceFingerprint ?? ctx.fingerprintHeader ?? undefined },
    {
      resolveIp: async () => ctx.ip,
      readCookie: readSessionCookie,
      setCookie: setSessionCookie,
    },
  );
}
