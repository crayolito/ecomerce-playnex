import type { RequiredField } from "../../../../data/product-detail.types";

type RequiredFieldsFormProps = {
  fields: RequiredField[];
  values: Record<string, string>;
  touched: Record<string, boolean>;
  onChange: (fieldId: string, value: string) => void;
  onBlur: (fieldId: string) => void;
};

/**
 * Campos desde RequiredField[] del mock — sin hardcode de labels.
 * Estados visuales: vacío / completado / error (touched+vacío en required).
 * Sin validación de formato.
 */
export function RequiredFieldsForm({
  fields,
  values,
  touched,
  onChange,
  onBlur,
}: RequiredFieldsFormProps) {
  return (
    <div className="flex flex-col gap-4">
      {fields.map((field) => {
        const value = values[field.id] ?? "";
        const isEmpty = value.trim() === "";
        const showError = Boolean(
          field.required && touched[field.id] && isEmpty,
        );
        const visualState = showError
          ? "error"
          : isEmpty
            ? "empty"
            : "completed";

        const inputId = `field-${field.id}`;
        const errorId = `${inputId}-error`;
        const inputType = field.inputType ?? "text";
        const sharedClassName = [
          "w-full rounded-lg border bg-bg px-3 py-2 text-sm text-text placeholder:text-muted",
          "transition-[border-color,filter] duration-150 ease-out",
          "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action",
          showError ? "border-action" : "border-surface",
        ].join(" ");

        return (
          <div
            key={field.id}
            data-field-state={visualState}
            className="flex flex-col gap-1.5"
          >
            <label htmlFor={inputId} className="text-sm font-medium text-text">
              {field.label}
              {field.required ? (
                <span className="text-action-text" aria-hidden="true">
                  {" "}
                  *
                </span>
              ) : (
                <span className="font-normal text-muted"> (opcional)</span>
              )}
            </label>

            {inputType === "textarea" ? (
              <textarea
                id={inputId}
                name={field.id}
                rows={3}
                value={value}
                placeholder={field.placeholder}
                aria-invalid={showError || undefined}
                aria-describedby={showError ? errorId : undefined}
                onChange={(event) => onChange(field.id, event.target.value)}
                onBlur={() => onBlur(field.id)}
                className={sharedClassName}
              />
            ) : (
              <input
                id={inputId}
                name={field.id}
                type={inputType === "email" || inputType === "number" ? inputType : "text"}
                step={inputType === "number" ? "any" : undefined}
                value={value}
                placeholder={field.placeholder}
                autoComplete={inputType === "email" ? "email" : undefined}
                aria-invalid={showError || undefined}
                aria-describedby={showError ? errorId : undefined}
                onChange={(event) => onChange(field.id, event.target.value)}
                onBlur={() => onBlur(field.id)}
                className={["min-h-11", sharedClassName].join(" ")}
              />
            )}

            {showError ? (
              <p id={errorId} role="alert" className="text-xs text-action-text">
                Este campo es requerido
              </p>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
