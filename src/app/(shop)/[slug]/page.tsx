import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SanitizedHtml } from "@/features/content-pages/components/sanitized-html";
import { getPublishedContentPage } from "@/features/content-pages/data/published-page";
import { PAGE_SLUG_MAX_LENGTH, SLUG_RE, isReservedSlug } from "@/lib/html/constants";
import { htmlToPlainText } from "@/lib/html/plain-text";

export const dynamic = "force-dynamic";

type PublicPageProps = { params: Promise<{ slug: string }> };

function isValidPublicSlug(slug: string): boolean {
  return (
    slug.length > 0 &&
    slug.length <= PAGE_SLUG_MAX_LENGTH &&
    SLUG_RE.test(slug) &&
    !isReservedSlug(slug)
  );
}

export async function generateMetadata({ params }: PublicPageProps): Promise<Metadata> {
  const { slug } = await params;
  if (!isValidPublicSlug(slug)) return { robots: { index: false, follow: false } };
  const page = await getPublishedContentPage(slug);
  if (!page) return { robots: { index: false, follow: false } };
  const description = htmlToPlainText(page.html, 160);
  return {
    title: `${page.title} | PlayNexStore`,
    ...(description === "" ? {} : { description }),
    alternates: { canonical: `/${slug}` },
    robots: { index: true, follow: true },
  };
}

export default async function PublicContentPage({ params }: PublicPageProps) {
  const { slug } = await params;
  if (!isValidPublicSlug(slug)) notFound();
  const page = await getPublishedContentPage(slug);
  if (!page) notFound();
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
      <article className="cms-content">
        <h1>{page.title}</h1>
        <SanitizedHtml html={page.html} />
      </article>
    </main>
  );
}
