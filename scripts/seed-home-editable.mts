import { pathToFileURL } from "node:url";
import pg from "pg";
import type { Pool as PgPool, PoolClient } from "pg";
import {
  PAGE_FIXED_MAP,
} from "../data/home-editable";
import type {
  Destination,
  HomeContent,
  HomeHeaderCategory,
  ImageSource,
} from "../data/home-editable.types";
import { shopHomeMocks } from "../data/shop-home";
import { validateHomeContent } from "../src/features/shop-home/content/validate";

type Queryable = Pick<PgPool, "query">;

type MockCategory = (typeof shopHomeMocks.categories)[number];

const SEED_LOCK_KEY = "seed-home-editable";

/** Fotos reales de muestra para probar el hero en QA (no se usan en producción). */
const SEED_HERO_PHOTOS = [
  {
    url: "https://images.unsplash.com/photo-1511512578047-dfb367046420?auto=format&fit=crop&w=1600&h=680&q=80",
    width: 1600,
    height: 680,
  },
  {
    url: "https://images.unsplash.com/photo-1522869635100-9f4c5e86aa37?auto=format&fit=crop&w=1600&h=680&q=80",
    width: 1600,
    height: 680,
  },
  {
    url: "https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?auto=format&fit=crop&w=1600&h=680&q=80",
    width: 1600,
    height: 680,
  },
] as const;

function mapMockHref(
  href: string,
  categoryIdBySlug: ReadonlyMap<string, string>,
): Destination {
  if (href === "#") return { type: "none" };
  if (href === "/catalogo") return { type: "page", page: "catalogo" };
  for (const [key, path] of Object.entries(PAGE_FIXED_MAP)) {
    if (path === href) return { type: "page", page: key };
  }
  const categoryPrefix = "/categoria/";
  if (href.startsWith(categoryPrefix)) {
    const slug = href.slice(categoryPrefix.length);
    const id = categoryIdBySlug.get(slug);
    if (id) return { type: "category", categoryId: id };
  }
  // Un href no reconocido no se inventa: se omite (nunca `#`).
  return { type: "none" };
}

export function buildSeedHomeContent({
  categoryIdsBySlug,
  featuredProductIds,
}: {
  categoryIdsBySlug: ReadonlyMap<string, string>;
  featuredProductIds: readonly string[];
}): HomeContent {
  const categories: HomeHeaderCategory[] = [];
  for (const category of shopHomeMocks.categories) {
    const categoryId = categoryIdsBySlug.get(category.id);
    if (!categoryId) continue;
    categories.push({
      categoryId,
      icon: category.icon,
      description: category.description,
    });
  }

  const promo = shopHomeMocks.activePromo;
  const promoContent = promo
    ? {
        message: promo.message,
        ctaLabel: promo.ctaLabel,
        destination: mapMockHref(promo.href, categoryIdsBySlug),
        icon: promo.icon,
        active: promo.active,
      }
    : null;

  const footerGroups = shopHomeMocks.footerGroups
    .filter((group) => group.title !== "Legal")
    .map((group) => ({
      title: group.title,
      links: group.links.map((link) => ({
        label: link.label,
        destination: mapMockHref(link.href, categoryIdsBySlug),
      })),
    }));

  const content: HomeContent = {
    schemaVersion: 1,
    sections: [
      {
        type: "hero",
        visible: true,
        autoplay: true,
        slides: shopHomeMocks.slides.map((slide, index) => {
          const photo = SEED_HERO_PHOTOS[index];
          return {
            id: `seed-${slide.id}`,
            image: (photo
              ? {
                  kind: "external",
                  url: photo.url,
                  width: photo.width,
                  height: photo.height,
                }
              : {
                  kind: "asset",
                  path: slide.imageSrc,
                }) satisfies ImageSource,
            alt: slide.imageAlt,
            destination: mapMockHref(slide.href, categoryIdsBySlug),
            durationMs: 6000,
            active: true,
          };
        }),
      },
      {
        type: "promotions",
        visible: true,
        title: "Ofertas destacadas",
        subtitle:
          "Gift cards, suscripciones, recargas y más — entrega digital.",
        items: featuredProductIds.slice(0, 8).map((productId, index) => ({
          id: `seed-promo-${index + 1}`,
          productId,
          ribbon: null,
        })),
      },
      {
        type: "why_us",
        visible: true,
        title: "Por qué elegirnos",
        subtitle:
          "Seguridad, métodos locales y soporte cuando lo necesitás.",
        features: shopHomeMocks.features.slice(0, 6).map((feature) => ({
          id: `seed-${feature.id}`,
          icon: feature.icon,
          title: feature.title,
          description: feature.description,
        })),
      },
      {
        type: "payments",
        visible: true,
        label: "Métodos de pago",
      },
    ],
    chrome: {
      header: {
        logo: null,
        logoAlt: "PlayNexStore",
        menu: [],
        promo: promoContent,
        utilityBar: {
          enabled: false,
          messages: [],
        },
        categories: {
          visible: true,
          items: categories.slice(0, 8),
        },
      },
      footer: {
        description: shopHomeMocks.footerDescription,
        groups: footerGroups,
        socials: [
          {
            network: "instagram",
            label: "Instagram de PlayNexStore",
            url: null,
          },
          { network: "x", label: "X de PlayNexStore", url: null },
          {
            network: "youtube",
            label: "YouTube de PlayNexStore",
            url: null,
          },
        ],
        copyrightText: shopHomeMocks.copyright,
      },
    },
  };
  return content;
}

export async function ensureMockCategories(
  db: Queryable,
  categories: readonly MockCategory[] = shopHomeMocks.categories,
): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  const existing = await db.query<{ id: string; slug: string; name: string }>(
    `SELECT id, slug, name FROM categories WHERE deleted_at IS NULL`,
  );
  const bySlug = new Map(existing.rows.map((row) => [row.slug, row.id]));
  const byName = new Map(
    existing.rows.map((row) => [row.name.trim().toLowerCase(), row.id]),
  );
  for (let index = 0; index < categories.length; index += 1) {
    const category = categories[index];
    const found =
      bySlug.get(category.id) ?? byName.get(category.label.trim().toLowerCase());
    if (found) {
      result.set(category.id, found);
      continue;
    }
    const inserted = await db.query<{ id: string }>(
      `INSERT INTO categories (name, slug, position, status)
       VALUES ($1, $2, $3, 'active')
       RETURNING id`,
      [category.label, category.id, index],
    );
    const id = inserted.rows[0].id;
    bySlug.set(category.id, id);
    byName.set(category.label.trim().toLowerCase(), id);
    result.set(category.id, id);
  }
  return result;
}

/** Destacados reales visibles del catálogo (`is_featured`, ≤8), sin inventar productos. */
export async function loadFeaturedProductIds(
  db: Queryable,
): Promise<string[]> {
  const result = await db.query<{ id: string }>(
    `SELECT p.id
     FROM products p
     LEFT JOIN categories c ON c.id = p.category_id
     WHERE p.deleted_at IS NULL AND p.status = 'active' AND p.is_featured
       AND (p.category_id IS NULL OR (c.deleted_at IS NULL AND c.status = 'active'))
       AND EXISTS (
         SELECT 1 FROM product_variants v
         WHERE v.product_id = p.id AND v.deleted_at IS NULL AND v.is_enabled
       )
     ORDER BY p.position, lower(p.title), p.id
     LIMIT 8`,
  );
  return result.rows.map((row) => row.id);
}

export type SeedHomeResult =
  | { seeded: false; reason: "already_seeded" }
  | {
      seeded: true;
      categoriesCreated: number;
      featuredCount: number;
      publishedVersion: 1;
      draftVersion: 2;
    };

export async function seedHomeEditable(pool: PgPool): Promise<SeedHomeResult> {
  const client: PoolClient = await pool.connect();
  try {
    await client.query("BEGIN");
    try {
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
        SEED_LOCK_KEY,
      ]);
      const anyVersion = await client.query<{ n: number }>(
        `SELECT count(*)::int AS n
         FROM page_versions v
         JOIN storefront_pages p ON p.id = v.page_id
         WHERE p.slug = 'home'`,
      );
      if ((anyVersion.rows[0]?.n ?? 0) > 0) {
        await client.query("COMMIT");
        return { seeded: false, reason: "already_seeded" };
      }

      let page = await client.query<{ id: string }>(
        `SELECT id FROM storefront_pages WHERE slug = 'home' LIMIT 1`,
      );
      if (page.rowCount === 0) {
        page = await client.query<{ id: string }>(
          `INSERT INTO storefront_pages (slug, title)
           VALUES ('home', 'Home')
           RETURNING id`,
        );
      }
      const pageId = page.rows[0].id;

      const existingCategories = await client.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM categories WHERE deleted_at IS NULL`,
      );
      const categoryIdsBySlug = await ensureMockCategories(client);
      const afterCategories = await client.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM categories WHERE deleted_at IS NULL`,
      );
      const categoriesCreated = Math.max(
        0,
        (afterCategories.rows[0]?.n ?? 0) -
          (existingCategories.rows[0]?.n ?? 0),
      );

      const featuredProductIds = await loadFeaturedProductIds(client);
      const content = buildSeedHomeContent({
        categoryIdsBySlug,
        featuredProductIds,
      });
      const validated = validateHomeContent(content);
      if (!validated.ok) {
        throw new Error(
          `seed home-editable: contenido inválido: ${JSON.stringify(validated.errors)}`,
        );
      }
      const serialized = JSON.stringify(validated.value);

      await client.query(
        `INSERT INTO page_versions
           (page_id, version, status, schema_version, content, published_at, change_kind, revision)
         VALUES ($1, 1, 'published', 1, $2::jsonb, now(), 'seed', 1)`,
        [pageId, serialized],
      );
      await client.query(
        `INSERT INTO page_versions
           (page_id, version, status, schema_version, content, published_at, change_kind, revision)
         VALUES ($1, 2, 'draft', 1, $2::jsonb, NULL, 'save', 1)`,
        [pageId, serialized],
      );
      await client.query(
        `UPDATE storefront_pages SET updated_at = now() WHERE id = $1`,
        [pageId],
      );
      await client.query("COMMIT");
      return {
        seeded: true,
        categoriesCreated,
        featuredCount: featuredProductIds.length,
        publishedVersion: 1,
        draftVersion: 2,
      };
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch {
        /* manda el error original */
      }
      throw error;
    }
  } finally {
    client.release();
  }
}

async function main(): Promise<void> {
  const url = (
    process.env.DATABASE_URL ||
    process.env.DATABASE_URL_TEST ||
    ""
  ).trim();
  if (!url) {
    console.error(
      "seed-home-editable: falta DATABASE_URL (o DATABASE_URL_TEST).",
    );
    process.exit(1);
  }
  const pool = new pg.Pool({ connectionString: url, max: 1 });
  try {
    const result = await seedHomeEditable(pool);
    console.log(JSON.stringify({ event: "seed.home_editable", ...result }));
  } catch (error) {
    console.error(
      "seed-home-editable falló:",
      error instanceof Error ? error.message : String(error),
    );
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

const isDirect =
  Boolean(process.argv[1]) &&
  pathToFileURL(process.argv[1]).href === import.meta.url;

if (isDirect) {
  await main();
}
