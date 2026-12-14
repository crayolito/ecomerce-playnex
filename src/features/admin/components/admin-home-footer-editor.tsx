"use client";

import type { HomeContent } from "../../../../data/home-editable.types";
import { HOME_LIMITS, FOOTER_SOCIAL_NETWORKS } from "../../../../data/home-editable";
import type { HomeEditorCategory, HomeEditorProduct } from "../data/home-read";
import { ADMIN_CTA_CLASS, ADMIN_INPUT_CLASS, ADMIN_SECONDARY_CTA_CLASS } from "../lib/admin-ui";
import { AdminHomeDestinationEditor } from "./admin-home-destinations";
import {
  AdminHomeField,
  AdminHomeInput,
  AdminHomeTextarea,
  type FieldErrors,
  fieldError,
} from "./admin-home-fields";
import { moveInArray } from "./admin-home-sections-editorial";

type Footer = HomeContent["chrome"]["footer"];
type FooterLink = Footer["groups"][number]["links"][number];
type FooterSocial = Footer["socials"][number];

export function AdminHomeFooterEditor({
  footer,
  products,
  categories,
  errors,
  onChange,
}: {
  footer: Footer;
  products: readonly HomeEditorProduct[];
  categories: readonly HomeEditorCategory[];
  errors: FieldErrors;
  onChange: (next: Footer) => void;
}) {
  const updateGroup = (groupIndex: number, patch: Partial<Footer["groups"][number]>) => {
    onChange({
      ...footer,
      groups: footer.groups.map((group, i) => (i === groupIndex ? { ...group, ...patch } : group)),
    });
  };
  const updateLink = (groupIndex: number, linkIndex: number, patch: Partial<FooterLink>) => {
    onChange({
      ...footer,
      groups: footer.groups.map((group, i) =>
        i === groupIndex
          ? { ...group, links: group.links.map((link, j) => (j === linkIndex ? { ...link, ...patch } : link)) }
          : group,
      ),
    });
  };
  const updateSocial = (index: number, patch: Partial<FooterSocial>) => {
    onChange({
      ...footer,
      socials: footer.socials.map((social, i) => (i === index ? { ...social, ...patch } : social)),
    });
  };

  return (
    <section className="flex flex-col gap-4" aria-label="Footer">
      <h3 className="text-base font-semibold text-text">Footer</h3>

      <AdminHomeField id="footer-description" label="Descripción" error={fieldError(errors, "chrome.footer.description")}>
        <AdminHomeTextarea
          id="footer-description"
          value={footer.description}
          onChange={(description) => onChange({ ...footer, description })}
          rows={3}
        />
      </AdminHomeField>

      <AdminHomeField
        id="footer-copyright"
        label="Texto de copyright"
        help="Usá {year} para el año actual"
        error={fieldError(errors, "chrome.footer.copyrightText")}
      >
        <AdminHomeInput
          id="footer-copyright"
          value={footer.copyrightText}
          onChange={(copyrightText) => onChange({ ...footer, copyrightText })}
        />
      </AdminHomeField>

      <fieldset className="rounded-lg border border-surface p-3">
        <legend className="px-1 text-sm font-medium text-text">
          Grupos de enlaces ({footer.groups.length}/{HOME_LIMITS.maxFooterGroups})
        </legend>
        <div className="flex flex-col gap-3">
          {footer.groups.map((group, groupIndex) => (
            <article key={groupIndex} className="rounded-lg border border-surface p-3">
              <header className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <AdminHomeField
                  id={`footer-group-${groupIndex}-title`}
                  label={`Título grupo ${groupIndex + 1}`}
                  error={fieldError(errors, `chrome.footer.groups.${groupIndex}.title`)}
                >
                  <AdminHomeInput
                    id={`footer-group-${groupIndex}-title`}
                    value={group.title}
                    onChange={(title) => updateGroup(groupIndex, { title })}
                  />
                </AdminHomeField>
                <button
                  type="button"
                  className={ADMIN_SECONDARY_CTA_CLASS}
                  onClick={() =>
                    onChange({ ...footer, groups: footer.groups.filter((_, i) => i !== groupIndex) })
                  }
                >
                  Quitar grupo {groupIndex + 1}
                </button>
              </header>
              <div className="flex flex-col gap-3">
                {group.links.map((link, linkIndex) => (
                  <div key={linkIndex} className="rounded-lg border border-dashed border-surface p-3">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-medium text-muted">Enlace {linkIndex + 1}</span>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          className={ADMIN_SECONDARY_CTA_CLASS}
                          aria-label={`Subir enlace ${linkIndex + 1} del grupo ${groupIndex + 1}`}
                          disabled={linkIndex === 0}
                          onClick={() => updateGroup(groupIndex, { links: moveInArray(group.links, linkIndex, linkIndex - 1) })}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className={ADMIN_SECONDARY_CTA_CLASS}
                          aria-label={`Bajar enlace ${linkIndex + 1} del grupo ${groupIndex + 1}`}
                          disabled={linkIndex === group.links.length - 1}
                          onClick={() => updateGroup(groupIndex, { links: moveInArray(group.links, linkIndex, linkIndex + 1) })}
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          className={ADMIN_SECONDARY_CTA_CLASS}
                          onClick={() =>
                            updateGroup(groupIndex, {
                              links: group.links.filter((_, j) => j !== linkIndex),
                            })
                          }
                        >
                          Quitar enlace {linkIndex + 1}
                        </button>
                      </div>
                    </div>
                    <AdminHomeField
                      id={`footer-group-${groupIndex}-link-${linkIndex}-label`}
                      label="Etiqueta"
                      error={fieldError(errors, `chrome.footer.groups.${groupIndex}.links.${linkIndex}.label`)}
                    >
                      <AdminHomeInput
                        id={`footer-group-${groupIndex}-link-${linkIndex}-label`}
                        value={link.label}
                        onChange={(label) => updateLink(groupIndex, linkIndex, { label })}
                      />
                    </AdminHomeField>
                    <div className="mt-3">
                      <AdminHomeDestinationEditor
                        id={`footer-group-${groupIndex}-link-${linkIndex}-destination`}
                        label="Destino"
                        value={link.destination}
                        onChange={(destination) => updateLink(groupIndex, linkIndex, { destination })}
                        products={products}
                        categories={categories}
                        errors={errors}
                        path={`chrome.footer.groups.${groupIndex}.links.${linkIndex}.destination`}
                      />
                    </div>
                  </div>
                ))}
                <button
                  type="button"
                  className={ADMIN_CTA_CLASS}
                  disabled={group.links.length >= HOME_LIMITS.maxFooterLinksPerGroup}
                  onClick={() =>
                    updateGroup(groupIndex, {
                      links: [...group.links, { label: "Nuevo enlace", destination: { type: "none" } }],
                    })
                  }
                >
                  Agregar enlace al grupo {groupIndex + 1}
                </button>
              </div>
            </article>
          ))}
          <button
            type="button"
            className={ADMIN_CTA_CLASS}
            disabled={footer.groups.length >= HOME_LIMITS.maxFooterGroups}
            onClick={() =>
              onChange({
                ...footer,
                groups: [
                  ...footer.groups,
                  { title: "Nuevo grupo", links: [{ label: "Nuevo enlace", destination: { type: "none" } }] },
                ],
              })
            }
          >
            Agregar grupo de enlaces
          </button>
        </div>
      </fieldset>

      <fieldset className="rounded-lg border border-surface p-3">
        <legend className="px-1 text-sm font-medium text-text">
          Redes sociales ({footer.socials.length}/{HOME_LIMITS.maxFooterSocials})
        </legend>
        <div className="flex flex-col gap-3">
          {footer.socials.map((social, index) => (
            <article key={index} className="rounded-lg border border-surface p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-text">Red {index + 1}</span>
                <button
                  type="button"
                  className={ADMIN_SECONDARY_CTA_CLASS}
                  onClick={() =>
                    onChange({ ...footer, socials: footer.socials.filter((_, i) => i !== index) })
                  }
                >
                  Quitar red {index + 1}
                </button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <AdminHomeField id={`footer-social-${index}-network`} label="Red">
                  <select
                    id={`footer-social-${index}-network`}
                    value={social.network}
                    onChange={(event) => updateSocial(index, { network: event.target.value as FooterSocial["network"] })}
                    className={ADMIN_INPUT_CLASS}
                  >
                    {FOOTER_SOCIAL_NETWORKS.map((network) => (
                      <option key={network} value={network}>{network}</option>
                    ))}
                  </select>
                </AdminHomeField>
                <AdminHomeField id={`footer-social-${index}-label`} label="Etiqueta" error={fieldError(errors, `chrome.footer.socials.${index}.label`)}>
                  <AdminHomeInput id={`footer-social-${index}-label`} value={social.label} onChange={(label) => updateSocial(index, { label })} />
                </AdminHomeField>
              </div>
              <div className="mt-3">
                <AdminHomeField
                  id={`footer-social-${index}-url`}
                  label="URL https (opcional)"
                  help="Dejalo vacío para ocultar el enlace"
                  error={fieldError(errors, `chrome.footer.socials.${index}.url`)}
                >
                  <AdminHomeInput
                    id={`footer-social-${index}-url`}
                    value={social.url ?? ""}
                    onChange={(value) => updateSocial(index, { url: value === "" ? null : value })}
                  />
                </AdminHomeField>
              </div>
            </article>
          ))}
          <button
            type="button"
            className={ADMIN_CTA_CLASS}
            disabled={footer.socials.length >= HOME_LIMITS.maxFooterSocials}
            onClick={() =>
              onChange({
                ...footer,
                socials: [...footer.socials, { network: "instagram", label: "Instagram", url: null }],
              })
            }
          >
            Agregar red social
          </button>
        </div>
      </fieldset>
    </section>
  );
}
