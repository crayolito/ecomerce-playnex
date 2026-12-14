"use client";

import type { ReactNode } from "react";
import { ADMIN_INPUT_CLASS } from "../lib/admin-ui";

export type FieldErrors = Record<string, string[]>;

export function AdminHomeField({
  id,
  label,
  help,
  error,
  children,
}: {
  id: string;
  label: string;
  help?: string;
  error?: string;
  children: ReactNode;
}) {
  const helpId = help ? `${id}-help` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [helpId, errorId].filter(Boolean).join(" ") || undefined;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-text">
        {label}
      </label>
      <div aria-describedby={describedBy}>{children}</div>
      {help ? (
        <p id={helpId} className="text-xs text-muted">
          {help}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} role="alert" className="text-xs text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function AdminHomeInput({
  id,
  value,
  onChange,
  type = "text",
  min,
  max,
  placeholder,
  describedBy,
  disabled,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  type?: "text" | "url" | "number";
  min?: number;
  max?: number;
  placeholder?: string;
  describedBy?: string;
  disabled?: boolean;
}) {
  return (
    <input
      id={id}
      type={type}
      value={value}
      min={min}
      max={max}
      placeholder={placeholder}
      disabled={disabled}
      aria-describedby={describedBy}
      onChange={(event) => onChange(event.target.value)}
      className={ADMIN_INPUT_CLASS}
    />
  );
}

export function AdminHomeTextarea({
  id,
  value,
  onChange,
  rows = 2,
  disabled,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  rows?: number;
  disabled?: boolean;
}) {
  return (
    <textarea
      id={id}
      rows={rows}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
      className={ADMIN_INPUT_CLASS}
    />
  );
}

export function AdminHomeToggle({
  id,
  label,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label htmlFor={id} className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm text-text">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="h-4 w-4 accent-[var(--color-action)]"
      />
      {label}
    </label>
  );
}

export function ReorderButtons({
  label,
  index,
  total,
  onMove,
}: {
  label: string;
  index: number;
  total: number;
  onMove: (from: number, to: number) => void;
}) {
  return (
    <span className="inline-flex gap-1">
      <button
        type="button"
        aria-label={`Subir ${label}`}
        disabled={index === 0}
        onClick={() => onMove(index, index - 1)}
        className="min-h-11 min-w-11 rounded-lg border border-surface bg-bg px-3 text-sm text-text disabled:opacity-40"
      >
        ↑
      </button>
      <button
        type="button"
        aria-label={`Bajar ${label}`}
        disabled={index === total - 1}
        onClick={() => onMove(index, index + 1)}
        className="min-h-11 min-w-11 rounded-lg border border-surface bg-bg px-3 text-sm text-text disabled:opacity-40"
      >
        ↓
      </button>
    </span>
  );
}

export function fieldError(errors: FieldErrors, path: string): string | undefined {
  const list = errors[path];
  if (!list || list.length === 0) return undefined;
  return list.join(", ");
}

export function sectionErrors(errors: FieldErrors, prefix: string): string[] {
  return Object.entries(errors)
    .filter(([path]) => path === prefix || path.startsWith(`${prefix}.`))
    .flatMap(([path, codes]) => codes.map((code) => `${path}: ${code}`));
}
