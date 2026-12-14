"use server";

import { headers } from "next/headers";
import { getPool } from "../../../lib/db/pool";
import { consoleSecuritySink } from "../../../lib/log/security-event";
import { getSessionContext } from "../../../lib/session/get-session";
import {
  requestPaymentConfigReauth as requestPaymentConfigReauthApp,
  type PaymentReauthResult,
} from "../application/payment-config-reauth";
import {
  savePaymentCredential as savePaymentCredentialApp,
  type SavedCredentialDTO,
} from "../application/save-payment-credential";
import type { ActionResult } from "../data/admin-mutation";

async function requestIp(): Promise<string | null> {
  return (await headers()).get("x-forwarded-for");
}

export async function requestPaymentConfigReauth(
  raw: unknown,
): Promise<ActionResult<PaymentReauthResult>> {
  return requestPaymentConfigReauthApp(raw, {
    getSessionContext,
    getIp: requestIp,
    pool: getPool(),
    securitySink: consoleSecuritySink,
  });
}

export async function savePaymentCredential(
  raw: unknown,
): Promise<ActionResult<SavedCredentialDTO>> {
  return savePaymentCredentialApp(raw, {
    getSessionContext,
    getIp: requestIp,
    pool: getPool(),
    securitySink: consoleSecuritySink,
  });
}
