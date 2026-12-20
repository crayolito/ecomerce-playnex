import type { InputHTMLAttributes, ReactNode, TextareaHTMLAttributes } from "react";

/**
 * Input + Field del sistema (dirección de arte → §2 color, §4 tipografía, §5 superficies).
 * `Field` agrupa label, ayuda y error; `Input`/`Textarea` son los controles.
 */
export const inputClassName =
  "min-h-11 w-full rounded-md border border-white/15 bg-surface px-3 py-2 text-base text-text placeholder:text-muted/70 transition-[border-color] duration-150 ease-out focus-visible:border-action focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:cursor-not-allowed disabled:opacity-50 aria-[invalid=true]:border-danger";

type FieldProps = {
  label: string;
  htmlFor?: string;
  hint?: ReactNode;
  error?: string | null;
  required?: boolean;
  children: ReactNode;
  className?: string;
};

export function Field({ label, htmlFor, hint, error, required, children, className = "" }: FieldProps) {
  return (
    <div className={["flex flex-col gap-1.5", className].filter(Boolean).join(" ")}>
      <label htmlFor={htmlFor} className="text-sm font-medium text-text">
        {label}
        {required ? <span className="text-danger"> *</span> : null}
      </label>
      {children}
      {hint && !error ? <p className="text-sm text-muted">{hint}</p> : null}
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export type InputProps = InputHTMLAttributes<HTMLInputElement>;

export function Input({ className = "", ...rest }: InputProps) {
  return <input className={[inputClassName, className].filter(Boolean).join(" ")} {...rest} />;
}

export type TextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement>;

export function Textarea({ className = "", ...rest }: TextareaProps) {
  return <textarea className={[inputClassName, "min-h-24", className].filter(Boolean).join(" ")} {...rest} />;
}
