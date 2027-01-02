"use client";

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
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
  /** Configuración a mostrar: solo la del método dueño de la página. */
  onlyMethod: "binance_pay" | "qr_bob";
  /** Cola «Pagos por confirmar» (QR BOB), cargada en Suspense desde la página. */
  pendingQr?: ReactNode;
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
 * Configuración de pagos dentro del apartado de cada método (U8): credenciales
 * enmascaradas + QR versionado solo de `onlyMethod`. El proof de re-auth vive
 * sólo en memoria (ref) y se consume en cada action; nunca se guarda en
 * storage, DOM oculto ni logs.
 */
export function AdminPaymentConfigView({
  config,
  initialHistory,
  onlyMethod,
  pendingQr,
}: AdminPaymentConfigViewProps) {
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
  const heading =
    onlyMethod === "binance_pay"
      ? "Configuración de Binance Pay"
      : "Configuración de QR Boliviano";
  const showQrSection = onlyMethod === "binance_pay";
  const visibleMethods = config.methods.filter(
    (method) =>
      method.methodCode === onlyMethod &&
      !(method.methodCode === "binance_pay" && method.mode === "fixed_qr"),
  );

  return (
    <section
      data-testid="admin-payment-config"
      aria-label={heading}
      className="space-y-4"
    >
      <header className="space-y-1">
        <h2 className="text-xl font-semibold tracking-tight text-text">
          {heading}
        </h2>
        <p className="text-sm text-muted">
          Credenciales de pasarela enmascaradas y versionado del QR de pago. Cada cambio requiere confirmar tu contraseña.
        </p>
      </header>

      {pendingQr}

      {!config.supportEmailConfigured || !config.cloudinaryConfigured ? (
        <div className="flex flex-col gap-2 rounded-xl border border-surface bg-surface p-4 text-sm text-text">
          {!config.supportEmailConfigured ? (
            <p role="alert" className="text-danger">
              Falta configurar el correo de soporte; guardar o publicar cambios de pagos fallará hasta configurarlo.
            </p>
          ) : null}
          {!config.cloudinaryConfigured ? (
            <p role="alert" className="text-danger">
              Cloudinary no está configurado; la subida del QR está deshabilitada.
            </p>
          ) : null}
        </div>
      ) : null}

      {visibleMethods.length > 0 ? (
      <section className="space-y-4" aria-label="Métodos de pago">
        {visibleMethods
          .map((method) => (
          <article
            key={method.methodCode}
            className="rounded-xl bg-surface p-4 shadow-elevate-sm sm:p-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-xl font-semibold text-text">{method.label}</h2>
                <p className="text-xs uppercase tracking-wide text-muted">
                  {method.methodCode} · {method.currency} · {modeLabel(method)}
                </p>
              </div>
              <div className="text-right text-xs text-muted">
                <p>{method.available ? "Disponible en checkout" : "No disponible en checkout"}</p>
                <p>{qrStatusText(method)}</p>
              </div>
            </div>

            {method.pendingDocumentation ? (
              <p className="mt-3 rounded-lg border border-surface bg-bg px-3 py-2 text-sm text-muted">
                {method.pendingDocumentation}
              </p>
            ) : null}

            {method.mode !== "fixed_qr" && method.source === "environment" ? (
              <p className="mt-3 rounded-lg border border-surface bg-bg px-3 py-2 text-sm text-text">
                Usa variables de entorno legadas ({method.methodCode === "binance_pay" ? "BINANCE_PAY_*" : "entorno"}).
                Guardar una credencial en la base la reemplaza para ese campo.
              </p>
            ) : null}
            {method.mode !== "fixed_qr" && method.source === "unavailable" ? (
              <p role="alert" className="mt-3 rounded-xl border border-danger/40 bg-danger/10 px-3 py-2.5 text-sm leading-relaxed text-danger">
                No se pudieron descifrar las credenciales guardadas (fail-closed); no se muestran secretos ni se permite guardar.
              </p>
            ) : null}

            {method.fields.length === 0 ? (
              <p className="mt-4 text-sm text-muted">
                {method.pendingDocumentation
                  ? "No hay campos de credenciales habilitados para este método."
                  : "Sin campos configurados."}
              </p>
            ) : (
              <ul className="mt-4 space-y-4">
                {method.fields.map((field) => {
                  const key = `${method.methodCode}:${field.fieldKey}`;
                  const value = draftValues[key] ?? "";
                  const error = credentialErrors[key] ?? null;
                  const unavailable = field.source === "unavailable";
                  const inputId = `${qrUploadId}-${key}`;
                  const busy = busyCredentialKey === key;
                  return (
                    <li key={field.fieldKey} className="rounded-lg border border-surface bg-bg p-3">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <label htmlFor={inputId} className="text-sm font-medium text-text">
                          {field.label}
                        </label>
                        <span className="text-xs text-muted">
                          {field.configured ? `Configurada${field.maskedHint ? ` · ${field.maskedHint}` : ""}` : "Sin configurar"}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-muted">
                        Origen: {SOURCE_LABEL[field.source]}
                        {field.updatedAt ? ` · actualizada ${formatShortDateTime(field.updatedAt)}` : ""}
                        {field.updatedBy ? ` · por ${field.updatedBy}` : ""}
                      </p>
                      <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                        <input
                          id={inputId}
                          name={`credential-${method.methodCode}-${field.fieldKey}`}
                          type="password"
                          autoComplete="off"
                          value={value}
                          onChange={(event) =>
                            setDraftValues((previous) => ({ ...previous, [key]: event.target.value }))
                          }
                          disabled={unavailable || busy}
                          placeholder="Nuevo valor (nunca se muestra el actual)"
                          aria-invalid={error !== null}
                          aria-describedby={error ? `${inputId}-error` : undefined}
                          className={ADMIN_INPUT_CLASS}
                        />
                        <button
                          type="button"
                          onClick={() => void handleSaveCredential(method, field)}
                          disabled={unavailable || busy || value.trim().length === 0}
                          className={ADMIN_SECONDARY_CTA_CLASS}
                        >
                          {busy ? "Guardando…" : "Guardar"}
                        </button>
                      </div>
                      {error ? (
                        <div id={`${inputId}-error`} role="alert" className="mt-2 text-sm text-danger">
                          <p className="font-medium">
                            {error.code}: {error.title}
                          </p>
                          {error.detail ? <p className="text-text">{error.detail}</p> : null}
                          {error.passwordNotSet ? (
                            <Link href="/recuperar-contrasena" className={ADMIN_LINK_CLASS}>
                              Ir a recuperar o crear contraseña
                            </Link>
                          ) : null}
                          {error.retryAfterSec ? <p>Podés reintentar en {error.retryAfterSec} s.</p> : null}
                          {error.correlationId ? <p className="text-xs text-muted">ref. {error.correlationId}</p> : null}
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
            <p role="status" aria-live="polite" className="mt-2 text-xs text-muted">
              {credentialAnnouncement}
            </p>
          </article>
        ))}
      </section>
      ) : null}

      {showQrSection ? (
      <section
        data-testid="admin-payment-qr"
        aria-labelledby={`${qrUploadId}-qr-title`}
        className="space-y-4 rounded-xl bg-surface p-4 shadow-elevate-sm sm:p-5"
      >
        <div>
          <h2 id={`${qrUploadId}-qr-title`} className="text-xl font-semibold text-text">
            QR fijo de Binance Pay
          </h2>
          <p className="text-sm text-muted">
            Subí un QR nuevo (JPG o PNG, hasta 5 MB) para crear un borrador. Publicar o restaurar verifica los bytes en el servidor.
          </p>
        </div>

        {config.methods.some((method) => method.methodCode === "binance_pay" && method.mode === "fixed_qr") ? (
          <div
            data-testid="admin-payment-credentials-env"
            className="space-y-1 rounded-lg border border-surface bg-bg px-3 py-2 text-sm text-text"
          >
            <p>
              Las credenciales de Binance se configuran solo en el entorno del servidor (.env) por el desarrollador; no se cargan desde el admin.
            </p>
            <p className="text-xs text-muted">
              API SAPI de Binance (verificación automática de pagos):{" "}
              {config.binanceSapiConfigured
                ? "configurada en el entorno"
                : "sin configurar en el entorno"}
              .
            </p>
          </div>
        ) : null}

        {publishedVersion > 0 ? (
          <div
            data-testid="admin-payment-qr-published"
            className="flex flex-wrap items-center gap-4 rounded-lg border border-surface bg-bg p-3"
          >
            {/* Preview admin-only: la URL pasa por la ruta protegida no-store/noindex. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={paymentQrPreviewUrl("binance_pay", publishedVersion)}
              width={192}
              height={192}
              alt={`QR publicado vigente de Binance Pay (versión ${publishedVersion})`}
              decoding="async"
              className="h-48 w-48 rounded-lg border border-surface bg-bg object-contain"
            />
            <div className="space-y-1 text-sm">
              <p className="font-medium text-text">QR publicado vigente · v{publishedVersion}</p>
              <p className="text-xs text-muted">
                Esta es la imagen que ve el comprador en el checkout. Se sirve por la ruta admin protegida.
              </p>
            </div>
          </div>
        ) : null}

        <ImageField
          id={`${qrUploadId}-qr-image`}
          label="Imagen del QR (JPG o PNG)"
          description="Solo Cloudinary; formatos admitidos jpg/png, 256 a 4096 px y hasta 5 MB."
          mode="cloudinary-only"
          value={qrImage.value}
          alt={qrImage.alt}
          requireAlt={false}
          constraints={QR_CONSTRAINTS}
          disabled={qrDisabled}
          signUpload={handleSignUpload}
          onChange={(next) => setQrImage(next)}
          onBusyChange={setQrUploadBusy}
          onValidityChange={setQrImageValid}
        />

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <button
            type="button"
            onClick={() => void handleAttach()}
            disabled={qrDisabled || !qrImageValid || qrImage.value?.kind !== "cloudinary"}
            className={ADMIN_CTA_CLASS}
          >
            {qrBusy === "attach" ? "Adjuntando…" : "Adjuntar versión"}
          </button>
          {qrUploadBusy ? <span className="text-xs text-muted">Subiendo imagen…</span> : null}
        </div>

        {qrError ? (
          <div role="alert" className="rounded-xl border border-danger/40 bg-danger/10 px-3 py-2.5 text-sm leading-relaxed text-danger">
            <p className="font-medium">
              {qrError.code}: {qrError.title}
            </p>
            {qrError.detail ? <p className="text-text">{qrError.detail}</p> : null}
            {qrError.retryAfterSec ? <p>Podés reintentar en {qrError.retryAfterSec} s.</p> : null}
            {qrError.correlationId ? <p className="text-xs text-muted">ref. {qrError.correlationId}</p> : null}
          </div>
        ) : null}
        <p role="status" aria-live="polite" className="text-sm text-text">
          {qrNotice}
        </p>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-text">Historial de versiones</h3>
            <span className="text-xs text-muted">
              {binance ? qrStatusText(binance) : "Sin versiones todavía."}
            </span>
          </div>
          {historyError ? (
            <div role="alert" className="text-sm text-danger">
              {historyError.code}: {historyError.title}
              {historyError.correlationId ? ` · ref. ${historyError.correlationId}` : ""}
            </div>
          ) : null}
          {history === null && historyLoading ? (
            <p className="text-sm text-muted">Cargando historial…</p>
          ) : null}
          {history && history.items.length === 0 ? (
            <p className="text-sm text-muted">Sin versiones todavía.</p>
          ) : null}
          {history && history.items.length > 0 ? (
            <ul className="space-y-2">
              {history.items.map((item) => {
                const busy = qrBusy !== null;
                return (
                  <li key={item.id} className="rounded-lg border border-surface bg-bg p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="space-y-0.5">
                        <p className="font-medium text-text">
                          v{item.version} · {item.status === "published" ? "Publicada" : item.status === "draft" ? "Borrador" : "Archivada"}
                        </p>
                        <p className="text-xs text-muted">
                          {item.format.toUpperCase()} · {item.width}×{item.height} · {formatBytes(item.bytes)} · creada {formatShortDateTime(item.createdAt)}
                          {item.createdByLabel ? ` por ${item.createdByLabel}` : ""}
                          {item.publishedAt ? ` · publicada ${formatShortDateTime(item.publishedAt)}` : ""}
                          {item.archivedAt ? ` · archivada ${formatShortDateTime(item.archivedAt)}` : ""}
                        </p>
                        <p className="font-mono text-xs text-muted">sha256 {item.sha256Hex.slice(0, 16)}…</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setPreviewVersion((current) => (current === item.version ? null : item.version))}
                          className={ADMIN_SECONDARY_CTA_CLASS}
                        >
                          {previewVersion === item.version ? "Ocultar preview" : "Previsualizar"}
                        </button>
                        {item.status === "draft" ? (
                          <button
                            type="button"
                            onClick={() => void handlePublish(item)}
                            disabled={busy}
                            className={ADMIN_CTA_CLASS}
                          >
                            {qrBusy === "publish" ? "Publicando…" : "Publicar"}
                          </button>
                        ) : null}
                        {item.status === "archived" ? (
                          <button
                            type="button"
                            onClick={() => void handleRollback(item)}
                            disabled={busy}
                            className={ADMIN_CTA_CLASS}
                          >
                            {qrBusy === "rollback" ? "Restaurando…" : "Restaurar esta versión"}
                          </button>
                        ) : null}
                      </div>
                    </div>
                    {previewVersion === item.version ? (
                      <div className="mt-2">
                        {/* Preview admin-only: la URL pasa por la ruta protegida no-store/noindex. */}
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={paymentQrPreviewUrl("binance_pay", item.version)}
                          width={160}
                          height={160}
                          alt={`Previsualización admin del QR versión ${item.version}`}
                          loading="lazy"
                          decoding="async"
                          className="h-40 w-40 rounded-lg border border-surface bg-bg object-contain"
                        />
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : null}
          {history?.nextCursor ? (
            <button
              type="button"
              onClick={() => void loadHistory(history.nextCursor ?? undefined)}
              disabled={historyLoading}
              className={ADMIN_SECONDARY_CTA_CLASS}
            >
              {historyLoading ? "Cargando…" : "Ver más"}
            </button>
          ) : null}
        </div>
      </section>
      ) : null}

      <AdminReauthModal
        open={reauthPrompt !== null}
        scope={reauthPrompt?.scope ?? "payment_credential:write"}
        description={reauthPrompt?.description ?? ""}
        onClose={cancelReauth}
        onSuccess={finishReauth}
      />
    </section>
  );
}
