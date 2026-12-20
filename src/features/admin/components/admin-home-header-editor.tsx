"use client";

import type { HeaderPromo, HomeContent } from "../../../../data/home-editable.types";
import { CATEGORY_ICON_IDS, HOME_LIMITS } from "../../../../data/home-editable";
import type { HomeEditorCategory, HomeEditorProduct } from "../data/home-read";
import {
  ADMIN_DANGER_CTA_CLASS,
  ADMIN_GHOST_CTA_CLASS,
  ADMIN_INPUT_CLASS,
  ADMIN_SUBGROUP_CLASS,
} from "../lib/admin-ui";
import { AdminHomeDestinationEditor } from "./admin-home-destinations";
import {
  AdminHomeField,
  AdminHomeInput,
  AdminHomeToggle,
  ReorderButtons,
  type FieldErrors,
  fieldError,
} from "./admin-home-fields";
import { AdminHomeImageField } from "./admin-home-image-field";
import { HOME_LOGO_FALLBACK_SRC } from "../lib/home-image-preview";
import { CATEGORY_ICON_LABELS } from "./admin-home-labels";
import { moveInArray } from "./admin-home-sections-editorial";

type Header = HomeContent["chrome"]["header"];

const CATEGORY_ICONS = CATEGORY_ICON_IDS;
const EMPTY_UTILITY_BAR = { enabled: false, messages: [] as string[] };

export function AdminHomeHeaderEditor({
  header,
  products,
  categories,
  cloudName,
  errors,
  onChange,
}: {
  header: Header;
  products: readonly HomeEditorProduct[];
  categories: readonly HomeEditorCategory[];
  cloudName: string | null;
  errors: FieldErrors;
  onChange: (next: Header) => void;
}) {
  const utilityBar = header.utilityBar ?? EMPTY_UTILITY_BAR;
  const addPromo = () =>
    onChange({
      ...header,
      promo: {
        message: "Nueva promoción",
        ctaLabel: "Ver oferta",
        destination: { type: "none" },
        icon: "gift",
        active: true,
      },
    });
  const updatePromo = (patch: Partial<HeaderPromo>) => {
    if (!header.promo) return;
    onChange({ ...header, promo: { ...header.promo, ...patch } });
  };
  const patchUtilityBar = (patch: Partial<Header["utilityBar"]>) =>
    onChange({ ...header, utilityBar: { ...utilityBar, ...patch } });

  return (
    <div className="flex flex-col gap-4">
      <AdminHomeImageField
        id="header-logo"
        label="Logo"
        value={header.logo}
        allowNull
        onChange={(logo) => onChange({ ...header, logo })}
        cloudName={cloudName}
        errors={errors}
        path="chrome.header.logo"
        fallbackSrc={HOME_LOGO_FALLBACK_SRC}
      />
      <AdminHomeField id="header-logo-alt" label="Texto alternativo del logo" error={fieldError(errors, "chrome.header.logoAlt")}>
        <AdminHomeInput id="header-logo-alt" value={header.logoAlt} onChange={(logoAlt) => onChange({ ...header, logoAlt })} />
      </AdminHomeField>

      <fieldset className={ADMIN_SUBGROUP_CLASS}>
        <legend className="px-1 text-sm font-medium text-text">
          Barra utility ({utilityBar.messages.length}/{HOME_LIMITS.maxUtilityMessages})
        </legend>
        <div className="flex flex-col gap-3">
          <AdminHomeToggle
            id="header-utility-enabled"
            label="Mostrar barra utility"
            checked={utilityBar.enabled}
            onChange={(enabled) => patchUtilityBar({ enabled })}
          />
          {utilityBar.messages.map((message, index) => (
            <article key={`utility-msg-${index}`} className="rounded-lg border border-surface p-3">
              <header className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-medium text-text">Mensaje {index + 1}</span>
                <div className="flex flex-wrap items-center gap-2">
                  <ReorderButtons
                    label={`mensaje utility ${index + 1}`}
                    index={index}
                    total={utilityBar.messages.length}
                    onMove={(from, to) =>
                      patchUtilityBar({
                        messages: moveInArray(utilityBar.messages, from, to),
                      })
                    }
                  />
                  <button
                    type="button"
                    className={ADMIN_DANGER_CTA_CLASS}
                    aria-label={`Quitar mensaje ${index + 1}`}
                    onClick={() =>
                      patchUtilityBar({
                        messages: utilityBar.messages.filter((_, i) => i !== index),
                      })
                    }
                  >
                    Quitar
                  </button>
                </div>
              </header>
              <AdminHomeField
                id={`header-utility-${index}`}
                label="Texto"
                error={fieldError(errors, `chrome.header.utilityBar.messages.${index}`)}
              >
                <AdminHomeInput
                  id={`header-utility-${index}`}
                  value={message}
                  onChange={(next) =>
                    patchUtilityBar({
                      messages: utilityBar.messages.map((item, i) =>
                        i === index ? next : item,
                      ),
                    })
                  }
                />
              </AdminHomeField>
            </article>
          ))}
          <div>
            <button
              type="button"
              className={ADMIN_GHOST_CTA_CLASS}
              disabled={utilityBar.messages.length >= HOME_LIMITS.maxUtilityMessages}
              onClick={() =>
                patchUtilityBar({
                  messages: [...utilityBar.messages, "Entrega instantánea 24/7"],
                })
              }
            >
              Agregar mensaje
            </button>
          </div>
        </div>
      </fieldset>

      <fieldset className={ADMIN_SUBGROUP_CLASS}>
        <legend className="px-1 text-sm font-medium text-text">Promo del header</legend>
        {header.promo ? (
          <div className="flex flex-col gap-3">
            <AdminHomeField id="header-promo-message" label="Mensaje" error={fieldError(errors, "chrome.header.promo.message")}>
              <AdminHomeInput id="header-promo-message" value={header.promo.message} onChange={(message) => updatePromo({ message })} />
            </AdminHomeField>
            <AdminHomeField id="header-promo-cta" label="Texto del botón" error={fieldError(errors, "chrome.header.promo.ctaLabel")}>
              <AdminHomeInput id="header-promo-cta" value={header.promo.ctaLabel} onChange={(ctaLabel) => updatePromo({ ctaLabel })} />
            </AdminHomeField>
            <AdminHomeField id="header-promo-icon" label="Icono">
              <select
                id="header-promo-icon"
                value={header.promo.icon}
                onChange={(event) => updatePromo({ icon: event.target.value as HeaderPromo["icon"] })}
                className={ADMIN_INPUT_CLASS}
              >
                {CATEGORY_ICONS.map((icon) => (
                  <option key={icon} value={icon}>
                    {CATEGORY_ICON_LABELS[icon]}
                  </option>
                ))}
              </select>
            </AdminHomeField>
            <AdminHomeToggle
              id="header-promo-active"
              label="Promo activa"
              checked={header.promo.active}
              onChange={(active) => updatePromo({ active })}
            />
            <AdminHomeDestinationEditor
              id="header-promo-destination"
              label="Destino de la promo"
              value={header.promo.destination}
              onChange={(destination) => updatePromo({ destination })}
              products={products}
              categories={categories}
              errors={errors}
              path="chrome.header.promo.destination"
            />
            <div>
              <button
                type="button"
                className={ADMIN_DANGER_CTA_CLASS}
                onClick={() => onChange({ ...header, promo: null })}
              >
                Quitar promo
              </button>
            </div>
          </div>
        ) : (
          <div>
            <button type="button" className={ADMIN_GHOST_CTA_CLASS} onClick={addPromo}>
              Agregar promo
            </button>
          </div>
        )}
      </fieldset>

      <fieldset className={ADMIN_SUBGROUP_CLASS}>
        <legend className="px-1 text-sm font-medium text-text">
          Menú adicional ({header.menu.length}/{HOME_LIMITS.maxMenuLinks})
        </legend>
        <div className="flex flex-col gap-3">
          {header.menu.map((link, index) => (
            <article key={link.id} className="rounded-lg border border-surface p-3">
              <header className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-medium text-text">Enlace {index + 1}</span>
                <div className="flex flex-wrap items-center gap-2">
                  <ReorderButtons
                    label={`enlace de menú ${index + 1}`}
                    index={index}
                    total={header.menu.length}
                    onMove={(from, to) => onChange({ ...header, menu: moveInArray(header.menu, from, to) })}
                  />
                  <button
                    type="button"
                    className={ADMIN_DANGER_CTA_CLASS}
                    aria-label={`Quitar enlace ${index + 1}`}
                    onClick={() => onChange({ ...header, menu: header.menu.filter((_, i) => i !== index) })}
                  >
                    Quitar
                  </button>
                </div>
              </header>
              <AdminHomeField id={`header-menu-${index}-label`} label="Etiqueta" error={fieldError(errors, `chrome.header.menu.${index}.label`)}>
                <AdminHomeInput
                  id={`header-menu-${index}-label`}
                  value={link.label}
                  onChange={(label) =>
                    onChange({
                      ...header,
                      menu: header.menu.map((item, i) => (i === index ? { ...item, label } : item)),
                    })
                  }
                />
              </AdminHomeField>
              <div className="mt-3">
                <AdminHomeDestinationEditor
                  id={`header-menu-${index}-destination`}
                  label="Destino"
                  value={link.destination}
                  onChange={(destination) =>
                    onChange({
                      ...header,
                      menu: header.menu.map((item, i) => (i === index ? { ...item, destination } : item)),
                    })
                  }
                  products={products}
                  categories={categories}
                  errors={errors}
                  path={`chrome.header.menu.${index}.destination`}
                />
              </div>
            </article>
          ))}
          <div>
            <button
              type="button"
              className={ADMIN_GHOST_CTA_CLASS}
              disabled={header.menu.length >= HOME_LIMITS.maxMenuLinks}
              onClick={() =>
                onChange({
                  ...header,
                  menu: [
                    ...header.menu,
                    { id: crypto.randomUUID(), label: "Nuevo enlace", destination: { type: "none" } },
                  ],
                })
              }
            >
              Agregar enlace al menú
            </button>
          </div>
        </div>
      </fieldset>

      <fieldset className={ADMIN_SUBGROUP_CLASS}>
        <legend className="px-1 text-sm font-medium text-text">
          Categorías del header ({header.categories.items.length}/{HOME_LIMITS.maxCategories})
        </legend>
        <div className="flex flex-col gap-3">
          <AdminHomeToggle
            id="header-categories-visible"
            label="Mostrar categorías en el header"
            checked={header.categories.visible}
            onChange={(visible) => onChange({ ...header, categories: { ...header.categories, visible } })}
          />
          {header.categories.items.map((item, index) => (
            <article key={`${item.categoryId}-${index}`} className="rounded-lg border border-surface p-3">
              <header className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-medium text-text">Categoría {index + 1}</span>
                <div className="flex flex-wrap items-center gap-2">
                  <ReorderButtons
                    label={`categoría del header ${index + 1}`}
                    index={index}
                    total={header.categories.items.length}
                    onMove={(from, to) =>
                      onChange({
                        ...header,
                        categories: {
                          ...header.categories,
                          items: moveInArray(header.categories.items, from, to),
                        },
                      })
                    }
                  />
                  <button
                    type="button"
                    className={ADMIN_DANGER_CTA_CLASS}
                    aria-label={`Quitar categoría ${index + 1}`}
                    onClick={() =>
                      onChange({
                        ...header,
                        categories: {
                          ...header.categories,
                          items: header.categories.items.filter((_, i) => i !== index),
                        },
                      })
                    }
                  >
                    Quitar
                  </button>
                </div>
              </header>
              <div className="grid gap-3 sm:grid-cols-2">
                <AdminHomeField id={`header-cat-${index}-select`} label="Categoría" error={fieldError(errors, `chrome.header.categories.items.${index}.categoryId`)}>
                  <select
                    id={`header-cat-${index}-select`}
                    value={item.categoryId}
                    onChange={(event) =>
                      onChange({
                        ...header,
                        categories: {
                          ...header.categories,
                          items: header.categories.items.map((cat, i) =>
                            i === index ? { ...cat, categoryId: event.target.value } : cat,
                          ),
                        },
                      })
                    }
                    className={ADMIN_INPUT_CLASS}
                  >
                    {categories.some((category) => category.id === item.categoryId) ? null : (
                      <option value={item.categoryId}>{item.categoryId || "Seleccioná una categoría"}</option>
                    )}
                    {categories.map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.name} {category.status !== "active" ? "(oculta)" : ""}
                      </option>
                    ))}
                  </select>
                </AdminHomeField>
                <AdminHomeField id={`header-cat-${index}-icon`} label="Icono">
                  <select
                    id={`header-cat-${index}-icon`}
                    value={item.icon}
                    onChange={(event) =>
                      onChange({
                        ...header,
                        categories: {
                          ...header.categories,
                          items: header.categories.items.map((cat, i) =>
                            i === index ? { ...cat, icon: event.target.value as typeof item.icon } : cat,
                          ),
                        },
                      })
                    }
                    className={ADMIN_INPUT_CLASS}
                  >
                    {CATEGORY_ICONS.map((icon) => (
                      <option key={icon} value={icon}>
                        {CATEGORY_ICON_LABELS[icon]}
                      </option>
                    ))}
                  </select>
                </AdminHomeField>
              </div>
              <div className="mt-3">
                <AdminHomeField id={`header-cat-${index}-desc`} label="Descripción" error={fieldError(errors, `chrome.header.categories.items.${index}.description`)}>
                  <AdminHomeInput
                    id={`header-cat-${index}-desc`}
                    value={item.description}
                    onChange={(description) =>
                      onChange({
                        ...header,
                        categories: {
                          ...header.categories,
                          items: header.categories.items.map((cat, i) =>
                            i === index ? { ...cat, description } : cat,
                          ),
                        },
                      })
                    }
                  />
                </AdminHomeField>
              </div>
            </article>
          ))}
          <div>
            <button
              type="button"
              className={ADMIN_GHOST_CTA_CLASS}
              disabled={header.categories.items.length >= HOME_LIMITS.maxCategories || categories.length === 0}
              onClick={() =>
                onChange({
                  ...header,
                  categories: {
                    ...header.categories,
                    items: [
                      ...header.categories.items,
                      { categoryId: categories[0].id, icon: "gift", description: "Categoría destacada" },
                    ],
                  },
                })
              }
            >
              Agregar categoría al header
            </button>
          </div>
        </div>
      </fieldset>
    </div>
  );
}
