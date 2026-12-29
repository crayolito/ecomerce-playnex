# home-orden-fijo-imagenes-contain — orden fijo de secciones del Home e imágenes encajadas en su contenedor

Objetivo: en el Home del admin no se pueden mover las secciones (orden fijo: Hero → Ofertas → Por qué elegirnos → Métodos de pago), y las imágenes de toda la web se adaptan a su contenedor sin romperlo, estirarse ni recortarse.

Paths: src/components/ui/product-image.tsx, src/features/account/components/account-product-logo.tsx, src/features/account/components/account-round-avatar.tsx, src/features/admin/components/admin-categories-view.tsx, src/features/admin/components/admin-home-view.tsx, src/features/chat/components/chat-thread.tsx, src/features/product-detail/components/product-hero.tsx, src/features/shop-home/components/hero-carousel.tsx, src/features/shop-home/components/store-header.tsx, src/features/shop-home/content/validate.ts, tests/home-editable/content-schema.test.ts
Estado: cerrada
Lectura: .cursor/rules/constitution-fases.mdc 792e262d
Aprobado por dev: 2026-12-29 sha256:1da066b5252b (sellado por agente; dev dijo: "no debri poenr mover la sescicion del home manteon por favor como estaba a un inicnio ademas aplcia lo con el carrusel con todas nos e debe romper unc onteo par que la imagne se acumode entiende nove ? la imagne la debe hacer bien o subir bien")

## Specs

- Pedido: «no debri poenr mover la sescicion del home manteon por favor como estaba a un inicnio ademas aplcia lo con el carrusel con todas nos e debe romper unc onteo par que la imagne se acumode entiende nove ? la imagne la debe hacer bien o subir bien».
- **S1 — Secciones del Home sin reordenar.** Se quitan los botones de subir/bajar sección del editor del admin. El contenido validado siempre queda en orden fijo: `hero`, `promotions`, `why_us`, `payments`, aunque la BD traiga otro orden. Test nuevo en `content-schema.test.ts` valida la normalización.
- **S2 — Imágenes encajadas en su contenedor.** Todas las imágenes de la web usan contenedor de tamaño propio y `object-contain` (se adaptan enteras, sin estirarse ni hacer zoom): carrusel del Home (con ratio fijo en todos los tamaños), cards de producto, portada de producto, sugerencias del header, logos de cuenta, avatar redondo, adjuntos del chat y preview de categoría en admin. Excepción: el fondo decorativo de la categoría en la portada del producto conserva `object-cover` (no define el contenedor).

## Tasks

- [x] T1 — S1 — quitar reordenamiento de secciones y normalizar orden al validar.
- [x] T2 — S2 — `object-contain` y contenedor fijo en carrusel y demás imágenes.

## Log

- L1 (2026-12-29): Pedido textual del dev arriba en Specs; deploy a producción pedido con «a produccion lo podes subir?» e «intein de nuevo todo apra producicon pedieni esto lo que encuntres».
- L2 (2026-12-29): Verificación local: `typecheck`, tests de Home/carrusel/schema OK. Para `sdd:verify` se dumpearon y recrearon las bases locales de test con datos viejos (`playnex_test`, `playnex_int14_test`; dumps en `backups/`). Recibo completo en verde (26/26) con `NEXT_PUBLIC_APP_URL=https://playnexstore.com`.
- L3 (2026-12-29): Commit `8ca6d95` con recibo SDD 26/26; push a `main` y deploy en Dokploy `web` (`ZkcmlX9RpoUC_TUeLKgYi`) en `done` con commit `8ca6d95`. Producción: `/`, `/login`, `/catalogo`, `/soporte`, `/carrito` en 200; `/admin` 404 sin cookie; job sin bearer 401.
