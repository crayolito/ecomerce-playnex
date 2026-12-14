import type { ChangeEvent, SyntheticEvent } from "react";
import {
  imageFieldCtaPrimary,
  imageFieldCtaSecondary,
  imageFieldInput,
  imageFieldPreviewContainer,
  imageFieldProgressBar,
  imageFieldProgressTrack,
  imageFieldToggleActive,
  imageFieldToggleInactive,
} from "./image-field-styles";

export type ImageSource = "upload" | "url";

export function SourceToggle(props: {
  source: ImageSource;
  disabled: boolean;
  onSourceChange: (source: ImageSource) => void;
}) {
  const { source, disabled, onSourceChange } = props;
  return (
    <div
      role="group"
      aria-label="Origen de la imagen"
      className="flex flex-col gap-2 sm:flex-row"
    >
      <button
        type="button"
        aria-pressed={source === "upload"}
        disabled={disabled}
        onClick={() => onSourceChange("upload")}
        className={source === "upload" ? imageFieldToggleActive : imageFieldToggleInactive}
      >
        Subir archivo
      </button>
      <button
        type="button"
        aria-pressed={source === "url"}
        disabled={disabled}
        onClick={() => onSourceChange("url")}
        className={source === "url" ? imageFieldToggleActive : imageFieldToggleInactive}
      >
        Pegar URL
      </button>
    </div>
  );
}

export function UploadTrigger(props: {
  inputId: string;
  accept: string;
  disabled: boolean;
  invalid: boolean;
  describedBy?: string;
  onFileChange: (event: ChangeEvent<HTMLInputElement>) => void;
}) {
  const { inputId, accept, disabled, invalid, describedBy, onFileChange } = props;
  return (
    <div className="flex flex-col gap-2">
      <input
        id={inputId}
        type="file"
        accept={accept}
        disabled={disabled}
        onChange={onFileChange}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        className="peer sr-only"
      />
      <label
        htmlFor={inputId}
        className={`${imageFieldCtaPrimary} cursor-pointer peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-action ${
          disabled ? "pointer-events-none opacity-60" : ""
        }`}
      >
        Elegir imagen
      </label>
    </div>
  );
}

export function UrlControls(props: {
  inputId: string;
  helpId: string;
  value: string;
  disabled: boolean;
  invalid: boolean;
  describedBy?: string;
  onUrlChange: (next: string) => void;
  onPreview: () => void;
}) {
  const { inputId, helpId, value, disabled, invalid, describedBy, onUrlChange, onPreview } = props;
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={inputId} className="text-sm font-medium text-text">
        URL de la imagen
      </label>
      <input
        id={inputId}
        type="url"
        inputMode="url"
        autoComplete="url"
        spellCheck={false}
        value={value}
        disabled={disabled}
        onChange={(event) => onUrlChange(event.currentTarget.value)}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        placeholder="https://cdn.example.com/imagen.png"
        className={imageFieldInput}
      />
      <p id={helpId} className="text-sm text-muted">
        La imagen se carga desde un servidor de terceros que verá la IP de quien la mire; para
        evitar dependencias y riesgos, preferí subirla a Cloudinary.
      </p>
      <button
        type="button"
        disabled={disabled}
        onClick={onPreview}
        className={imageFieldCtaPrimary}
      >
        Ver vista previa
      </button>
    </div>
  );
}

export function AltField(props: {
  id: string;
  helpId: string;
  errorId: string;
  value: string;
  disabled: boolean;
  invalid: boolean;
  errorMessage: string | null;
  describedBy?: string;
  onAltChange: (next: string) => void;
}) {
  const { id, helpId, errorId, value, disabled, invalid, errorMessage, describedBy, onAltChange } =
    props;
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-sm font-medium text-text">
        Texto alternativo
      </label>
      <input
        id={id}
        type="text"
        value={value}
        maxLength={160}
        disabled={disabled}
        onChange={(event) => onAltChange(event.currentTarget.value)}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        placeholder="Describí la imagen"
        className={imageFieldInput}
      />
      <p id={helpId} className="text-sm text-muted">
        Describí la imagen para lectores de pantalla.
      </p>
      {errorMessage ? (
        <p id={errorId} role="alert" className="text-sm text-danger">
          {errorMessage}
        </p>
      ) : null}
    </div>
  );
}

export function MediaPreview(props: {
  src: string | null;
  alt: string;
  busy: boolean;
  uploading: boolean;
  progress: number | null;
  emptyCopy: string;
  disabled: boolean;
  onCancel: () => void;
  onImageLoad: (event: SyntheticEvent<HTMLImageElement>) => void;
  onImageError: () => void;
}) {
  const { src, alt, busy, uploading, progress, emptyCopy, disabled, onCancel } = props;
  return (
    <div className={imageFieldPreviewContainer}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- preview de URL arbitraria validada sin optimizer/fetch server-side
        <img
          src={src}
          alt={alt}
          referrerPolicy="no-referrer"
          decoding="async"
          className="h-full w-full object-contain"
          onLoad={props.onImageLoad}
          onError={props.onImageError}
        />
      ) : null}
      {!src && !busy ? (
        <div className="flex h-full items-center justify-center p-4 text-center text-sm text-muted">
          {emptyCopy}
        </div>
      ) : null}
      {busy ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-bg/70 p-4">
          <span
            aria-hidden="true"
            className="h-6 w-6 animate-spin rounded-full border-2 border-surface border-t-action motion-reduce:animate-none"
          />
          {uploading ? (
            <>
              <p className="text-sm tabular-nums text-text">
                {progress === null ? "Procesando…" : `${progress}%`}
              </p>
              <div
                role="progressbar"
                aria-label="Subiendo imagen"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progress ?? undefined}
                className={imageFieldProgressTrack}
              >
                <div
                  className={imageFieldProgressBar}
                  style={{ width: `${progress ?? 0}%` }}
                />
              </div>
              <button
                type="button"
                onClick={onCancel}
                disabled={disabled}
                className={imageFieldCtaSecondary}
              >
                Cancelar
              </button>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
