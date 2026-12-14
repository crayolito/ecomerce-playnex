import { shopHomeMocks } from "../../../../data/shop-home";
import { supportMocks } from "../../../../data/support";
import type { SupportChannel } from "../../../../data/support.types";
import { StoreFooter } from "@/features/shop-home/components/store-footer";
import { StoreHeader } from "@/features/shop-home/components/store-header";
import { WhyUsSection } from "@/features/shop-home/components/why-us-section";
import { SupportChannelsSection } from "@/features/support/components/support-channels-section";
import { buildSupportChannels } from "@/features/support/lib/support-channels";
import { getSupportContact } from "@/features/entrega/data/settings";
import { getPool } from "@/lib/db/pool";

// El contacto de soporte se lee de `store_settings` en cada request: sin esto el build
// prerenderiza la página y exige BD (B-5 / D-2). También evita congelar el contacto en el HTML.
export const dynamic = "force-dynamic";

export default async function SupportPage() {
  const {
    cartCount,
    currencyLabel,
    walletBalanceCentavos,
    categories,
    activePromo,
    footerGroups,
    footerDescription,
    copyright,
  } = shopHomeMocks;

  const { copy, trustFeatures } = supportMocks;
  const support = await getSupportContact(getPool());
  const { whatsappHref, emailHref } = buildSupportChannels(support);

  // AC-A4-01: los canales salen solo de `store_settings` (NULL = no se inventa).
  const channels: SupportChannel[] = [];
  if (whatsappHref) {
    channels.push({
      id: "whatsapp",
      icon: "whatsapp",
      tag: "Respuesta inmediata",
      title: "WhatsApp",
      description:
        "Escribinos y te respondemos por el canal que ya usás todos los días.",
      buttonLabel: "Escribir por WhatsApp",
      variant: "external-link",
      href: whatsappHref,
    });
  }
  if (emailHref) {
    channels.push({
      id: "email",
      icon: "mail",
      tag: "Correo",
      title: "Correo",
      description: "Escribinos y te respondemos a la brevedad.",
      buttonLabel: "Escribir por correo",
      variant: "external-link",
      href: emailHref,
    });
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <StoreHeader
        categories={categories}
        currencyLabel={currencyLabel}
        walletBalanceCentavos={walletBalanceCentavos}
        cartCount={cartCount}
        activePromo={activePromo}
      />

      <main className="flex flex-1 flex-col">
        <section
          aria-labelledby="support-heading"
          className="relative overflow-hidden text-center"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-bg"
            style={{
              backgroundImage:
                "radial-gradient(ellipse 70% 55% at 15% 40%, color-mix(in srgb, var(--color-brand) 45%, transparent), transparent 70%), radial-gradient(ellipse 55% 45% at 90% 20%, color-mix(in srgb, var(--color-action) 28%, transparent), transparent 65%), linear-gradient(180deg, var(--color-bg) 0%, color-mix(in srgb, var(--color-brand) 22%, var(--color-bg)) 45%, var(--color-bg) 100%)",
            }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 z-[1] h-12"
            style={{
              background:
                "linear-gradient(to bottom, transparent 0%, var(--color-bg) 100%)",
            }}
          />
          <div className="relative z-10 mx-auto w-full max-w-6xl px-4 pb-8 pt-8 sm:px-6 sm:pb-12 sm:pt-14">
            <p className="text-xs font-medium uppercase tracking-[0.14em] text-muted">
              {copy.eyebrow}
            </p>
            <h1
              id="support-heading"
              className="mt-3 text-3xl font-semibold tracking-tight text-text sm:mt-4 sm:text-5xl"
            >
              {copy.titleBefore}
              <span className="text-action">{copy.titleAccentWord}</span>
              {copy.titleAfter}
            </h1>
            <p className="mx-auto mt-4 max-w-lg text-sm leading-relaxed text-muted sm:mt-5 sm:text-base">
              {copy.subtitle}
            </p>
          </div>
        </section>

        <SupportChannelsSection channels={channels} />

        <WhyUsSection
          title={copy.trustTitle}
          subtitle={copy.trustSubtitle}
          features={trustFeatures}
          headingAlign="center"
          gridClassName="grid grid-cols-1 gap-4 sm:grid-cols-3"
        />
      </main>

      <StoreFooter
        description={footerDescription}
        groups={footerGroups}
        copyright={copyright}
      />
    </div>
  );
}
