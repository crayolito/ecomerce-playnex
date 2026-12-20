"use client";

import { useId, useState, type FocusEvent } from "react";

type PasswordInputProps = {
  id?: string;
  name?: string;
  value: string;
  onChange: (value: string) => void;
  onFocus?: (event: FocusEvent<HTMLInputElement>) => void;
  onBlur?: () => void;
  placeholder?: string;
  autoComplete?: string;
  showError?: boolean;
  errorId?: string;
  className?: string;
};

function EyeIcon({ open }: { open: boolean }) {
  if (open) {
    return (
      <svg
        viewBox="0 0 24 24"
        width="20"
        height="20"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
        <circle cx="12" cy="12" r="3" />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 3l18 18" />
      <path d="M10.6 10.6a3 3 0 0 0 4.2 4.2" />
      <path d="M9.9 5.1A10.5 10.5 0 0 1 12 5c6.5 0 10 7 10 7a17.7 17.7 0 0 1-3.3 4.4" />
      <path d="M6.1 6.1A17.5 17.5 0 0 0 2 12s3.5 7 10 7c1.2 0 2.3-.2 3.4-.5" />
    </svg>
  );
}

export function PasswordInput({
  id,
  name = "password",
  value,
  onChange,
  onFocus,
  onBlur,
  placeholder,
  autoComplete = "current-password",
  showError = false,
  errorId,
  className,
}: PasswordInputProps) {
  const [visible, setVisible] = useState(false);
  const generatedId = useId();
  const inputId = id ?? generatedId;

  return (
    <div className={["relative", className].filter(Boolean).join(" ")}>
      <input
        id={inputId}
        name={name}
        type={visible ? "text" : "password"}
        value={value}
        placeholder={placeholder}
        autoComplete={autoComplete}
        aria-invalid={showError || undefined}
        aria-describedby={showError && errorId ? errorId : undefined}
        onChange={(event) => onChange(event.target.value)}
        onFocus={onFocus}
        onBlur={onBlur}
        className={[
          "min-h-11 w-full rounded-lg border bg-bg py-2.5 pl-3 pr-12 text-base text-text placeholder:text-muted caret-action sm:text-sm",
          "transition-[border-color,filter] duration-150 ease-out",
          "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action",
          showError ? "border-danger" : "border-surface",
        ].join(" ")}
      />
      <button
        type="button"
        data-testid="password-toggle"
        aria-label={visible ? "Ocultar contraseña" : "Mostrar contraseña"}
        aria-pressed={visible}
        onClick={() => setVisible((current) => !current)}
        className="absolute right-1 top-1/2 inline-flex min-h-11 min-w-11 -translate-y-1/2 items-center justify-center rounded-lg text-muted transition-[filter,color] duration-150 ease-out hover:text-text hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
      >
        <EyeIcon open={visible} />
      </button>
    </div>
  );
}
