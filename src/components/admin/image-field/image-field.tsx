"use client";

import { useId } from "react";
import { imageFieldErrorMessage } from "./codes";
import {
  AltField,
  MediaPreview,
  SourceToggle,
  UploadTrigger,
  UrlControls,
} from "./image-field-controls";
import { imageFieldCtaDanger, imageFieldCtaSecondary } from "./image-field-styles";
import type { ImageFieldProps } from "./types";
import { useImageFieldState } from "./use-image-field-state";

export function ImageField(props: ImageFieldProps) {
  const { value, mode = "upload-or-url" } = props;
  const valueKey =
    value === null
      ? "null"
      : value.kind === "cloudinary"
        ? `cloudinary:${value.publicId}:${value.secureUrl}`
        : `external:${value.url}`;
  return <ImageFieldInner key={`${mode}:${valueKey}`} {...props} />;
}

function ImageFieldInner(props: ImageFieldProps) {
  const { label, description, alt, disabled = false, id } = props;
  const state = useImageFieldState(props);
  const generatedId = useId();
  const baseId = id ?? generatedId;
  const fileId = `${baseId}-file`;
  const urlId = `${baseId}-url`;
  const urlHelpId = `${baseId}-url-help`;
  const altId = `${baseId}-alt`;
  const altHelpId = `${baseId}-alt-help`;
  const altErrorId = `${baseId}-alt-error`;
  const errorId = `${baseId}-error`;
  const descriptionId = `${baseId}-description`;
  const displayedError = state.displayedError;
  const altErrorCode = state.altErrorCode;
  const fieldsetDescribedBy =
    [description ? descriptionId : null, displayedError ? errorId : null]
      .filter(Boolean)
      .join(" ") || undefined;
  const urlDescribedBy =
    [description ? descriptionId : null, urlHelpId, displayedError ? errorId : null]
      .filter(Boolean)
      .join(" ") || undefined;
  const fileDescribedBy =
    [description ? descriptionId : null, displayedError ? errorId : null]
      .filter(Boolean)
      .join(" ") || undefined;
  const altDescribedBy =
    [description ? descriptionId : null, altHelpId, altErrorCode ? altErrorId : null]
      .filter(Boolean)
      .join(" ") || undefined;

  return (
    <fieldset
      id={baseId}
      disabled={disabled}
      aria-describedby={fieldsetDescribedBy}
      className="flex flex-col gap-3"
    >
      <legend className="text-sm font-medium text-text">{label}</legend>
      {description ? (
        <p id={descriptionId} className="text-sm text-muted">
          {description}
        </p>
      ) : null}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:gap-4">
        <div className="w-full sm:w-64 sm:shrink-0">
          <MediaPreview
            src={state.displaySrc}
            alt={alt}
            busy={state.busy}
            uploading={state.status === "uploading"}
            progress={state.progress}
            emptyCopy={state.emptyCopy}
            disabled={disabled}
            onCancel={state.onCancel}
            onImageLoad={state.onImageLoad}
            onImageError={state.onImageError}
          />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <p role="status" aria-live="polite" className="text-sm text-muted">
            {state.statusText}
          </p>
          {displayedError ? (
            <div
              role="alert"
              id={errorId}
              className="rounded-lg border border-danger bg-danger/10 p-3 text-sm text-danger"
            >
              <p>{imageFieldErrorMessage(displayedError.code)}</p>
              <p className="text-xs">
                Código: {displayedError.code}
                {displayedError.correlationId ? ` · Ref: ${displayedError.correlationId}` : ""}
              </p>
            </div>
          ) : null}
          {state.hasValue && !state.busy ? (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={disabled}
                onClick={state.onReplace}
                className={imageFieldCtaSecondary}
              >
                Reemplazar
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={state.onRemove}
                className={imageFieldCtaDanger}
              >
                Quitar
              </button>
            </div>
          ) : null}
          {state.showControls ? (
            <div className="flex flex-col gap-3">
              {state.cloudinaryOnly ? (
                <p className="text-sm text-muted">Solo se permite subir a Cloudinary.</p>
              ) : (
                <SourceToggle
                  source={state.source}
                  disabled={disabled || state.busy}
                  onSourceChange={state.onSourceChange}
                />
              )}
              {state.showUrl ? (
                <UrlControls
                  inputId={urlId}
                  helpId={urlHelpId}
                  value={state.urlDraft}
                  disabled={disabled || state.busy}
                  invalid={displayedError !== null}
                  describedBy={urlDescribedBy}
                  onUrlChange={state.onUrlChange}
                  onPreview={state.onPreview}
                />
              ) : (
                <UploadTrigger
                  inputId={fileId}
                  accept={state.accept}
                  disabled={disabled || state.busy}
                  invalid={displayedError !== null}
                  describedBy={fileDescribedBy}
                  onFileChange={state.onFileChange}
                />
              )}
            </div>
          ) : null}
          <AltField
            id={altId}
            helpId={altHelpId}
            errorId={altErrorId}
            value={alt}
            disabled={disabled}
            invalid={altErrorCode !== null}
            errorMessage={altErrorCode ? imageFieldErrorMessage(altErrorCode) : null}
            describedBy={altDescribedBy}
            onAltChange={state.onAltChange}
          />
        </div>
      </div>
    </fieldset>
  );
}
