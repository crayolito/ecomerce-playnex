import {
  INPUT_FIELD_TYPES,
  VARIANT_INPUT_FIELDS_MAX,
  VARIANT_INPUT_OPTIONS_MAX,
  type InputFieldDraft,
  type InputFieldOptionDraft,
  type InputFieldType,
} from "../lib/admin-product-draft";
import { ADMIN_INPUT_CLASS, ADMIN_SECONDARY_CTA_CLASS } from "../lib/admin-ui";

const QUITAR_FIELD_CLASS =
  "inline-flex min-h-11 items-center justify-center rounded-lg border border-surface bg-bg px-3 py-2 text-xs font-medium text-danger transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:opacity-40";

type AdminVariantInputFieldsProps = {
  fields: InputFieldDraft[];
  onChange: (fields: InputFieldDraft[]) => void;
  idPrefix: string;
  allowNumber?: boolean;
  disabled?: boolean;
  /** Copy contextual: por defecto explica que es a nivel producto y lo heredan las variantes. */
  description?: string;
};

const DEFAULT_DESCRIPTION =
  "Se piden una vez por producto: todas las variantes los heredan. Se muestran en la tienda antes de comprar y el admin los ve en el pedido.";

/**
 * Editor de `input_schema` v1 del producto (fuente única: `products.input_schema`).
 * Los campos se muestran en la tienda antes de comprar; en entrega manual el admin los
 * recibe en el pedido (p. ej. ID de cuenta o servidor).
 */
export function AdminVariantInputFields({
  fields,
  onChange,
  idPrefix,
  allowNumber = false,
  disabled = false,
  description = DEFAULT_DESCRIPTION,
}: AdminVariantInputFieldsProps) {
  const titleId = `${idPrefix}-input-fields-title`;
  const canAdd = !disabled && fields.length < VARIANT_INPUT_FIELDS_MAX;
  const fieldTypeOptions = allowNumber
    ? INPUT_FIELD_TYPES
    : INPUT_FIELD_TYPES.filter((option) => option.value !== "number");

  const updateField = (index: number, patch: Partial<InputFieldDraft>) => {
    onChange(fields.map((field, i) => (i === index ? { ...field, ...patch } : field)));
  };

  const updateType = (index: number, nextType: InputFieldType) => {
    const current = fields[index];
    if (!current || current.type === nextType) return;
    if (nextType === "select") {
      const options =
        current.options && current.options.length > 0
          ? current.options
          : [{ value: "", label: "" }];
      updateField(index, { type: nextType, options });
    } else {
      updateField(index, { type: nextType, options: [] });
    }
  };

  const updateOption = (
    fieldIndex: number,
    optionIndex: number,
    patch: Partial<InputFieldOptionDraft>,
  ) => {
    const field = fields[fieldIndex];
    if (!field) return;
    const options = (field.options ?? []).map((option, index) =>
      index === optionIndex ? { ...option, ...patch } : option,
    );
    updateField(fieldIndex, { options });
  };

  const addOption = (fieldIndex: number) => {
    const field = fields[fieldIndex];
    if (!field || disabled) return;
    const options = field.options ?? [];
    if (options.length >= VARIANT_INPUT_OPTIONS_MAX) return;
    updateField(fieldIndex, { options: [...options, { value: "", label: "" }] });
  };

  const removeOption = (fieldIndex: number, optionIndex: number) => {
    const field = fields[fieldIndex];
    if (!field || disabled) return;
    updateField(fieldIndex, {
      options: (field.options ?? []).filter((_, index) => index !== optionIndex),
    });
  };

  const removeField = (index: number) => {
    onChange(fields.filter((_, i) => i !== index));
  };

  const addField = () => {
    if (!canAdd) return;
    onChange([...fields, { key: "", label: "", required: true, type: "text", placeholder: "" }]);
  };

  return (
    <section aria-labelledby={titleId} className="space-y-3">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5">
          <h5 id={titleId} className="text-sm font-semibold text-text">
            Campos que debe completar el comprador
          </h5>
          <p className="text-xs leading-relaxed text-muted">{description}</p>
        </div>
        <span className="shrink-0 rounded-full border border-surface bg-bg px-2 py-0.5 text-xs tabular-nums text-muted">
          {fields.length}/{VARIANT_INPUT_FIELDS_MAX}
        </span>
      </header>

      {fields.length === 0 ? (
        <p className="rounded-lg border border-dashed border-surface bg-bg/40 px-3 py-4 text-center text-xs leading-relaxed text-muted">
          Sin campos requeridos. El comprador no tendrá que completar datos extra.
        </p>
      ) : (
        <ul className="space-y-2.5">
          {fields.map((field, index) => (
            <li key={index} className="space-y-3 rounded-lg border border-surface bg-bg p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium uppercase tracking-wide text-muted">
                  Campo {index + 1}
                </span>
                <button
                  type="button"
                  onClick={() => removeField(index)}
                  disabled={disabled}
                  aria-label={`Quitar campo ${index + 1}`}
                  className={QUITAR_FIELD_CLASS}
                >
                  Quitar
                </button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
                  Etiqueta visible
                  <input
                    id={`${idPrefix}-field-${index}-label`}
                    value={field.label}
                    onChange={(event) => updateField(index, { label: event.target.value })}
                    maxLength={80}
                    required
                    disabled={disabled}
                    placeholder="Ej: ID de jugador"
                    className={ADMIN_INPUT_CLASS}
                  />
                </label>
                <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
                  Clave interna
                  <input
                    id={`${idPrefix}-field-${index}-key`}
                    value={field.key}
                    onChange={(event) => updateField(index, { key: event.target.value })}
                    maxLength={40}
                    required
                    disabled={disabled}
                    placeholder="player_id"
                    pattern="[a-z][a-z0-9_-]{0,39}"
                    title="Minúsculas, números, guion o guion bajo; empieza con letra."
                    className={ADMIN_INPUT_CLASS}
                  />
                </label>
                <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
                  Tipo
                  <select
                    id={`${idPrefix}-field-${index}-type`}
                    value={field.type}
                    onChange={(event) => updateType(index, event.target.value as InputFieldType)}
                    disabled={disabled}
                    className={ADMIN_INPUT_CLASS}
                  >
                    {fieldTypeOptions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex min-h-11 items-center gap-2 self-end text-sm text-text">
                  <input
                    type="checkbox"
                    checked={field.required}
                    onChange={(event) => updateField(index, { required: event.target.checked })}
                    disabled={disabled}
                    className="size-5 accent-action"
                  />
                  Obligatorio
                </label>
                <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted sm:col-span-2">
                  Placeholder (opcional)
                  <input
                    value={field.placeholder}
                    onChange={(event) => updateField(index, { placeholder: event.target.value })}
                    maxLength={120}
                    disabled={disabled}
                    placeholder="Ej: 123456789"
                    className={ADMIN_INPUT_CLASS}
                  />
                </label>
              </div>
              {field.type === "select" ? (
                <div className="space-y-2" data-testid={`${idPrefix}-field-${index}-options`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium uppercase tracking-wide text-muted">
                      Opciones
                    </span>
                    <button
                      type="button"
                      onClick={() => addOption(index)}
                      disabled={
                        disabled || (field.options?.length ?? 0) >= VARIANT_INPUT_OPTIONS_MAX
                      }
                      className={ADMIN_SECONDARY_CTA_CLASS}
                    >
                      Agregar opción
                    </button>
                  </div>
                  {(field.options ?? []).length === 0 ? (
                    <p className="text-xs leading-relaxed text-muted">
                      Agregá al menos una opción para este campo.
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {(field.options ?? []).map((option, optionIndex) => (
                        <li
                          key={optionIndex}
                          className="grid items-end gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
                        >
                          <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
                            Valor
                            <input
                              value={option.value}
                              onChange={(event) =>
                                updateOption(index, optionIndex, { value: event.target.value })
                              }
                              maxLength={120}
                              required
                              disabled={disabled}
                              placeholder="Ej: eu"
                              className={ADMIN_INPUT_CLASS}
                            />
                          </label>
                          <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
                            Etiqueta
                            <input
                              value={option.label}
                              onChange={(event) =>
                                updateOption(index, optionIndex, { label: event.target.value })
                              }
                              maxLength={120}
                              required
                              disabled={disabled}
                              placeholder="Ej: Europa"
                              className={ADMIN_INPUT_CLASS}
                            />
                          </label>
                          <button
                            type="button"
                            onClick={() => removeOption(index, optionIndex)}
                            disabled={disabled}
                            aria-label={`Quitar opción ${optionIndex + 1}`}
                            className={QUITAR_FIELD_CLASS}
                          >
                            Quitar
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      <button type="button" onClick={addField} disabled={!canAdd} className={ADMIN_SECONDARY_CTA_CLASS}>
        Agregar campo
      </button>
    </section>
  );
}
