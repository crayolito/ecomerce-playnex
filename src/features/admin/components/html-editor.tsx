"use client";

import { useId, useRef, useState } from "react";
import { CLOUDINARY_IMAGE_MAX_BYTES, PAGE_HTML_MAX_BYTES } from "../../../lib/html/constants";
import { defaultTitleForCode } from "../../../lib/errors/codes";
import { signContentImageUploadAction } from "../actions/content-image";
import { ADMIN_INPUT_CLASS, ADMIN_SECONDARY_CTA_CLASS } from "../lib/admin-ui";
import {
  imageMarkup,
  insertIntoValue,
  isHttpsImageUrl,
  toolbarMarkup,
  type EditorToolbarAction,
} from "../lib/html-editor-insert";

type HtmlEditorProps = {
  value: string;
  onChange: (value: string) => void;
  maxBytes?: number;
  id?: string;
  label?: string;
  disabled?: boolean;
  pageId?: string;
};

type CloudinarySigned = {
  cloudName: string;
  apiKey: string;
  timestamp: number;
  signature: string;
  folder: string;
  allowedFormats: string;
  maxFileSize: number;
  transformation?: string;
};

const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif"] as const;
const TOOLBAR_BUTTON_CLASS =
  "inline-flex min-h-9 items-center justify-center rounded-md border border-surface bg-bg px-2.5 text-xs font-medium text-text hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:cursor-not-allowed disabled:opacity-50";

const TOOLBAR: ReadonlyArray<{ action: EditorToolbarAction; label: string }> = [
  { action: "h2", label: "Título" },
  { action: "p", label: "Párrafo" },
  { action: "b", label: "Negrita" },
  { action: "i", label: "Cursiva" },
  { action: "ul", label: "Lista" },
  { action: "ol", label: "Lista numerada" },
  { action: "a", label: "Enlace" },
  { action: "blockquote", label: "Cita" },
  { action: "code", label: "Código" },
  { action: "table", label: "Tabla" },
  { action: "hr", label: "Separador" },
];

/** Editor de contenido reutilizable (admin páginas y productos). El servidor valida al guardar. */
export function HtmlEditor({
  value,
  onChange,
  maxBytes = PAGE_HTML_MAX_BYTES,
  id,
  label = "Contenido HTML",
  disabled = false,
  pageId,
}: HtmlEditorProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [urlPanel, setUrlPanel] = useState(false);
  const [imageUrl, setImageUrl] = useState("");
  const [imageAlt, setImageAlt] = useState("");

  const bytes = new TextEncoder().encode(value).length;
  const overLimit = bytes > maxBytes;
  const locked = disabled || uploading;

  const insertMarkup = (markup: string) => {
    const textarea = textareaRef.current;
    const start = textarea?.selectionStart ?? value.length;
    const end = textarea?.selectionEnd ?? value.length;
    const next = insertIntoValue(value, start, end, markup);
    onChange(next.value);
    requestAnimationFrame(() => {
      const current = textareaRef.current;
      if (!current) return;
      current.focus();
      current.setSelectionRange(next.selectionStart, next.selectionEnd);
    });
  };

  const applyToolbar = (action: EditorToolbarAction) => {
    const textarea = textareaRef.current;
    const start = textarea?.selectionStart ?? value.length;
    const end = textarea?.selectionEnd ?? value.length;
    const selected = value.slice(start, end);
    insertMarkup(toolbarMarkup(action, selected));
  };

  const insertUrl = () => {
    setError(null);
    const trimmed = imageUrl.trim();
    if (!isHttpsImageUrl(trimmed)) {
      setError("Ingresá una dirección de imagen que empiece con https://.");
      return;
    }
    insertMarkup(imageMarkup(trimmed, imageAlt.trim()));
    setImageUrl("");
    setImageAlt("");
    setUrlPanel(false);
  };

  const onFileSelected = async (file: File | null) => {
    if (!file) return;
    setError(null);
    if (!(ACCEPTED_TYPES as readonly string[]).includes(file.type)) {
      setError(`${defaultTitleForCode("IMAGE_TYPE_NOT_ALLOWED")} (jpg, png, webp o avif).`);
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }
    if (file.size > CLOUDINARY_IMAGE_MAX_BYTES) {
      setError(defaultTitleForCode("IMAGE_TOO_LARGE"));
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }
    setUploading(true);
    try {
      const result = await signContentImageUploadAction(pageId ? { pageId } : {});
      if (!result.ok) {
        if (result.error.code === "IMAGE_UPLOAD_NOT_CONFIGURED") {
          setError("La subida de imágenes no está configurada. Podés insertar una imagen con URL https.");
        } else {
          setError(
            `${result.error.code}: ${defaultTitleForCode(result.error.code)} · ref. ${result.error.correlationId}`,
          );
        }
        return;
      }
      const signed = result.data as CloudinarySigned;
      const form = new FormData();
      form.append("file", file);
      form.append("api_key", signed.apiKey);
      form.append("timestamp", String(signed.timestamp));
      form.append("signature", signed.signature);
      form.append("folder", signed.folder);
      form.append("allowed_formats", signed.allowedFormats);
      form.append("max_file_size", String(signed.maxFileSize));
      if (signed.transformation) form.append("transformation", signed.transformation);
      const response = await fetch(
        `https://api.cloudinary.com/v1_1/${encodeURIComponent(signed.cloudName)}/image/upload`,
        { method: "POST", body: form },
      );
      const payload: unknown = await response.json();
      const secureUrl =
        typeof payload === "object" && payload !== null && "secure_url" in payload
          ? (payload as { secure_url?: unknown }).secure_url
          : undefined;
      if (!response.ok || typeof secureUrl !== "string" || !isHttpsImageUrl(secureUrl)) {
        setError("No se pudo subir la imagen. Intentá de nuevo o insertá una URL https.");
        return;
      }
      insertMarkup(imageMarkup(secureUrl, ""));
    } catch {
      setError("No se pudo subir la imagen. Intentá de nuevo o insertá una URL https.");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  return (
    <div className="flex flex-col gap-2" data-testid="html-editor">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={fieldId} className="text-sm font-medium text-text">
          {label}
        </label>
        <p
          data-testid="html-editor-bytes"
          className={`text-xs ${overLimit ? "text-danger" : "text-muted"}`}
          aria-live="polite"
        >
          {overLimit ? "El contenido es demasiado largo" : "Extensión dentro del límite"}
        </p>
      </div>

      <div role="toolbar" aria-label="Formato del contenido" className="flex flex-wrap gap-1.5">
        {TOOLBAR.map((item) => (
          <button
            key={item.action}
            type="button"
            className={TOOLBAR_BUTTON_CLASS}
            disabled={locked}
            onClick={() => applyToolbar(item.action)}
            aria-label={item.label}
          >
            {item.label}
          </button>
        ))}
        <button
          type="button"
          className={TOOLBAR_BUTTON_CLASS}
          disabled={locked}
          onClick={() => setUrlPanel((open) => !open)}
          aria-expanded={urlPanel}
        >
          Insertar URL https
        </button>
        <button
          type="button"
          className={TOOLBAR_BUTTON_CLASS}
          disabled={locked}
          onClick={() => fileInputRef.current?.click()}
        >
          {uploading ? "Subiendo imagen…" : "Insertar imagen"}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/avif"
          className="hidden"
          disabled={locked}
          aria-label="Archivo de imagen"
          onChange={(event) => void onFileSelected(event.target.files?.[0] ?? null)}
        />
      </div>

      {urlPanel ? (
        <div className="flex flex-col gap-2 rounded-lg border border-surface bg-surface/40 p-3 sm:flex-row sm:items-end">
          <label className="flex flex-1 flex-col gap-1 text-xs font-medium text-text">
            Dirección de la imagen (https)
            <input
              type="url"
              className={ADMIN_INPUT_CLASS}
              value={imageUrl}
              disabled={locked}
              placeholder="https://…"
              onChange={(event) => setImageUrl(event.target.value)}
            />
          </label>
          <label className="flex flex-1 flex-col gap-1 text-xs font-medium text-text">
            Texto alternativo
            <input
              type="text"
              className={ADMIN_INPUT_CLASS}
              value={imageAlt}
              disabled={locked}
              onChange={(event) => setImageAlt(event.target.value)}
            />
          </label>
          <button type="button" className={ADMIN_SECONDARY_CTA_CLASS} disabled={locked} onClick={insertUrl}>
            Insertar URL
          </button>
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      {overLimit ? (
        <p role="alert" className="text-sm text-danger">
          El contenido es demasiado largo. Quitá texto o imágenes hasta que entre en el límite.
        </p>
      ) : null}

      <textarea
        ref={textareaRef}
        id={fieldId}
        className={`${ADMIN_INPUT_CLASS} min-h-[320px] font-mono text-xs leading-relaxed`}
        value={value}
        disabled={locked}
        spellCheck={false}
        aria-describedby={`${fieldId}-hint`}
        onChange={(event) => onChange(event.target.value)}
      />
      <p id={`${fieldId}-hint`} className="text-xs text-muted">
        Podés dar formato con los botones de arriba. Los cambios se aplican al guardar.
      </p>
    </div>
  );
}
