import Link from "next/link";
import type { HeaderCategory } from "../../../../data/shop-home.types";
import { CategoryIcon } from "./category-icon";

/** Tope del chrome: si el fixture crece, el header sigue en 4 + el link a catálogo. */
const HEADER_CATEGORY_LIMIT = 4;

type CategoryNavProps = {
  categories: HeaderCategory[];
  layout: "row" | "stack";
};

export function CategoryNav({ categories, layout }: CategoryNavProps) {
  const visible = categories.slice(0, HEADER_CATEGORY_LIMIT);
  const listClass =
    layout === "row"
      ? "flex items-center gap-0.5"
      : "flex flex-col gap-0.5";
  const itemClass =
    layout === "row"
      ? "inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-lg px-1.5 text-sm font-medium text-text transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
      : "flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-medium text-text transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action";
  const seeAllClass =
    layout === "row"
      ? "inline-flex min-h-9 items-center whitespace-nowrap rounded-full bg-action/20 px-3 text-sm font-semibold text-action transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
      : "inline-flex min-h-11 w-fit items-center rounded-full bg-action/20 px-3 text-sm font-semibold text-action transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action";

  return (
    <ul data-testid="header-category-nav" className={listClass}>
      {visible.map((category) => (
        <li key={category.id}>
          <Link href={category.href} className={itemClass}>
            <CategoryIcon
              id={category.icon}
              className="h-4 w-4 shrink-0 text-muted"
            />
            {category.label}
          </Link>
        </li>
      ))}
      <li className={layout === "stack" ? "mt-1" : undefined}>
        <Link
          href="/catalogo"
          data-testid="header-see-all-categories"
          className={seeAllClass}
        >
          Ver todas →
        </Link>
      </li>
    </ul>
  );
}
