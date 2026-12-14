"use client";

import { useId } from "react";
import {
  FONT_KEYS,
  THEME_COLOR_KEYS,
  type FontKey,
  type HexColor,
  type ThemeColorKey,
} from "@/lib/theme/tokens";
import { isFontKey, normalizeHex } from "@/lib/theme/validation";
import { ADMIN_INPUT_CLASS } from "../lib/admin-ui";
import { THEME_COLOR_ROLE_COPY, THEME_FONT_COPY } from "./admin-theme-data";

type AdminThemeEditorProps = {
  colors: Record<ThemeColorKey, string>;
  fontKey: FontKey;
  failures: Record<string, string[]>;
  actionText: HexColor | null;
  pending: boolean;
  onChangeColor: (key: ThemeColorKey, value: string) => void;
  onChangeFont: (key: FontKey) => void;
};

const ACTION_TEXT_HELP =
  "Se deriva automáticamente del fondo y la superficie para que los enlaces y enlaces de texto cumplan contraste AA. No se edita a mano.";

export function AdminThemeEditor({
  colors,
  fontKey,
  failures,
  actionText,
  pending,
  onChangeColor,
  onChangeFont,
}: AdminThemeEditorProps) {
  const baseId = useId();
  const fontId = `${baseId}-font`;
  const fontHelpId = `${fontId}-help`;
  const actionTextId = `${baseId}-action-text`;
  const actionTextHelpId = `${actionTextId}-help`;
  const actionTextError = Boolean(
    failures["action-text/bg"] || failures["action-text/surface"],
  );

  return (
    <section
      aria-label="Editor de colores y fuente"
      aria-busy={pending}
      className="flex flex-col gap-5"
    >
      <div className="flex flex-col gap-4">
        {THEME_COLOR_KEYS.map((key) => {
          const copy = THEME_COLOR_ROLE_COPY[key];
          const inputId = `${baseId}-${key}`;
          const pickerId = `${inputId}-picker`;
          const helpId = `${inputId}-help`;
          const errorId = `${inputId}-error`;
          const error = Boolean(failures[key]);
          const describedBy = error ? `${helpId} ${errorId}` : helpId;
          return (
            <div key={key} className="flex flex-col gap-1.5">
              <label htmlFor={inputId} className="text-sm font-medium text-text">
                {copy.label}
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  id={pickerId}
                  type="color"
                  aria-label={`Selector visual para ${copy.label}`}
                  value={normalizeHex(colors[key]) ?? "#000000"}
                  onChange={(event) => onChangeColor(key, event.target.value)}
                  disabled={pending}
                  className="h-11 w-12 shrink-0 cursor-pointer rounded-lg border border-surface bg-bg"
                />
                <input
                  id={inputId}
                  type="text"
                  inputMode="text"
                  autoComplete="off"
                  spellCheck={false}
                  value={colors[key]}
                  onChange={(event) => onChangeColor(key, event.target.value)}
                  disabled={pending}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={describedBy}
                  className={`${ADMIN_INPUT_CLASS} max-w-40 font-mono`}
                />
                <span
                  aria-hidden="true"
                  className="h-11 w-11 shrink-0 rounded-lg border border-surface"
                  style={{ backgroundColor: normalizeHex(colors[key]) ?? "transparent" }}
                />
              </div>
              <p id={helpId} className="text-xs leading-relaxed text-muted">
                {copy.description}
              </p>
              {error ? (
                <p id={errorId} role="alert" className="text-xs font-medium text-danger">
                  Hex inválido: usá el formato #RRGGBB.
                </p>
              ) : null}
            </div>
          );
        })}
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor={fontId} className="text-sm font-medium text-text">
          Fuente del sitio
        </label>
        <select
          id={fontId}
          value={fontKey}
          onChange={(event) => {
            if (isFontKey(event.target.value)) onChangeFont(event.target.value);
          }}
          disabled={pending}
          aria-describedby={fontHelpId}
          className={ADMIN_INPUT_CLASS}
        >
          {FONT_KEYS.map((key) => (
            <option key={key} value={key}>
              {THEME_FONT_COPY[key].label}
            </option>
          ))}
        </select>
        <p id={fontHelpId} className="text-xs leading-relaxed text-muted">
          {THEME_FONT_COPY[fontKey].description} Solo la fuente activa se precarga; las
          alternativas se auto-alojan con licencia OFL.
        </p>
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor={actionTextId} className="text-sm font-medium text-text">
          Texto de acción (derivado, solo lectura)
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <span
            aria-hidden="true"
            className="h-11 w-12 shrink-0 rounded-lg border border-surface"
            style={{ backgroundColor: actionText ?? "transparent" }}
          />
          <input
            id={actionTextId}
            type="text"
            readOnly
            value={actionText ?? ""}
            aria-invalid={actionTextError ? true : undefined}
            aria-describedby={
              actionTextError ? `${actionTextHelpId} ${actionTextId}-error` : actionTextHelpId
            }
            className={`${ADMIN_INPUT_CLASS} max-w-40 font-mono`}
          />
        </div>
        <p id={actionTextHelpId} className="text-xs leading-relaxed text-muted">
          {ACTION_TEXT_HELP}
        </p>
        {actionTextError || actionText === null ? (
          <p id={`${actionTextId}-error`} role="alert" className="text-xs font-medium text-danger">
            Sin color accesible para action-text con este fondo/superficie.
          </p>
        ) : null}
      </div>
    </section>
  );
}
