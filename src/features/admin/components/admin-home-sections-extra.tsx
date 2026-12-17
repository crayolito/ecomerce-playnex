"use client";

import type { HomeSection } from "../../../../data/home-editable.types";
import { HOME_LIMITS } from "../../../../data/home-editable";
import type { HomeEditorCategory, HomeEditorProduct } from "../data/home-read";
import {
  ADMIN_DANGER_CTA_CLASS,
  ADMIN_GHOST_CTA_CLASS,
  ADMIN_INPUT_CLASS,
} from "../lib/admin-ui";
import { CATEGORY_ICON_LABELS } from "./admin-home-labels";
import { moveInArray } from "./admin-home-sections-editorial";
import {
  AdminHomeField,
  AdminHomeInput,
  ReorderButtons,
  type FieldErrors,
  fieldError,
} from "./admin-home-fields";

export function AdminHomeWhyUsFeatures({
  section,
  sectionIndex,
  errors,
  onChange,
}: {
  section: Extract<HomeSection, { type: "why_us" }>;
  sectionIndex: number;
  errors: FieldErrors;
  onChange: (next: Extract<HomeSection, { type: "why_us" }>) => void;
}) {
  const updateFeature = (
    index: number,
    patch: Partial<Extract<HomeSection, { type: "why_us" }>["features"][number]>,
  ) => {
    onChange({
      ...section,
      features: section.features.map((feature, i) => (i === index ? { ...feature, ...patch } : feature)),
    });
  };
  return (
    <div className="flex flex-col gap-3">
      {section.features.map((feature, index) => {
        const path = `sections.${sectionIndex}.features.${index}`;
        return (
          <article key={feature.id} className="rounded-lg bg-bg/40 p-3">
            <header className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-text">Ventaja {index + 1}</h4>
              <div className="flex flex-wrap items-center gap-2">
                <ReorderButtons
                  label={`ventaja ${index + 1}`}
                  index={index}
                  total={section.features.length}
                  onMove={(from, to) =>
                    onChange({ ...section, features: moveInArray(section.features, from, to) })
                  }
                />
                <button
                  type="button"
                  className={ADMIN_DANGER_CTA_CLASS}
                  aria-label={`Quitar ventaja ${index + 1}`}
                  disabled={section.features.length <= HOME_LIMITS.minFeatures}
                  onClick={() =>
                    onChange({ ...section, features: section.features.filter((_, i) => i !== index) })
                  }
                >
                  Quitar
                </button>
              </div>
            </header>
            <div className="grid gap-3 sm:grid-cols-2">
              <AdminHomeField id={`${path}-title`} label="Título" error={fieldError(errors, `${path}.title`)}>
                <AdminHomeInput
                  id={`${path}-title`}
                  value={feature.title}
                  onChange={(title) => updateFeature(index, { title })}
                />
              </AdminHomeField>
              <AdminHomeField id={`${path}-icon`} label="Icono">
                <select
                  id={`${path}-icon`}
                  value={feature.icon}
                  onChange={(event) => updateFeature(index, { icon: event.target.value as typeof feature.icon })}
                  className={ADMIN_INPUT_CLASS}
                >
                  {(["gift", "stream", "phone", "game", "wallet", "shield"] as const).map((icon) => (
                    <option key={icon} value={icon}>
                      {CATEGORY_ICON_LABELS[icon]}
                    </option>
                  ))}
                </select>
              </AdminHomeField>
            </div>
            <div className="mt-3">
              <AdminHomeField id={`${path}-description`} label="Descripción" error={fieldError(errors, `${path}.description`)}>
                <AdminHomeInput
                  id={`${path}-description`}
                  value={feature.description}
                  onChange={(description) => updateFeature(index, { description })}
                />
              </AdminHomeField>
            </div>
          </article>
        );
      })}
      <button
        type="button"
        className={ADMIN_GHOST_CTA_CLASS}
        disabled={section.features.length >= HOME_LIMITS.maxFeatures}
        onClick={() =>
          onChange({
            ...section,
            features: [
              ...section.features,
              {
                id: crypto.randomUUID(),
                icon: "shield",
                title: "Nueva ventaja",
                description: "Descripción de la ventaja",
              },
            ],
          })
        }
      >
        Agregar ventaja
      </button>
    </div>
  );
}

export function AdminHomeWhyUsEditor(props: {
  section: Extract<HomeSection, { type: "why_us" }>;
  sectionIndex: number;
  products: readonly HomeEditorProduct[];
  categories: readonly HomeEditorCategory[];
  cloudName: string | null;
  errors: FieldErrors;
  onChange: (next: Extract<HomeSection, { type: "why_us" }>) => void;
}) {
  const { section, sectionIndex, errors, onChange } = props;
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <AdminHomeField id={`why-${sectionIndex}-title`} label="Título" error={fieldError(errors, `sections.${sectionIndex}.title`)}>
          <AdminHomeInput id={`why-${sectionIndex}-title`} value={section.title} onChange={(title) => onChange({ ...section, title })} />
        </AdminHomeField>
        <AdminHomeField id={`why-${sectionIndex}-subtitle`} label="Subtítulo" error={fieldError(errors, `sections.${sectionIndex}.subtitle`)}>
          <AdminHomeInput id={`why-${sectionIndex}-subtitle`} value={section.subtitle} onChange={(subtitle) => onChange({ ...section, subtitle })} />
        </AdminHomeField>
      </div>
      <AdminHomeWhyUsFeatures section={section} sectionIndex={sectionIndex} errors={errors} onChange={onChange} />
    </div>
  );
}

export function AdminHomePaymentsEditor({
  section,
  sectionIndex,
  errors,
  onChange,
}: {
  section: Extract<HomeSection, { type: "payments" }>;
  sectionIndex: number;
  errors: FieldErrors;
  onChange: (next: Extract<HomeSection, { type: "payments" }>) => void;
}) {
  const methods = ["Pago móvil", "Transferencia", "Efectivo", "QR"];
  return (
    <div className="flex flex-col gap-3">
      <AdminHomeField id={`payments-${sectionIndex}-label`} label="Etiqueta de métodos de pago" error={fieldError(errors, `sections.${sectionIndex}.label`)}>
        <AdminHomeInput id={`payments-${sectionIndex}-label`} value={section.label} onChange={(label) => onChange({ ...section, label })} />
      </AdminHomeField>
      <div>
        <p className="text-sm font-medium text-text">Métodos visibles (solo lectura desde catálogo actual)</p>
        <ul className="mt-2 flex flex-wrap gap-2">
          {methods.map((method) => (
            <li
              key={method}
              className="rounded-md border border-surface bg-bg/60 px-2.5 py-1 text-sm text-muted"
            >
              {method}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
