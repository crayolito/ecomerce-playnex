import { z } from "zod";
import {
  CATEGORY_ICON_IDS,
  FOOTER_SOCIAL_NETWORKS,
  HOME_LIMITS,
  PAGE_FIXED_MAP,
} from "../../../../data/home-editable";
import {
  CLOUDINARY_PUBLIC_ID_RE,
  EXTERNAL_IMAGE_URL_MESSAGE,
  imageSourceSchema,
  isSafeHttpsUrl,
  isSafePublicId,
} from "../lib/image-source";

export {
  CLOUDINARY_PUBLIC_ID_RE,
  imageSourceSchema,
  isSafeHttpsUrl,
  isSafePublicId,
};

/**
 * Esquema estricto del content del home (schemaVersion 1). Todo objeto usa
 * `strictObject`: una clave no listada es error (allowlist de escritura).
 */

export const HOME_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
export const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const PAGE_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const HOME_ID_MESSAGE =
  "id inválido: debe tener 8..64 caracteres [A-Za-z0-9_-]";
const UUID_MESSAGE = "UUID inválido";
const URL_MESSAGE = EXTERNAL_IMAGE_URL_MESSAGE;

export function isPageKey(value: unknown): value is string {
  if (typeof value !== "string") return false;
  if (Object.prototype.hasOwnProperty.call(PAGE_FIXED_MAP, value)) return true;
  return (
    value.length >= 1 &&
    value.length <= 80 &&
    PAGE_SLUG_RE.test(value)
  );
}

const homeId = z.string().regex(HOME_ID_RE, HOME_ID_MESSAGE);
const uuid = z.string().regex(UUID_RE, UUID_MESSAGE);
const text = (max: number) =>
  z
    .string()
    .max(max)
    .refine((value) => value.trim().length > 0, {
      message: "no puede estar vacío",
    })
    .refine((value) => value === value.trim(), {
      message: "no puede tener espacios al inicio o al final",
    });
const optionalRibbon = z
  .string()
  .max(HOME_LIMITS.maxRibbon)
  .refine(
    (value) => value.trim().length > 0 && value === value.trim(),
    { message: "ribbon inválido" },
  )
  .nullable();

const categoryIcon = z.enum(CATEGORY_ICON_IDS);
const socialNetwork = z.enum(FOOTER_SOCIAL_NETWORKS);

export const destinationSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("none") }),
  z.strictObject({ type: z.literal("product"), productId: uuid }),
  z.strictObject({ type: z.literal("category"), categoryId: uuid }),
  z.strictObject({
    type: z.literal("page"),
    page: z
      .string()
      .min(1)
      .max(80)
      .refine(isPageKey, {
        message: "page debe ser una ruta fija o un slug válido",
      }),
  }),
  z.strictObject({
    type: z.literal("url"),
    url: z
      .string()
      .max(HOME_LIMITS.maxUrl)
      .refine(isSafeHttpsUrl, { message: URL_MESSAGE }),
  }),
]);

const menuLinkSchema = z.strictObject({
  id: homeId,
  label: text(HOME_LIMITS.maxLabel),
  destination: destinationSchema,
});

const headerPromoSchema = z.strictObject({
  message: text(HOME_LIMITS.maxSubtitle),
  ctaLabel: text(HOME_LIMITS.maxLabel),
  destination: destinationSchema,
  icon: categoryIcon,
  active: z.boolean(),
});

const heroSlideSchema = z.strictObject({
  id: homeId,
  image: imageSourceSchema,
  alt: text(HOME_LIMITS.maxAlt),
  destination: destinationSchema,
  durationMs: z
    .number()
    .int()
    .min(HOME_LIMITS.minDurationMs)
    .max(HOME_LIMITS.maxDurationMs),
  active: z.boolean(),
});

const promoItemSchema = z.strictObject({
  id: homeId,
  productId: uuid,
  ribbon: optionalRibbon,
});

const featureSchema = z.strictObject({
  id: homeId,
  icon: categoryIcon,
  title: text(HOME_LIMITS.maxTitle),
  description: text(HOME_LIMITS.maxDescription),
});

const heroSectionSchema = z.strictObject({
  type: z.literal("hero"),
  visible: z.boolean(),
  autoplay: z.boolean(),
  slides: z
    .array(heroSlideSchema)
    .min(HOME_LIMITS.minSlides)
    .max(HOME_LIMITS.maxSlides),
});

const promotionsSectionSchema = z.strictObject({
  type: z.literal("promotions"),
  visible: z.boolean(),
  title: text(HOME_LIMITS.maxTitle),
  subtitle: text(HOME_LIMITS.maxSubtitle),
  items: z.array(promoItemSchema).max(HOME_LIMITS.maxPromoItems),
});

const whyUsSectionSchema = z
  .strictObject({
    type: z.literal("why_us"),
    visible: z.boolean(),
    title: text(HOME_LIMITS.maxTitle),
    subtitle: text(HOME_LIMITS.maxSubtitle),
    features: z.array(featureSchema).max(HOME_LIMITS.maxFeatures),
  })
  .superRefine((section, ctx) => {
    if (section.visible && section.features.length < HOME_LIMITS.minFeatures) {
      ctx.addIssue({
        code: "custom",
        path: ["features"],
        message: `debe tener al menos ${HOME_LIMITS.minFeatures} feature`,
      });
    }
  });

const paymentsSectionSchema = z.strictObject({
  type: z.literal("payments"),
  visible: z.boolean(),
  label: text(HOME_LIMITS.maxLabel),
});

const homeSectionSchema = z.discriminatedUnion("type", [
  heroSectionSchema,
  promotionsSectionSchema,
  whyUsSectionSchema,
  paymentsSectionSchema,
]);

const footerLinkSchema = z.strictObject({
  label: text(HOME_LIMITS.maxLabel),
  destination: destinationSchema,
});

const footerGroupSchema = z.strictObject({
  title: text(HOME_LIMITS.maxTitle),
  links: z
    .array(footerLinkSchema)
    .max(HOME_LIMITS.maxFooterLinksPerGroup),
});

const footerSocialSchema = z.strictObject({
  network: socialNetwork,
  label: text(HOME_LIMITS.maxLabel),
  url: z
    .string()
    .max(HOME_LIMITS.maxUrl)
    .refine(isSafeHttpsUrl, { message: URL_MESSAGE })
    .nullable(),
});

const headerCategorySchema = z.strictObject({
  categoryId: uuid,
  icon: categoryIcon,
  description: text(HOME_LIMITS.maxDescription),
});

const DEFAULT_UTILITY_BAR = { enabled: false, messages: [] as string[] };

const headerUtilityBarSchema = z
  .strictObject({
    enabled: z.boolean().default(false),
    messages: z
      .array(text(HOME_LIMITS.maxLabel))
      .max(HOME_LIMITS.maxUtilityMessages)
      .default([]),
  })
  .default(DEFAULT_UTILITY_BAR);

const homeContentSchema = z
  .strictObject({
    schemaVersion: z.literal(1, {
      error:
        "schemaVersion no soportado: esta versión solo entiende schemaVersion 1",
    }),
    sections: z.array(homeSectionSchema).length(4),
    chrome: z.strictObject({
      header: z.strictObject({
        logo: imageSourceSchema.nullable(),
        logoAlt: text(HOME_LIMITS.maxAlt),
        menu: z.array(menuLinkSchema).max(HOME_LIMITS.maxMenuLinks),
        promo: headerPromoSchema.nullable(),
        utilityBar: headerUtilityBarSchema,
        categories: z.strictObject({
          visible: z.boolean(),
          items: z
            .array(headerCategorySchema)
            .max(HOME_LIMITS.maxCategories),
        }),
      }),
      footer: z.strictObject({
        description: text(HOME_LIMITS.maxDescription),
        groups: z.array(footerGroupSchema).max(HOME_LIMITS.maxFooterGroups),
        socials: z
          .array(footerSocialSchema)
          .max(HOME_LIMITS.maxFooterSocials),
        copyrightText: text(HOME_LIMITS.maxCopyright),
      }),
    }),
  })
  .superRefine((content, ctx) => {
    const seen = new Set<string>();
    content.sections.forEach((section, index) => {
      if (seen.has(section.type)) {
        ctx.addIssue({
          code: "custom",
          path: ["sections", index, "type"],
          message: `tipo de sección duplicado: ${section.type}`,
        });
      }
      seen.add(section.type);
    });
    const required = ["hero", "promotions", "why_us", "payments"] as const;
    for (const type of required) {
      if (!seen.has(type)) {
        ctx.addIssue({
          code: "custom",
          path: ["sections"],
          message: `falta la sección obligatoria: ${type}`,
        });
      }
    }
  });

export { homeContentSchema };
