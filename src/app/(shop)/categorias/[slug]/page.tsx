import { Suspense, type ReactNode } from "react";
import { redirect } from "next/navigation";

/** Redirect legacy `/categorias/{slug}` → `/categoria/{slug}` (el slug lo valida la ruta destino). */
export default function LegacyCategoriasRedirect({
  params,
}: PageProps<"/categorias/[slug]">) {
  return (
    <Suspense fallback={null}>
      <LegacyRedirectBody params={params} />
    </Suspense>
  );
}

async function LegacyRedirectBody({
  params,
}: Pick<PageProps<"/categorias/[slug]">, "params">): Promise<ReactNode> {
  const { slug } = await params;
  redirect(`/categoria/${encodeURIComponent(slug)}`);
}
