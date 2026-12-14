"use client";

import { PAGE_FIXED_MAP } from "../../../../data/home-editable";
import type { Destination } from "../../../../data/home-editable.types";
import type { HomeEditorCategory, HomeEditorProduct } from "../data/home-read";
import { ADMIN_INPUT_CLASS } from "../lib/admin-ui";
import { AdminHomeField, AdminHomeInput, type FieldErrors, fieldError } from "./admin-home-fields";

type AdminHomeDestinationEditorProps = {
  id: string;
  label: string;
  value: Destination;
  onChange: (next: Destination) => void;
  products: readonly HomeEditorProduct[];
  categories: readonly HomeEditorCategory[];
  errors: FieldErrors;
  path: string;
};

const FIXED_PAGE_OPTIONS = Object.keys(PAGE_FIXED_MAP);

export function AdminHomeDestinationEditor({
  id,
  label,
  value,
  onChange,
  products,
  categories,
  errors,
  path,
}: AdminHomeDestinationEditorProps) {
  const error = fieldError(errors, path) ?? fieldError(errors, `${path}.page`)
    ?? fieldError(errors, `${path}.productId`) ?? fieldError(errors, `${path}.categoryId`)
    ?? fieldError(errors, `${path}.url`);
  const errorId = error ? `${id}-error` : undefined;

  return (
    <fieldset className="rounded-lg border border-surface p-3">
      <legend className="px-1 text-sm font-medium text-text">{label}</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        <AdminHomeField id={`${id}-type`} label="Tipo de destino">
          <select
            id={`${id}-type`}
            value={value.type}
            onChange={(event) => {
              const type = event.target.value as Destination["type"];
              if (type === "none") onChange({ type: "none" });
              else if (type === "product") onChange({ type: "product", productId: products[0]?.id ?? "" });
              else if (type === "category") onChange({ type: "category", categoryId: categories[0]?.id ?? "" });
              else if (type === "page") onChange({ type: "page", page: "catalogo" });
              else onChange({ type: "url", url: "https://" });
            }}
            className={ADMIN_INPUT_CLASS}
          >
            <option value="none">Ninguno</option>
            <option value="product">Producto</option>
            <option value="category">Categoría</option>
            <option value="page">Página</option>
            <option value="url">URL externa (https)</option>
          </select>
        </AdminHomeField>

        {value.type === "product" ? (
          <AdminHomeField id={`${id}-product`} label="Producto">
            {products.length > 0 ? (
              <select
                id={`${id}-product`}
                value={value.productId}
                aria-describedby={errorId}
                onChange={(event) => onChange({ type: "product", productId: event.target.value })}
                className={ADMIN_INPUT_CLASS}
              >
                {products.some((product) => product.id === value.productId) ? null : (
                  <option value={value.productId}>{value.productId || "Seleccioná un producto"}</option>
                )}
                {products.map((product) => (
                  <option key={product.id} value={product.id}>
                    {product.title} {product.status !== "active" ? `(${product.status})` : ""}
                  </option>
                ))}
              </select>
            ) : (
              <AdminHomeInput
                id={`${id}-product`}
                value={value.productId}
                onChange={(productId) => onChange({ type: "product", productId })}
                placeholder="UUID del producto"
              />
            )}
          </AdminHomeField>
        ) : null}

        {value.type === "category" ? (
          <AdminHomeField id={`${id}-category`} label="Categoría">
            <select
              id={`${id}-category`}
              value={value.categoryId}
              aria-describedby={errorId}
              onChange={(event) => onChange({ type: "category", categoryId: event.target.value })}
              className={ADMIN_INPUT_CLASS}
            >
              {categories.some((category) => category.id === value.categoryId) ? null : (
                <option value={value.categoryId}>{value.categoryId || "Seleccioná una categoría"}</option>
              )}
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name} {category.status !== "active" ? "(oculta)" : ""}
                </option>
              ))}
            </select>
          </AdminHomeField>
        ) : null}

        {value.type === "page" ? (
          <AdminHomeField id={`${id}-page`} label="Página" help="Rutas fijas o slug de página publicada">
            <input
              id={`${id}-page`}
              list={`${id}-page-options`}
              value={value.page}
              aria-describedby={errorId}
              onChange={(event) => onChange({ type: "page", page: event.target.value })}
              className={ADMIN_INPUT_CLASS}
            />
            <datalist id={`${id}-page-options`}>
              {FIXED_PAGE_OPTIONS.map((page) => (
                <option key={page} value={page} />
              ))}
            </datalist>
          </AdminHomeField>
        ) : null}

        {value.type === "url" ? (
          <AdminHomeField id={`${id}-url`} label="URL https">
            <input
              id={`${id}-url`}
              type="url"
              value={value.url}
              aria-describedby={errorId}
              onChange={(event) => onChange({ type: "url", url: event.target.value })}
              className={ADMIN_INPUT_CLASS}
            />
          </AdminHomeField>
        ) : null}
      </div>
      {error ? (
        <p id={errorId} role="alert" className="mt-2 text-xs text-danger">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
