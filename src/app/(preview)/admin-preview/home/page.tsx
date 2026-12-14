import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdminHomePreview } from "@/features/admin/components/admin-home-preview";
import { getPool } from "@/lib/db/pool";
import { consoleSecuritySink } from "@/lib/log/security-event";
import { getSession } from "@/lib/session/get-session";
import { readStoreCurrencyState } from "@/lib/currency/read-currency";
import { DEFAULT_STORE_CURRENCY } from "@/lib/currency/store-currency";
import { getSupportContact } from "@/features/entrega/data/settings";
import { loadHomePreview } from "@/features/shop-home/data/home-preview";
import { getShopLegalLinks } from "@/features/shop-home/data/legal";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Vista previa — Home",
  robots: { index: false, follow: false },
};

type PreviewPageProps = {
  searchParams: Promise<{ version?: string | string[] }>;
};

function parseVersion(raw: string | string[] | undefined): number | null | "invalid" {
  if (raw === undefined) return null;
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value || !/^[1-9]\d{0,6}$/.test(value)) return "invalid";
  const version = Number(value);
  return version > 1_000_000 ? "invalid" : version;
}

export default async function AdminHomePreviewPage({ searchParams }: PreviewPageProps) {
  const session = await getSession({ touch: false });
  if (!session || session.role !== "admin") {
    consoleSecuritySink({
      event: session ? "authz_denied" : "authn_missing",
      action: "admin.home.preview.page",
      userId: session?.userId ?? null,
      ip: null,
      at: new Date().toISOString(),
    });
    notFound();
  }

  const params = await searchParams;
  const version = parseVersion(params.version);
  if (version === "invalid") notFound();

  const db = getPool();
  const currencyState = await readStoreCurrencyState().catch(() => null);
  const currency =
    currencyState?.effective ?? currencyState?.adminDefault ?? DEFAULT_STORE_CURRENCY;

  const [preview, legal, support] = await Promise.all([
    loadHomePreview({ version, session, db, currency }),
    getShopLegalLinks(),
    getSupportContact(db),
  ]);
  if (preview.kind === "not_found") notFound();

  return (
    <AdminHomePreview
      data={preview.view}
      source={preview.source}
      currency={preview.currency}
      legal={legal}
      supportWhatsapp={support.whatsapp}
    />
  );
}
