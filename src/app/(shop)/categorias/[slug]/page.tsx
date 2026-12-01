import { redirect } from "next/navigation";
import { shopHomeMocks } from "../../../../../data/shop-home";

type LegacyCategoriasPageProps = {
  params: Promise<{ slug: string }>;
};

export function generateStaticParams() {
  return shopHomeMocks.categories.map((category) => ({ slug: category.id }));
}

/** Redirect legacy `/categorias/{slug}` → `/categoria/{slug}`. */
export default async function LegacyCategoriasRedirect({
  params,
}: LegacyCategoriasPageProps) {
  const { slug } = await params;
  redirect(`/categoria/${slug}`);
}
