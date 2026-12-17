"use client";

import type { ReactNode } from "react";
import { ADMIN_INPUT_CLASS, ADMIN_REORDER_BTN_CLASS } from "../lib/admin-ui";
import { AdminChevronDownIcon, AdminChevronUpIcon } from "./admin-nav-icons";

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
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg text-sm text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
    >
      <span
        aria-hidden="true"
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border motion-safe:transition-colors motion-safe:duration-150 motion-safe:ease-out ${
          checked ? "border-action bg-action" : "border-surface bg-bg"
        }`}
      >
        <span
          className={`absolute top-0.5 left-0.5 h-3.5 w-3.5 rounded-full motion-safe:transition-transform motion-safe:duration-150 motion-safe:ease-out ${
            checked ? "translate-x-4 bg-text" : "translate-x-0 bg-muted"
          }`}
        />
      </span>
      <span>{label}</span>
    </button>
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
        className={ADMIN_REORDER_BTN_CLASS}
      >
        <AdminChevronUpIcon className="h-4 w-4" />
      </button>
      <button
        type="button"
        aria-label={`Bajar ${label}`}
        disabled={index === total - 1}
        onClick={() => onMove(index, index + 1)}
        className={ADMIN_REORDER_BTN_CLASS}
      >
        <AdminChevronDownIcon className="h-4 w-4" />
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
