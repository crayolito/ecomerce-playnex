"use client";
import Image from "next/image";
import { useState, type ChangeEvent } from "react";
import type { ImageSource } from "../../../../data/home-editable.types";
import { signHomeImageUpload } from "../actions/home";
import {
  ADMIN_DANGER_CTA_CLASS,
  ADMIN_INPUT_CLASS,
  ADMIN_SECONDARY_CTA_CLASS,
} from "../lib/admin-ui";
import { AdminHomeField, type FieldErrors, fieldError } from "./admin-home-fields";
import { AdminUploadIcon } from "./admin-nav-icons";

type AdminHomeImageFieldProps = {
  id: string;
  label: string;
  value: ImageSource | null;
  onChange: (next: ImageSource | null) => void;
  allowNull?: boolean;
  cloudName: string | null;
  errors: FieldErrors;
  path: string;
};

const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
const ASSET_OPTIONS = [
  "/brand/logo.jpeg",
  "/placeholders/slide-gift.svg",
  "/placeholders/slide-stream.svg",
  "/placeholders/slide-mobile.svg",
];

function previewSrc(value: ImageSource, cloudName: string | null): string | null {
  if (value.kind === "asset") return value.path;
  if (value.kind === "external") return value.url;
  if (!cloudName) return null;
  const version = value.version ? `v${value.version}/` : "";
  return `https://res.cloudinary.com/${cloudName}/image/upload/${version}${value.publicId}.${value.format}`;
}

export function AdminHomeImageField({
  id,
  label,
  value,
  onChange,
  allowNull = false,
  cloudName,
  errors,
  path,
}: AdminHomeImageFieldProps) {
  const baseId = id;
  const [kind, setKind] = useState<ImageSource["kind"]>(value?.kind ?? "asset");
  const [url, setUrl] = useState(value?.kind === "external" ? value.url : "https://");
  const [localError, setLocalError] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadDisabled, setUploadDisabled] = useState(false);
  const error = fieldError(errors, path) ?? fieldError(errors, `${path}.path`)
    ?? fieldError(errors, `${path}.url`) ?? fieldError(errors, `${path}.publicId`);
  const shownError = localError ?? uploadError ?? error;
  const src = value ? previewSrc(value, cloudName) : null;

  const loadExternal = () => {
    setLocalError(null);
    if (!url.startsWith("https://")) {
      setLocalError("La URL debe ser https absoluta");
      return;
    }
    const image = new window.Image();
    image.onload = () => {
      if (image.naturalWidth <= 0 || image.naturalHeight <= 0) {
        setLocalError("No se pudieron leer las dimensiones de la imagen");
        return;
      }
      onChange({ kind: "external", url, width: image.naturalWidth, height: image.naturalHeight });
    };
    image.onerror = () => setLocalError("No se pudo cargar la imagen desde la URL");
    image.src = url;
  };

  const uploadFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setUploadError(null);
    if (!ALLOWED_TYPES.includes(file.type as (typeof ALLOWED_TYPES)[number])) {
      setUploadError("Formato no permitido: solo JPG, PNG o WebP");
      return;
    }
    if (file.size > MAX_BYTES) {
      setUploadError("La imagen supera 5 MB");
      return;
    }
    setUploading(true);
    try {
      const signed = await signHomeImageUpload();
      if (!signed.ok) {
        if (signed.error.code === "HOME_UPLOAD_UNAVAILABLE") {
          setUploadDisabled(true);
          setUploadError("Subida deshabilitada: falta configurar Cloudinary. Usá una URL https.");
        } else {
          setUploadError(`No se pudo firmar la subida (${signed.error.code})`);
        }
        return;
      }
      const sig = signed.data;
      const body = new FormData();
      body.set("file", file);
      body.set("api_key", sig.apiKey);
      body.set("timestamp", String(sig.timestamp));
      body.set("signature", sig.signature);
      body.set("folder", sig.folder);
      body.set("allowed_formats", sig.allowedFormats);
      body.set("max_file_size", String(sig.maxBytes));
      if (sig.transformation) body.set("transformation", sig.transformation);
      const response = await fetch(`https://api.cloudinary.com/v1_1/${sig.cloudName}/image/upload`, {
        method: "POST",
        body,
      });
      if (!response.ok) {
        setUploadError("Cloudinary rechazó la subida");
        return;
      }
      const json = (await response.json()) as Record<string, unknown>;
      const secureUrl = typeof json.secure_url === "string" ? json.secure_url : "";
      const publicId = typeof json.public_id === "string" ? json.public_id : "";
      const format = typeof json.format === "string" ? json.format : "";
      const width = typeof json.width === "number" ? json.width : 0;
      const height = typeof json.height === "number" ? json.height : 0;
      const version = typeof json.version === "number" && Number.isInteger(json.version) ? json.version : null;
      if (
        !secureUrl.startsWith(`https://res.cloudinary.com/${sig.cloudName}/`) ||
        !["jpg", "png", "webp"].includes(format) ||
        publicId.length === 0 || publicId.includes("..") ||
        width <= 0 || height <= 0
      ) {
        setUploadError("La respuesta de Cloudinary no coincide con lo esperado");
        return;
      }
      onChange({ kind: "cloudinary", publicId, version, format: format as "jpg" | "png" | "webp", width, height });
    } catch {
      setUploadError("Falló la subida de la imagen");
    } finally {
      setUploading(false);
    }
  };

  return (
    <fieldset className="rounded-lg border border-surface p-3">
      <legend className="px-1 text-sm font-medium text-text">{label}</legend>
      <div className="flex flex-col gap-3">
        <AdminHomeField id={`${baseId}-kind`} label="Origen de imagen">
          <select
            id={`${baseId}-kind`}
            value={kind}
            onChange={(event) => {
              const next = event.target.value as ImageSource["kind"];
              setKind(next);
              setLocalError(null);
              if (next === "asset") onChange({ kind: "asset", path: "/placeholders/slide-gift.svg" });
              else if (next === "external") onChange({ kind: "external", url, width: 1, height: 1 });
              else if (value?.kind !== "cloudinary") onChange(null);
            }}
            className={ADMIN_INPUT_CLASS}
          >
            <option value="asset">Asset local permitido</option>
            <option value="external">URL https</option>
            <option value="cloudinary">Cloudinary (subida)</option>
          </select>
        </AdminHomeField>

        {kind === "asset" ? (
          <AdminHomeField id={`${baseId}-asset`} label="Asset">
            <input
              id={`${baseId}-asset`}
              list={`${baseId}-asset-list`}
              value={value?.kind === "asset" ? value.path : ""}
              onChange={(event) => onChange({ kind: "asset", path: event.target.value })}
              className={ADMIN_INPUT_CLASS}
            />
            <datalist id={`${baseId}-asset-list`}>
              {ASSET_OPTIONS.map((path) => (
                <option key={path} value={path} />
              ))}
            </datalist>
          </AdminHomeField>
        ) : null}

        {kind === "external" ? (
          <AdminHomeField id={`${baseId}-url`} label="URL de imagen https">
            <div className="flex gap-2">
              <input
                id={`${baseId}-url`}
                type="url"
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                className={ADMIN_INPUT_CLASS}
              />
              <button type="button" onClick={loadExternal} className={ADMIN_SECONDARY_CTA_CLASS}>
                Cargar imagen
              </button>
            </div>
          </AdminHomeField>
        ) : null}

        {kind === "cloudinary" ? (
          <AdminHomeField
            id={`${baseId}-file`}
            label="Subir imagen a Cloudinary"
            help={
              uploadDisabled
                ? "Subida deshabilitada por configuración faltante; usá el modo URL https."
                : "JPG, PNG o WebP hasta 5 MB. La subida va directo del navegador a Cloudinary."
            }
          >
            <label
              htmlFor={`${baseId}-file`}
              className={`flex min-h-11 items-center justify-center gap-2 rounded-lg border border-dashed border-surface bg-bg px-4 py-2.5 text-sm font-medium text-text motion-safe:transition-[border-color,background-color] motion-safe:duration-150 motion-safe:ease-out hover:border-action/50 hover:bg-surface/60 focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-action ${
                uploading || uploadDisabled ? "pointer-events-none opacity-50" : "cursor-pointer"
              }`}
            >
              <AdminUploadIcon className="h-4 w-4" />
              <span>{uploading ? "Subiendo…" : "Elegir archivo"}</span>
              <input
                id={`${baseId}-file`}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                disabled={uploading || uploadDisabled}
                onChange={uploadFile}
                className="sr-only"
              />
            </label>
          </AdminHomeField>
        ) : null}

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex aspect-video w-full max-w-xs shrink-0 items-center justify-center overflow-hidden rounded-lg border border-surface bg-bg p-2">
            {src ? (
              <Image
                src={src}
                alt={label}
                width={value && "width" in value ? value.width : 160}
                height={value && "height" in value ? value.height : 100}
                unoptimized
                className="h-full w-full object-contain"
              />
            ) : (
              <p className="px-2 text-center text-sm text-muted">Sin imagen seleccionada</p>
            )}
          </div>
          {allowNull && value ? (
            <button
              type="button"
              onClick={() => onChange(null)}
              className={ADMIN_DANGER_CTA_CLASS}
            >
              Quitar
            </button>
          ) : null}
        </div>
        {shownError ? (
          <p role="alert" className="text-xs text-danger">
            {shownError}
          </p>
        ) : null}
      </div>
    </fieldset>
  );
}
