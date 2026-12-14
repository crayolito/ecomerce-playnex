"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ImageField, type CloudinaryImageValue, type ImageFieldValue, type SignUploadResult } from "@/components/admin/image-field";
import { defaultTitleForCode } from "@/lib/errors/codes";
import type { ActionErrorShape } from "@/lib/errors/action-error";
import type {
  PaymentConfigFieldView,
  PaymentConfigMethodView,
  PaymentConfigView,
} from "../application/get-payment-config-view";
import {
  attachPaymentQrVersion,
  listPaymentQrVersions,
  publishPaymentQrVersion,
  rollbackPaymentQrVersion,
  savePaymentCredential,
  signPaymentQrUpload,
} from "../actions/payment-config";
import {
  ADMIN_CTA_CLASS,
  ADMIN_INPUT_CLASS,
  ADMIN_LINK_CLASS,
  ADMIN_PAGE_CLASS,
  ADMIN_SECONDARY_CTA_CLASS,
} from "../lib/admin-ui";
import {
  bytesToHex,
  formatBytes,
  formatShortDateTime,
  freshReauthCopyForScope,
  paymentConfigErrorCopy,
  paymentQrPreviewUrl,
  type PaymentConfigErrorCopy,
  type PaymentQrHistoryItem,
  type PaymentQrHistoryPage,
  type PaymentReauthScope,
} from "../lib/payment-config-ui";
import { AdminReauthModal, type ReauthProofResult } from "./admin-reauth-modal";

export type AdminPaymentConfigViewProps = {
  config: PaymentConfigView;
  initialHistory: PaymentQrHistoryPage | null;
};

type ActionOutcome<T> = { ok: true; data: T } | ActionErrorShape;

type QrImageState = { value: ImageFieldValue | null; alt: string };

type CredentialErrorMap = Record<string, PaymentConfigErrorCopy | null>;

const QR_CONSTRAINTS = {
  allowedFormats: ["jpg", "png"],
  maxBytes: 5_242_880,
  minWidth: 256,
  maxWidth: 4_096,
  minHeight: 256,
  maxHeight: 4_096,
  maxPixels: 16_777_216,
} as const;

const SOURCE_LABEL: Record<PaymentConfigFieldView["source"], string> = {
  database: "Base de datos",
  environment: "Variables de entorno (legado)",
  missing: "Sin configurar",
  unavailable: "No disponible",
};

const QR_STATUS_LABEL: Record<PaymentConfigMethodView["qr"]["status"], string> = {
  published: "Publicado",
  draft: "Solo borrador",
  none: "Sin QR",
};

function localValidationError(detail: string): PaymentConfigErrorCopy {
  return {
    code: "VALIDATION_FAILED",
    title: defaultTitleForCode("VALIDATION_FAILED"),
    detail,
    correlationId: null,
    retryAfterSec: null,
    passwordNotSet: false,
  };
}

function qrStatusText(method: PaymentConfigMethodView): string {
  const published = method.qr.publishedVersion;
  const draft = method.qr.draftVersion;
  const parts: string[] = [QR_STATUS_LABEL[method.qr.status]];
  if (published !== null) parts.push(`publicada v${published}`);
  if (draft !== null) parts.push(`borrador v${draft}`);
  return parts.join(" · ");
}

function modeLabel(method: PaymentConfigMethodView): string {
  if (method.methodCode === "binance_pay") {
    return method.mode === "api"
      ? "Modo actual: API Binance Pay"
      : "Modo actual: QR fijo con confirmación manual";
  }
  return "QR dinámico manual (sin cambios)";
}

async function digestUploadedImage(value: CloudinaryImageValue): Promise<{ sha256: string; bytes: number }> {
  const response = await fetch(value.secureUrl);
  if (!response.ok) throw new Error("download failed");
  const buffer = await response.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return { sha256: bytesToHex(digest), bytes: value.bytes ?? buffer.byteLength };
}

/**
 * `/admin/configuracion/pagos` (U8): credenciales enmascaradas + QR versionado.
 * El proof de re-auth vive sólo en memoria (ref) y se consume en cada action;
 * nunca se guarda en storage, DOM oculto ni logs.
 */
export function AdminPaymentConfigView({ config, initialHistory }: AdminPaymentConfigViewProps) {
  const router = useRouter();
  const qrUploadId = useId();
  const [draftValues, setDraftValues] = useState<Record<string, string>>({});
  const [busyCredentialKey, setBusyCredentialKey] = useState<string | null>(null);
  const [credentialErrors, setCredentialErrors] = useState<CredentialErrorMap>({});
  const [credentialAnnouncement, setCredentialAnnouncement] = useState("");
  const [reauthPrompt, setReauthPrompt] = useState<{
    scope: PaymentReauthScope;
    description: string;
  } | null>(null);
  const waiterRef = useRef<{ resolve: (proofId: string) => void; reject: () => void } | null>(null);
  const [qrImage, setQrImage] = useState<QrImageState>({ value: null, alt: "" });
  const [qrImageValid, setQrImageValid] = useState(false);
  const [qrUploadBusy, setQrUploadBusy] = useState(false);
  const [qrBusy, setQrBusy] = useState<"attach" | "publish" | "rollback" | null>(null);
  const [qrError, setQrError] = useState<PaymentConfigErrorCopy | null>(null);
  const [qrNotice, setQrNotice] = useState("");
  const [history, setHistory] = useState<PaymentQrHistoryPage | null>(initialHistory);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<PaymentConfigErrorCopy | null>(null);
  const [previewVersion, setPreviewVersion] = useState<number | null>(null);
  const binance = config.methods.find((method) => method.methodCode === "binance_pay") ?? null;
  const currentPublishedVersion = binance?.qr.publishedVersion ?? 0;
  const [optimisticPublished, setOptimisticPublished] = useState<{
    from: number;
    value: number;
  } | null>(null);
  const publishedVersion =
    optimisticPublished && optimisticPublished.from === currentPublishedVersion
      ? optimisticPublished.value
      : currentPublishedVersion;

  useEffect(
    () => () => {
      waiterRef.current?.reject();
      waiterRef.current = null;
    },
    [],
  );

  const requestProof = useCallback(
    (scope: PaymentReauthScope, description: string): Promise<string> =>
      new Promise((resolve, reject) => {
        waiterRef.current?.reject();
        waiterRef.current = { resolve, reject };
        setReauthPrompt({ scope, description });
      }),
    [],
  );

  const runWithReauth = useCallback(
    async <T,>(
      scope: PaymentReauthScope,
      description: string,
      action: (proofId: string) => Promise<ActionOutcome<T>>,
    ): Promise<ActionOutcome<T> | null> => {
      for (;;) {
        let proofId: string;
        try {
          proofId = await requestProof(scope, description);
        } catch {
          return null;
        }
        const result = await action(proofId);
        if (
          !result.ok &&
          (result.error.code === "REAUTH_EXPIRED" || result.error.code === "REAUTH_REQUIRED")
        ) {
          setQrNotice("Tu confirmación de contraseña venció; volvé a confirmarla.");
          continue;
        }
        return result;
      }
    },
    [requestProof],
  );

  const finishReauth = (result: ReauthProofResult) => {
    const waiter = waiterRef.current;
    waiterRef.current = null;
    setReauthPrompt(null);
    waiter?.resolve(result.proofId);
  };

  const cancelReauth = () => {
    const waiter = waiterRef.current;
    waiterRef.current = null;
    setReauthPrompt(null);
    waiter?.reject();
  };

  const loadHistory = useCallback(async (cursor?: number) => {
    setHistoryLoading(true);
    setHistoryError(null);
    const result = await listPaymentQrVersions(
      cursor ? { methodCode: "binance_pay", cursor } : { methodCode: "binance_pay" },
    );
    if (!result.ok) {
      setHistoryError(paymentConfigErrorCopy(result.error));
      setHistoryLoading(false);
      return;
    }
    setHistory((previous) => {
      if (!cursor || !previous) return result.data;
      const seen = new Set(previous.items.map((item) => item.id));
      return {
        items: [...previous.items, ...result.data.items.filter((item) => !seen.has(item.id))],
        nextCursor: result.data.nextCursor,
      };
    });
    setHistoryLoading(false);
  }, []);

  async function handleSaveCredential(method: PaymentConfigMethodView, field: PaymentConfigFieldView) {
    const key = `${method.methodCode}:${field.fieldKey}`;
    const value = draftValues[key] ?? "";
    if (value.trim().length === 0) {
      setCredentialErrors((previous) => ({
        ...previous,
        [key]: localValidationError("Ingresá un valor nuevo para guardar."),
      }));
      return;
    }
    setBusyCredentialKey(key);
    setCredentialErrors((previous) => ({ ...previous, [key]: null }));
    try {
      const result = await runWithReauth(
        "payment_credential:write",
        freshReauthCopyForScope("payment_credential:write"),
        (proofId) =>
          savePaymentCredential({
            methodCode: method.methodCode,
            fieldKey: field.fieldKey,
            value,
            expectedVersion: field.version,
            reauthProofId: proofId,
          }),
      );
      if (!result) return;
      if (!result.ok) {
        const copy = paymentConfigErrorCopy(result.error);
        setCredentialErrors((previous) => ({ ...previous, [key]: copy }));
        setCredentialAnnouncement(`No se pudo guardar ${field.label}: ${copy.title}`);
        if (copy.code === "PAYMENT_CONFIG_CONFLICT") router.refresh();
        return;
      }
      setDraftValues((previous) => ({ ...previous, [key]: "" }));
      setCredentialAnnouncement(`${field.label} guardada (${result.data.maskedHint}).`);
      router.refresh();
    } finally {
      setBusyCredentialKey(null);
    }
  }

  async function handleSignUpload(): Promise<SignUploadResult> {
    const result = await runWithReauth(
      "payment_qr:upload",
      freshReauthCopyForScope("payment_qr:upload"),
      (proofId) => signPaymentQrUpload({ reauthProofId: proofId }),
    );
    if (!result) return { ok: false, error: { code: "REAUTH_REQUIRED" } };
    if (!result.ok) {
      setQrError(paymentConfigErrorCopy(result.error));
      return {
        ok: false,
        error: { code: result.error.code, correlationId: result.error.correlationId },
      };
    }
    setQrError(null);
    return { ok: true, data: result.data };
  }

  async function handleAttach() {
    const image = qrImage.value;
    if (!image || image.kind !== "cloudinary") {
      setQrError(localValidationError("Subí una imagen JPG o PNG válida antes de adjuntar."));
      return;
    }
    setQrBusy("attach");
    setQrError(null);
    try {
      let digest: { sha256: string; bytes: number };
      try {
        digest = await digestUploadedImage(image);
      } catch {
        setQrError(paymentConfigErrorCopy({ code: "PAYMENT_QR_INVALID", correlationId: "" }));
        return;
      }
      const result = await runWithReauth(
        "payment_qr:upload",
        freshReauthCopyForScope("payment_qr:upload"),
        (proofId) =>
          attachPaymentQrVersion({
            methodCode: "binance_pay",
            publicId: image.publicId,
            format: image.format,
            width: image.width ?? 0,
            height: image.height ?? 0,
            bytes: digest.bytes,
            sha256: digest.sha256,
            reauthProofId: proofId,
          }),
      );
      if (!result) return;
      if (!result.ok) {
        const copy = paymentConfigErrorCopy(result.error);
        setQrError(copy);
        if (copy.code === "PAYMENT_CONFIG_CONFLICT") router.refresh();
        return;
      }
      setQrImage({ value: null, alt: "" });
      setQrImageValid(false);
      setQrNotice(`Versión ${result.data.version} adjuntada como borrador.`);
      await loadHistory();
      router.refresh();
    } finally {
      setQrBusy(null);
    }
  }

  async function handlePublish(item: PaymentQrHistoryItem) {
    setQrBusy("publish");
    setQrError(null);
    try {
      const result = await runWithReauth(
        "payment_qr:publish",
        freshReauthCopyForScope("payment_qr:publish"),
        (proofId) =>
          publishPaymentQrVersion({
            methodCode: "binance_pay",
            versionId: item.id,
            expectedVersion: publishedVersion,
            reauthProofId: proofId,
          }),
      );
      if (!result) return;
      if (!result.ok) {
        const copy = paymentConfigErrorCopy(result.error);
        setQrError(copy);
        if (copy.code === "PAYMENT_CONFIG_CONFLICT") {
          router.refresh();
          await loadHistory();
        }
        return;
      }
      setOptimisticPublished({ from: currentPublishedVersion, value: result.data.version });
      setQrNotice(`Versión ${result.data.version} publicada.`);
      await loadHistory();
      router.refresh();
    } finally {
      setQrBusy(null);
    }
  }

  async function handleRollback(item: PaymentQrHistoryItem) {
    setQrBusy("rollback");
    setQrError(null);
    try {
      const result = await runWithReauth(
        "payment_qr:rollback",
        freshReauthCopyForScope("payment_qr:rollback"),
        (proofId) =>
          rollbackPaymentQrVersion({
            methodCode: "binance_pay",
            versionId: item.id,
            expectedVersion: publishedVersion,
            reauthProofId: proofId,
          }),
      );
      if (!result) return;
      if (!result.ok) {
        const copy = paymentConfigErrorCopy(result.error);
        setQrError(copy);
        if (copy.code === "PAYMENT_CONFIG_CONFLICT") {
          router.refresh();
          await loadHistory();
        }
        return;
      }
      setOptimisticPublished({ from: currentPublishedVersion, value: result.data.version });
      setQrNotice(`Versión ${item.version} restaurada como versión ${result.data.version}.`);
      await loadHistory();
      router.refresh();
    } finally {
      setQrBusy(null);
    }
  }

  const qrDisabled = !config.cloudinaryConfigured || qrBusy !== null || qrUploadBusy;

  return <main data-testid="admin-payment-config" className={ADMIN_PAGE_CLASS} />;
}
