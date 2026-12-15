"use server";

import { headers } from "next/headers";
import { getPool } from "../../../lib/db/pool";
import { consoleSecuritySink } from "../../../lib/log/security-event";
import { getSessionContext } from "../../../lib/session/get-session";
import { getCurrentRequestIds } from "../../../lib/log/request-ids";
import {
  requestPaymentConfigReauth as requestPaymentConfigReauthApp,
  type PaymentReauthResult,
} from "../application/payment-config-reauth";
import {
  savePaymentCredential as savePaymentCredentialApp,
  type SavedCredentialDTO,
} from "../application/save-payment-credential";
import {
  signPaymentQrUpload as signPaymentQrUploadApp,
} from "../application/sign-payment-qr-upload";
import { attachPaymentQrVersion as attachPaymentQrVersionApp } from "../application/attach-payment-qr-version";
import { publishPaymentQrVersion as publishPaymentQrVersionApp } from "../application/publish-payment-qr-version";
import { rollbackPaymentQrVersion as rollbackPaymentQrVersionApp } from "../application/rollback-payment-qr-version";
import {
  listPaymentQrVersions as listPaymentQrVersionsApp,
} from "../application/list-payment-qr-versions";
import type { PaymentQrVersionDTO } from "../application/payment-qr-dto";
import type { QrHistoryPage } from "../data/payment-config-repository";
import type { ActionResult } from "../data/admin-mutation";
import type { CloudinaryUploadSignature } from "../../../lib/cloudinary/sign-upload";

async function requestIp(): Promise<string | null> {
  return (await headers()).get("x-forwarded-for");
}

async function requestCorrelationId(): Promise<string | null> {
  return (await getCurrentRequestIds()).correlationId;
}

export async function requestPaymentConfigReauth(
  raw: unknown,
): Promise<ActionResult<PaymentReauthResult>> {
  return requestPaymentConfigReauthApp(raw, {
    getSessionContext,
    getIp: requestIp,
    getCorrelationId: requestCorrelationId,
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
    getCorrelationId: requestCorrelationId,
    pool: getPool(),
    securitySink: consoleSecuritySink,
  });
}

export async function signPaymentQrUpload(
  raw: unknown,
): Promise<ActionResult<CloudinaryUploadSignature>> {
  return signPaymentQrUploadApp(raw, {
    getSessionContext,
    getIp: requestIp,
    getCorrelationId: requestCorrelationId,
    pool: getPool(),
    securitySink: consoleSecuritySink,
  });
}

export async function attachPaymentQrVersion(
  raw: unknown,
): Promise<ActionResult<PaymentQrVersionDTO>> {
  return attachPaymentQrVersionApp(raw, {
    getSessionContext,
    getIp: requestIp,
    getCorrelationId: requestCorrelationId,
    pool: getPool(),
    securitySink: consoleSecuritySink,
  });
}

export async function publishPaymentQrVersion(
  raw: unknown,
): Promise<ActionResult<PaymentQrVersionDTO>> {
  return publishPaymentQrVersionApp(raw, {
    getSessionContext,
    getIp: requestIp,
    getCorrelationId: requestCorrelationId,
    pool: getPool(),
    securitySink: consoleSecuritySink,
  });
}

export async function rollbackPaymentQrVersion(
  raw: unknown,
): Promise<ActionResult<PaymentQrVersionDTO>> {
  return rollbackPaymentQrVersionApp(raw, {
    getSessionContext,
    getIp: requestIp,
    getCorrelationId: requestCorrelationId,
    pool: getPool(),
    securitySink: consoleSecuritySink,
  });
}

export async function listPaymentQrVersions(
  raw: unknown,
): Promise<ActionResult<QrHistoryPage>> {
  return listPaymentQrVersionsApp(raw, {
    getSessionContext,
    getIp: requestIp,
    getCorrelationId: requestCorrelationId,
    pool: getPool(),
    securitySink: consoleSecuritySink,
  });
}
