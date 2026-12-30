import type { RequiredField } from "../../../../data/product-detail.types";

type RequiredFieldsFormProps = {
  fields: RequiredField[];
  values: Record<string, string>;
  touched: Record<string, boolean>;
  onChange: (fieldId: string, value: string) => void;
  onBlur: (fieldId: string) => void;
};

type FieldCopy = {
  label: string;
  help?: string;
  placeholder: string;
  inputMode?: "text" | "numeric" | "decimal" | "email";
  pattern?: string;
  errorRequired: string;
};

const KNOWN_FIELDS: Record<string, FieldCopy> = {
  player_id: {
    label: "ID de jugador",
    help: "Lo encuentras en tu perfil del juego. Ingresa solo números, sin espacios.",
    placeholder: "Ej: 123456789",
    inputMode: "numeric",
    pattern: "[0-9]*",
    errorRequired: "Ingresa tu ID de jugador.",
  },
  server: {
    label: "Servidor",
    help: "Región o servidor donde tienes tu cuenta en el juego.",
    placeholder: "Ej: EU, NA o 1234",
    errorRequired: "Indica tu servidor.",
  },
  server_id: {
    label: "Servidor",
    help: "Número o identificador del servidor donde juegas.",
    placeholder: "Ej: 1234",
    inputMode: "numeric",
    pattern: "[0-9]*",
    errorRequired: "Ingresa el identificador de tu servidor.",
  },
};

function humanizeFieldId(id: string): string {
  const words = id.replace(/[_-]+/g, " ").trim();
  if (!words) return "Campo requerido";
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function resolveRequiredFieldCopy(field: RequiredField): FieldCopy {
  const known = KNOWN_FIELDS[field.id];
  const rawLabel = field.label.trim();
  const rawIsKey =
    rawLabel === "" ||
    rawLabel === field.id ||
    /^(player|user)[\s_-]?id$/i.test(rawLabel) ||
    /^server([\s_-]?id)?$/i.test(rawLabel);
  const label = known && rawIsKey
    ? known.label
    : rawLabel || known?.label || humanizeFieldId(field.id);
  const inputType = field.inputType ?? "text";
  const inputMode =
    known?.inputMode ??
    (inputType === "number" ? "decimal" : inputType === "email" ? "email" : undefined);
  return {
    label,
    help: known?.help,
    placeholder:
      known?.placeholder ??
      (field.placeholder?.trim() || (inputType === "email" ? "nombre@ejemplo.com" : "")),
    inputMode,
    pattern: known?.pattern,
    errorRequired: known?.errorRequired ?? `Completa el campo ${label}.`,
  };
}

/**
 * Campos desde RequiredField[] (input_schema v1): labels humanos y ayuda para
 * claves conocidas del proveedor, con fallback al label guardado.
 * Estados visuales: vacío / completado / error (touched+vacío en required).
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
        const copy = resolveRequiredFieldCopy(field);

        const inputId = `field-${field.id}`;
        const helpId = `${inputId}-help`;
        const errorId = `${inputId}-error`;
        const describedBy = [copy.help ? helpId : null, showError ? errorId : null]
          .filter(Boolean)
          .join(" ");
        const inputType = field.inputType ?? "text";
        const sharedClassName = [
          "w-full rounded-md border bg-bg px-3 py-2 text-base text-text placeholder:text-muted sm:text-sm",
          "transition-[border-color,filter] duration-150 ease-out motion-reduce:transition-none",
          "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action",
          showError ? "border-danger" : "border-white/15",
        ].join(" ");

        return (
          <div
            key={field.id}
            data-field-state={visualState}
            className="flex flex-col gap-1.5"
          >
            <label htmlFor={inputId} className="text-sm font-medium text-text">
              {copy.label}
              {field.required ? (
                <span className="text-danger" aria-hidden="true">
                  {" "}
                  *
                </span>
              ) : (
                <span className="font-normal text-muted"> (opcional)</span>
              )}
            </label>

            {copy.help ? (
              <p id={helpId} className="text-sm leading-relaxed text-muted">
                {copy.help}
              </p>
            ) : null}

            {inputType === "select" ? (
              <select
                id={inputId}
                name={field.id}
                value={value}
                aria-invalid={showError || undefined}
                aria-describedby={describedBy || undefined}
                onChange={(event) => onChange(field.id, event.target.value)}
                onBlur={() => onBlur(field.id)}
                className={["min-h-11", sharedClassName].join(" ")}
              >
                {!field.required ? <option value="">Seleccioná una opción</option> : null}
                {(field.options ?? []).map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            ) : inputType === "textarea" ? (
              <textarea
                id={inputId}
                name={field.id}
                rows={3}
                value={value}
                placeholder={copy.placeholder}
                aria-invalid={showError || undefined}
                aria-describedby={describedBy || undefined}
                onChange={(event) => onChange(field.id, event.target.value)}
                onBlur={() => onBlur(field.id)}
                className={sharedClassName}
              />
            ) : (
              <input
                id={inputId}
                name={field.id}
                type={inputType === "email" || inputType === "number" ? inputType : "text"}
                inputMode={copy.inputMode}
                pattern={copy.pattern}
                step={inputType === "number" ? "any" : undefined}
                value={value}
                placeholder={copy.placeholder}
                autoComplete={inputType === "email" ? "email" : undefined}
                aria-invalid={showError || undefined}
                aria-describedby={describedBy || undefined}
                onChange={(event) => onChange(field.id, event.target.value)}
                onBlur={() => onBlur(field.id)}
                className={["min-h-11", sharedClassName].join(" ")}
              />
            )}

            {showError ? (
              <p id={errorId} role="alert" className="text-sm text-danger">
                {copy.errorRequired}
              </p>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
