"use client";
import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type SyntheticEvent,
} from "react";
import { ABORTED, IMAGE_BROKEN, ImageFieldFailure } from "./codes";
import type { ImageSource } from "./image-field-controls";
import {
  BUSY_COPY,
  buildAccept,
  extractCorrelationId,
  readImageDimensions,
  type ImageFieldFieldError,
  type ImageFieldStatus,
} from "./image-field-helpers";
import type {
  ImageFieldProps,
  ImageFieldValue,
  SignUploadResult,
} from "./types";
import { uploadToCloudinary } from "./upload-to-cloudinary";
import {
  isValueAllowedForMode,
  validateAlt,
  validateDimensions,
  validateExternalImageUrl,
  validateImageFileMetadata,
  validateUploadSignature,
} from "./validate-image";
export function useImageFieldState(props: ImageFieldProps) {
  const {
    value,
    alt,
    onChange,
    mode = "upload-or-url",
    requireAlt = true,
    constraints,
    disabled = false,
    signUpload,
    onBusyChange,
    onValidityChange,
  } = props;
  const [status, setStatus] = useState<ImageFieldStatus>("idle");
  const [error, setError] = useState<ImageFieldFieldError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [source, setSource] = useState<ImageSource>("upload");
  const [showPicker, setShowPicker] = useState(false);
  const [urlDraft, setUrlDraft] = useState("");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [localPreview, setLocalPreview] = useState<string | null>(null);
  const seqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const pendingPreviewRef = useRef<{ seq: number; url: string } | null>(null);
  const cloudinaryOnly = mode === "cloudinary-only";
  const busy =
    status === "validating" ||
    status === "signing" ||
    status === "uploading" ||
    status === "previewing";
  const hasValue = value !== null;
  const allowedValue = hasValue && isValueAllowedForMode(value, mode) ? value : null;
  const modeInvalid = hasValue && allowedValue === null;
  const altValidation = validateAlt(alt, { hasImage: hasValue, requireAlt });
  const altErrorCode = hasValue && !altValidation.ok ? altValidation.code : null;
  const valid = !modeInvalid && altValidation.ok;
  const displayedError: ImageFieldFieldError | null = modeInvalid
    ? { code: "IMAGE_URL_NOT_ALLOWED" }
    : error;
  const valueSrc =
    allowedValue === null
      ? null
      : allowedValue.kind === "cloudinary"
        ? allowedValue.secureUrl
        : allowedValue.url;
  const displaySrc = localPreview ?? previewUrl ?? valueSrc;
  const emptyCopy = modeInvalid
    ? "La imagen externa no está permitida en este modo."
    : cloudinaryOnly
      ? "Subí una imagen a Cloudinary."
      : "Subí una imagen a Cloudinary o pegá una URL HTTPS.";
  const showControls = !hasValue || showPicker;
  const showUrl = !cloudinaryOnly && source === "url";
  const accept = buildAccept(constraints);
  const statusText = busy ? (BUSY_COPY[status] ?? "") : (notice ?? "");
  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);
  useEffect(() => {
    onValidityChange?.(valid);
  }, [valid, onValidityChange]);
  useEffect(
    () => () => {
      seqRef.current += 1;
      abortRef.current?.abort();
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
    },
    [],
  );
  function clearObjectUrl() {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
  }
  function cancelPending() {
    seqRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    pendingPreviewRef.current = null;
    clearObjectUrl();
    setLocalPreview(null);
    setPreviewUrl(null);
    setProgress(null);
    setError(null);
    setStatus("idle");
    setNotice("Subida cancelada.");
  }
  async function startUpload(file: File) {
    const seq = ++seqRef.current;
    abortRef.current?.abort();
    abortRef.current = null;
    pendingPreviewRef.current = null;
    clearObjectUrl();
    setLocalPreview(null);
    setPreviewUrl(null);
    setError(null);
    setNotice(null);
    setProgress(null);
    setShowPicker(false);
    setStatus("validating");
    const metadata = validateImageFileMetadata(
      { mimeType: file.type, byteSize: file.size },
      constraints,
    );
    if (!metadata.ok) {
      setError({ code: metadata.code });
      setStatus("error");
      return;
    }
    const objectUrl = URL.createObjectURL(file);
    objectUrlRef.current = objectUrl;
    setLocalPreview(objectUrl);
    const dims = await readImageDimensions(objectUrl);
    if (seqRef.current !== seq) return;
    if (dims === null) {
      clearObjectUrl();
      setLocalPreview(null);
      setError({ code: "IMAGE_DIMENSIONS_INVALID" });
      setStatus("error");
      return;
    }
    const dimensionValidation = validateDimensions(dims, constraints);
    if (!dimensionValidation.ok) {
      clearObjectUrl();
      setLocalPreview(null);
      setError({ code: dimensionValidation.code });
      setStatus("error");
      return;
    }
    if (!signUpload) {
      clearObjectUrl();
      setLocalPreview(null);
      setError({ code: "IMAGE_UPLOAD_NOT_CONFIGURED" });
      setStatus("error");
      return;
    }
    setStatus("signing");
    let result: SignUploadResult;
    try {
      result = await signUpload();
    } catch {
      if (seqRef.current !== seq) return;
      clearObjectUrl();
      setLocalPreview(null);
      setError({ code: "IMAGE_SERVER_ERROR" });
      setStatus("error");
      return;
    }
    if (seqRef.current !== seq) return;
    const signature = validateUploadSignature(result);
    if (!signature.ok) {
      clearObjectUrl();
      setLocalPreview(null);
      setError({ code: signature.code, correlationId: extractCorrelationId(result) });
      setStatus("error");
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setStatus("uploading");
    try {
      const uploaded = await uploadToCloudinary({
        file,
        signature: signature.value,
        constraints,
        signal: controller.signal,
        onProgress: (percent) => {
          if (seqRef.current === seq) setProgress(percent);
        },
      });
      if (seqRef.current !== seq) return;
      abortRef.current = null;
      clearObjectUrl();
      setLocalPreview(null);
      setProgress(null);
      setError(null);
      setNotice(null);
      setStatus("committed");
      setShowPicker(false);
      onChange({ value: uploaded, alt });
    } catch (failure: unknown) {
      if (seqRef.current !== seq) return;
      abortRef.current = null;
      clearObjectUrl();
      setLocalPreview(null);
      setProgress(null);
      const code = failure instanceof ImageFieldFailure ? failure.code : "IMAGE_UPLOAD_FAILED";
      if (code === ABORTED) {
        setError(null);
        setNotice("Subida cancelada.");
        setStatus("idle");
        return;
      }
      setError({ code });
      setStatus("error");
    }
  }
  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file || disabled) return;
    void startUpload(file);
  }
  function handleUrlPreview() {
    if (disabled || busy) return;
    setError(null);
    setNotice(null);
    const raw = urlDraft.trim();
    const validation = validateExternalImageUrl(raw, {
      maxUrlLength: constraints?.maxUrlLength,
      mode,
    });
    if (!validation.ok) {
      setError({ code: validation.code });
      setStatus("error");
      return;
    }
    const seq = ++seqRef.current;
    abortRef.current?.abort();
    abortRef.current = null;
    pendingPreviewRef.current = { seq, url: validation.value };
    setPreviewUrl(validation.value);
    setProgress(null);
    setStatus("previewing");
  }
  function handleImageLoad(event: SyntheticEvent<HTMLImageElement>) {
    const pending = pendingPreviewRef.current;
    if (!pending || seqRef.current !== pending.seq) return;
    pendingPreviewRef.current = null;
    const image = event.currentTarget;
    const dimensionValidation = validateDimensions(
      { width: image.naturalWidth, height: image.naturalHeight },
      constraints,
    );
    if (!dimensionValidation.ok) {
      setPreviewUrl(null);
      setError({ code: dimensionValidation.code });
      setStatus("error");
      return;
    }
    const nextValue: ImageFieldValue = {
      kind: "external",
      url: pending.url,
      width: dimensionValidation.value.width,
      height: dimensionValidation.value.height,
    };
    setPreviewUrl(null);
    setError(null);
    setNotice("Vista previa lista.");
    setStatus("committed");
    onChange({ value: nextValue, alt });
  }
  function handleImageError() {
    const pending = pendingPreviewRef.current;
    if (pending && seqRef.current === pending.seq) {
      pendingPreviewRef.current = null;
      setPreviewUrl(null);
      setError({ code: IMAGE_BROKEN });
      setStatus("error");
      return;
    }
    if (allowedValue !== null && !localPreview) {
      setError((current) => (current?.code === IMAGE_BROKEN ? current : { code: IMAGE_BROKEN }));
    }
  }
  function handleRemove() {
    if (disabled || busy) return;
    seqRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    pendingPreviewRef.current = null;
    clearObjectUrl();
    setLocalPreview(null);
    setPreviewUrl(null);
    setProgress(null);
    setError(null);
    setNotice(null);
    setShowPicker(false);
    setStatus("idle");
    onChange({ value: null, alt: "" });
  }
  function handleReplace() {
    if (disabled || busy) return;
    setError(null);
    setNotice(null);
    setShowPicker(true);
  }
  function handleSourceChange(next: ImageSource) {
    if (disabled || busy) return;
    seqRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    pendingPreviewRef.current = null;
    clearObjectUrl();
    setLocalPreview(null);
    setPreviewUrl(null);
    setProgress(null);
    setError(null);
    setNotice(null);
    setStatus("idle");
    setSource(next);
  }
  function handleAltChange(next: string) {
    onChange({ value: allowedValue, alt: next });
  }
  return {
    hasValue,
    status,
    busy,
    progress,
    source,
    urlDraft,
    displaySrc,
    emptyCopy,
    showControls,
    showUrl,
    cloudinaryOnly,
    accept,
    statusText,
    displayedError,
    altErrorCode,
    onFileChange: handleFileChange,
    onUrlChange: setUrlDraft,
    onPreview: handleUrlPreview,
    onImageLoad: handleImageLoad,
    onImageError: handleImageError,
    onCancel: cancelPending,
    onRemove: handleRemove,
    onReplace: handleReplace,
    onSourceChange: handleSourceChange,
    onAltChange: handleAltChange,
  };
}
