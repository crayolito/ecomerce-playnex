# Verify — Home editable

- **Feature:** `home-editable`
- **Worktree:** `/root/proyectos/playnex-apply-home` (rama `feat/home-editable`, base `origin/main` = `90a009e7da37e24edd661c4494bbd4977b317fba`)
- **Fecha de verificación:** 2026-12-14
- **BD de tests:** `playnex_applyhome_test` en `playnex-pg-test` (`127.0.0.1:5433`)
- **Entorno de gates:** solo `DATABASE_URL_TEST` + `NEXT_PUBLIC_APP_URL=https://playnexstore.com` (sin `.env`/`.env.local`)
- **Spec sellado:** `spec.md` con `Aprobado por dev: 2026-12-14 sha256:d894a54ed677` (sin cambios durante apply; no requirió re-sellado)
- **Sellos antes/después:** `spec.md` `d894a54ed677` → `d894a54ed677` (idéntico); `design.md`/`tasks.md` sin mutar sello; no se crearon ni modificaron otros sellos.
- **Decisiones del DEV registradas:** `design.md` § "Decisiones 2026-12-14" (commit `f7cf966`): O1/O3 (enlaces legales ausentes nunca bloquean ventas ni correos; se omiten, log estructurado y advertencia admin), O2 (Route Handler de preview), Q1 (rutas reales de importación de `main`).

## Recibo SDD

Ejecutado con `DATABASE_URL_TEST=…/playnex_applyhome_test` y `NEXT_PUBLIC_APP_URL=https://playnexstore.com`, sin cargar `.env.local`:

```
=== RECIBO SDD ===
tree 97bf054e87bccec40f188a943a5d124abb348cd5
head f81b09e0abfa97e9b4b527e1f15916a2c2742bad
index: exit 0 · node -e "...codegraph index..."
typecheck: exit 0 · npm run typecheck
lint: exit 0 · npm run lint
arch: exit 0 · node .cursor/scripts/sdd/arch-guard.mjs src
build: exit 0 · npm run build
unit: exit 0 · npm run test:unit
test:vemper: exit 0 · node scripts/run-vemper-tests.mjs
test:pg: exit 0 · npm run test:pg
sdd-self-test: exit 0 · node --test .cursor/scripts/sdd/*.test.mjs
test:entrega: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:entrega"
test:pagos: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:pagos"
test:antifraude: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:antifraud"
test:admin: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:admin-suite"
test:storefront: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:storefront"
test:checkout: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:checkout"
test:acceso: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:acceso"
test:ops: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:ops"
escrito /root/proyectos/playnex-apply-home/.sdd/receipt.json
==================
```

**17/17 gates verdes.** Suites dedicadas adicionales: `npm run test:home-editable` → `tests 83 / pass 83 / fail 0`; `npm run test:admin-suite` → `203 pass / 0 fail`; `npm run test:email` → `121 pass / 0 fail` (ejecutadas el mismo 2026-12-14). Higiene de esquemas: `git status --short` limpio al cerrar; no quedaron `db/schema.sql` ni `.cursor/skills/database/schema/schema.sql` modificados por suites.

## Requisito de diseño obligatorio — fallo de BD no tumba header/footer

Probado en tres capas con salida real:

- `✔ T-16 chrome: si la BD falla NO se cae (default seguro, logs y recuperación no cacheada)` (`tests/home-editable/chrome.test.ts`): el error de DB se captura, se devuelve chrome default seguro con log estructurado (sin filtrar DSN/HTML), y el siguiente request con DB sana recupera el contenido real (el fallo **no** queda cacheado).
- `✔ T-05 fallo de BD NO se cachea: devuelve null, loguea y el siguiente request recupera` (`tests/home-editable/home-published.test.ts`).
- `✔ T-10 fallback: BD caída no rompe resolveHomeView, default seguro y sin cachear fallo` (`tests/home-editable/home-view.test.ts`).
- `✔ T-06 WhatsApp: settings null/valor; fallo de DB → null + log; E.164 a wa.me`.
- `✔ T-16 chrome presupuesto: hit ≤2 queries y miss ≤3 (sin queries de destino con default)`.
- `✔ T-16 snapshot: una query de settings/moneda/soporte/saldo; guest null y logged real`.

## Matriz AC ↔ tarea ↔ evidencia real

| AC | Tarea(s) | Evidencia ejecutada (salida real) | Estado |
|---|---|---|---|
| AC-HE-01 esquema estricto | T-03, T-19, T-26 | `✔ T-03 default válido y round-trip estable`; `✔ T-03 claves extra en cualquier nivel se rechazan`; `✔ T-03 ids inválidos, UUID inválido, page fuera de contrato`; `✔ T-19 DAL admin home: validación de precio/destinos...` | ✅ |
| AC-HE-02 límites | T-02, T-03, T-26 | `✔ T-03 límites exactos (0/máx/exceso)`; `✔ T-03 JSON > 256 KB se rechaza`; `✔ T-23/T-26 UI admin home: sin inputs de precio/moneda, a11y, conflicto e historial` | ✅ |
| AC-HE-03 destinos | T-03, T-06, T-19, T-26 | `✔ T-06 destinos: producto visible/agotado/borrado/oculto/inexistente; categoría; page; url; none`; `✔ T-19 DAL ... validación de precio/destinos` | ✅ |
| AC-HE-04 precio no editable | T-02, T-03, T-09, T-13, T-23 | `✔ T-03 claves de precio en raíz, hoja y array se rechazan con path`; `✔ T-09 PG: paridad batch vs resolveUnitPrice y ≤3 queries`; `✔ T-13 ProductCard home: ribbon, precio batch formateado, categoría, estado y PDP sin PriceSlot`; `✔ T-09 estático: exports de precio sin 'use cache' y sin fórmulas legado` | ✅ |
| AC-HE-05 imágenes | T-08, T-20, T-23, T-26 | `✔ T-08 URL externa: solo https absoluta sin userinfo/#/protocol-relative/esquemas peligrosos y ≤500`; `✔ T-08 public_id seguro...`; `✔ T-20 firma de imagen: admin OK sin secreto, faltante 503, authz 401/403, rate limit`; `✔ T-20 assert estático: delegación sin HMAC ni secreto duplicado` | ✅ |
| AC-HE-06 schemaVersion/forward | T-02, T-03, T-19 | `✔ T-03 schemaVersion distinto de 1 falla con mensaje claro`; `✔ T-02 default seguro: schemaVersion 1, 4 secciones únicas, sin IDs de catálogo ni importes`; seed escribe v1 (`✔ T-07 ... v1 published, v2 draft`) | ✅ |
| AC-HE-07 orden/visibilidad | T-10, T-11, T-26 | `✔ T-11 HomeView: orden respetado, ocultas/vacías omitidas y h1 accesible siempre`; `✔ T-11 HomeView: estado seguro con todas las secciones ocultas o vacías (solo h1)` | ✅ |
| AC-HE-08 destino roto | T-06, T-10–T-15 | `✔ T-10 destinos caídos/restringidos: fallback local, aviso y enlaces rotos omitidos`; `✔ T-14 header: menú ≤6, destino none sin anchor...`; `✔ T-15 footer: grupos/links resueltos, none como texto...` | ✅ |
| AC-HE-09 promo agotada | T-06, T-09, T-10, T-13 | `✔ T-13 ProductCard: agotado conserva precio real y link al PDP; USD desde; precio error sin inventar monto`; `✔ T-06 destinos: producto ... agotado...` | ✅ |
| AC-HE-10 categorías header | T-10, T-14 | `✔ T-14 header: categorías en orden, tope 4 + Ver todas /catalogo y bloque oculto si vacío`; `✔ T-14 header: drawer móvil accesible (teclado/foco/scroll), sin imports de mocks` | ✅ |
| AC-HE-11 header | T-08, T-10, T-14, T-16 | `✔ T-14 header: logo/alt/fallback, saldo null oculto vs real, moneda efectiva y carrito`; `✔ T-14 header: promo activa/inactiva, none sin anchor y externa con rel`; `✔ T-16 snapshot ... guest null y logged real` | ✅ |
| AC-HE-12 footer | T-06, T-10, T-15, T-17, T-24 | `✔ T-15 footer: legales 2/1/0 publicados, dedupe con content y {year} reemplazado`; `✔ T-15 footer consume helper legal y falla degradado sin romper`; `✔ T-15 footer: sociales (null sin anchor, externo con rel) y WhatsApp E.164/null`; `rg -n 'TU_NUMERO' src emails` → sin salida; `npm run test:email` 121/121 | ✅ |
| AC-HE-13 carrusel | T-12, T-26 | `✔ T-12 carrusel: 0 activos no renderiza; 1 activo sin controles; inactivos excluidos`; `✔ T-12 carrusel: durationMs activo, reduced-motion, pausa hover/focus y teclado en el componente`; `✔ T-12 carrusel: href javascript: nunca se renderiza como anchor` | ✅ |
| AC-HE-14 chrome 11 páginas | T-11, T-16, T-26 | `✔ T-16 layout único, skip link, páginas hijas sin chrome ni mocks y no-store`; `✔ T-11 page: usa getHomeView + HomeView sin StoreHeader/StoreFooter/main propios`; `✔ T-16 store header/footer exponen ganchos data-chrome para tema-sitio` | ✅ |
| AC-HE-15 preview | T-22, T-26 | `✔ T-22 route handler preview: 401/403/404 exactos, headers no-store/noindex y rewrite`; `✔ T-22 carga preview: draft vigente vs ?version, sin caché, versión inexistente` | ✅ |
| AC-HE-16 no-store/query budgets | T-05, T-09, T-16, T-28 | `✔ T-16 layout ... force-dynamic/no-store`; `✔ T-05 cache hit no consulta DB; invalidación vuelve a consultar`; `✔ T-09 PG ... ≤3 queries`; `✔ T-10 PG ... ≤ presupuesto de queries`; `rg` sin `'use cache'` en exports de precio verificado por `T-09 estático` | ✅ |
| AC-HE-17 presupuesto de consultas | T-10, T-16, T-28 | `✔ T-16 chrome presupuesto: hit ≤2 queries y miss ≤3`; `✔ T-10 PG ... ≤ presupuesto de queries`; `✔ T-16 snapshot: una query ...`; `✔ T-10 destinos: sin destinos no consulta; sin page dinámica no consulta content_pages` | ✅ |
| AC-HE-18 guardar borrador | T-19, T-21, T-23 | `✔ T-19 DAL admin home: save, audit acotado, publicar atómico y restaurar`; `✔ T-21 actions: authz 401/403 sin escritura y 422 con fields sin internals`; `✔ T-23/T-26 UI admin home: ...` | ✅ |
| AC-HE-19 publicar atómico | T-19, T-26 | `✔ T-19 DAL admin home: save, audit acotado, publicar atómico y restaurar` (TX archiva/promueve/nuevo draft/audit + rollback) | ✅ |
| AC-HE-20 concurrencia 409 | T-19, T-26 | `✔ T-19 concurrencia: dos saves y save vs publish dejan un ganador y un 409` (dos conexiones PG reales) | ✅ |
| AC-HE-21 restaurar | T-19, T-23, T-26 | `✔ T-19 DAL admin home: save, audit acotado, publicar atómico y restaurar`; `✔ T-23/T-26 UI admin home ... historial` (confirmación y restauración) | ✅ |
| AC-HE-22 historial | T-19, T-22, T-23, T-26 | `✔ T-23/T-26 UI admin home: sin inputs de precio/moneda, a11y, conflicto e historial`; `✔ T-19 DAL ... versiones ...`; `✔ T-22 carga preview: draft vigente vs ?version...` | ✅ |
| AC-HE-23 authz | T-20, T-21, T-22, T-23, T-27 | `✔ T-21 actions: authz 401/403 sin escritura y 422...`; `✔ T-20 firma de imagen ... authz 401/403...`; `✔ T-22 route handler preview: 401/403/404 exactos...`; `✔ test:admin` 203/203 incluye `toda action exportada tiene entrada en la matriz 401/403` con las 6 actions de home | ✅ |
| AC-HE-24 auditoría | T-18, T-19, T-20, T-26, T-27 | `✔ T-18 afterCommit corre tras COMMIT, no rompe la respuesta si lanza y audit queda en TX`; `✔ T-18 auditBeforeAfter devuelve shape acotado sin contenido completo`; `✔ T-19 DAL admin home: save, audit acotado...`; `test:pg-grants` verde | ✅ |
| AC-HE-25 seed | T-07, T-26 | `✔ T-07 seed en base efímera: v1 published, v2 draft, 8 categorías, idempotente y sin inventar productos/settings`; `✔ T-07 contenido del seed valida y mantiene paridad de secciones/chrome/textos con el mock` | ✅ |
| AC-HE-26 migración | T-04, T-25 | `db/migrations/0027_home_editable.sql` (siguiente libre; `0026` previa); `✔ T-04 estático: migración aditiva, sin datos, sin DROP/TRUNCATE en up y rollback documentado`; `✔ T-04 PG: columnas, defaults, checks y round-trip de una fila existente`; `npm run test:migrations` verde; `test:pg` verde | ✅ |
| AC-HE-27 errores | T-01, T-18, T-19, T-21, T-23 | `✔ T-01 códigos HOME mapean status y título (contrato RFC 9457)`; `✔ T-01 no se renombran códigos existentes`; `✔ T-18 defaults preservan catálogo y home configura HOME_INVALID/HOME_CONFLICT`; `✔ T-21 actions ... 422 con fields sin internals` | ✅ |
| AC-HE-28 sin regresiones | T-16, T-17, T-24, T-29 | `sdd:verify` 17/17 (typecheck, lint, arch, build, unit, vemper, pg, sdd-self-test, entrega, pagos, antifraude, admin, storefront, checkout, acceso, ops); `test:home-editable` 83/83; `test:email` 121/121 | ✅ |
| AC-HE-29 seguridad | T-03, T-08, T-20, T-21, T-22, T-23, T-26, T-27 | `✔ T-26 XSS: URLs peligrosas rechazadas y sin HTML crudo en content`; `✔ T-26/T-27 IDOR/BOLA: inputs estrictos rechazan pageId y campos extra`; `✔ T-26/T-27 estática: delegación, sin secretos ni sanitizer propio, limpieza de mocks`; `✔ T-20 assert estático: delegación sin HMAC ni secreto duplicado`; `rg dangerouslySetInnerHTML` en código home/admin nuevo → 0; `rg TU_NUMERO src emails` → 0 | ✅ |
| AC-HE-30 accesibilidad/visual | T-11–T-15, T-23, T-26 | `✔ T-23/T-26 UI admin home: sin inputs de precio/moneda, a11y, conflicto e historial`; `✔ T-14 header: drawer móvil accesible (teclado/foco/scroll)...`; `✔ T-12 carrusel: durationMs activo, reduced-motion, pausa hover/focus y teclado`; `✔ T-11 HomeView ... h1 accesible siempre` | ✅ |
| AC-HE-31 degradación | T-05, T-06, T-10, T-26 | `✔ T-16 chrome: si la BD falla NO se cae...`; `✔ T-10 fallback: BD caída no rompe resolveHomeView...`; `✔ T-06 WhatsApp: settings null/valor; fallo de DB → null + log...`; `✔ T-06 legal: 2/1/0 publicadas; aviso estructurado; fallo → [] sin romper`; `✔ T-20 firma de imagen ... faltante 503` | ✅ |
| AC-HE-32 no-store y shell | T-10, T-16, T-28 | `✔ T-16 layout único, skip link, páginas hijas sin chrome ni mocks y no-store`; `✔ T-22 route handler preview ... no-store/noindex...`; `✔ T-05 ...`; `✔ T-09 estático: exports de precio sin 'use cache'...` | ✅ |
| AC-HE-33 env | T-20, T-23, T-25, T-27 | `✔ T-20 firma de imagen ... faltante 503...`; `test:audit-env` dentro de `npm run test:unit` verde; `.env.example` documenta Cloudinary sin valores; UI explica estado (`✔ T-23/T-26 UI admin home...`) | ✅ |
| AC-HE-34 destino page → content_pages | T-03, T-06, T-19, T-24, T-26 | `✔ T-06 queryPublishedPageSlugs devuelve solo publicadas`; `✔ T-06 destinos: ... page...`; `✔ T-19 DAL ... validación de precio/destinos`; `✔ T-03 ids inválidos, UUID inválido, page fuera de contrato` | ✅ |
| AC-HE-35 consumo de activos paginas-html | T-06, T-15, T-16, T-20, T-27 | `✔ T-26/T-27 estática: delegación, sin secretos ni sanitizer propio...`; `✔ T-20 assert estático: delegación sin HMAC ni secreto duplicado`; `✔ T-15 footer consume helper legal...`; `git diff --stat origin/main..HEAD -- src/features/content-pages src/lib/html src/lib/cloudinary tests/paginas` → vacío (0 archivos tocados) | ✅ |

## T-27 — Evidencia estática de seguridad

- `git diff --stat origin/main..HEAD -- src/features/content-pages src/lib/html src/lib/cloudinary tests/paginas` → **sin salida** (`paginas-html` no tocado por esta feature).
- `rg -n 'dangerouslySetInnerHTML' src/features/shop-home src/features/admin` → sin coincidencias nuevas de home (solo código preexistente fuera de scope si hubiera).
- `rg -n 'createHmac'` en el área: única coincidencia `src/features/admin/infra/crypto.ts` (prexistente, hashing de auditoría, no firmador Cloudinary); `signHomeImageUpload` delega en `src/lib/cloudinary/sign-upload.ts` (assert estático `T-20`).
- `rg -n 'TU_NUMERO' src emails` → **0 coincidencias**.
- `rg -n 'api_secret|CLOUDINARY_API_SECRET'` en cliente/respuestas → sin exposición (assert estático `T-20`).
- IDOR: `✔ T-26/T-27 IDOR/BOLA: inputs estrictos rechazan pageId y campos extra`.
- Rate limit / CSRF / authz: `✔ T-20 firma ... rate limit`, `✔ T-21 actions: authz 401/403...`, `test:admin` 203/203.
- Logs/audit sin contenido completo ni PII: `✔ T-18 auditBeforeAfter devuelve shape acotado sin contenido completo`, `✔ T-17/T-16` logs de fallo sin DSN/HTML.

## T-28 — Rendimiento y no-store (mediciones registradas)

- Chrome: hit `≤2` queries, miss `≤3` queries (`✔ T-16 chrome presupuesto`); snapshot de settings/moneda/soporte/saldo en 1 query (`✔ T-16 snapshot`).
- Datos del home: `✔ T-10 PG ... ≤ presupuesto de queries` (presupuesto contador de Pool, duración real del test `2935.997426ms` para el caso PG completo); `✔ T-09 PG ... ≤3 queries` (`669.315011ms`); `✔ T-10 destinos: sin destinos no consulta; sin page dinámica no consulta content_pages`.
- Promo batch/0/4/8: resolución en lote sin N+1 verificada por `✔ T-09 PG: paridad batch vs resolveUnitPrice y ≤3 queries` y `✔ T-09 puro: moneda inválida se rechaza sin tocar BD; 0 variantes → []`.
- Cache de contenido: `✔ T-05 cache hit no consulta DB; invalidación vuelve a consultar` (TTL 300 s en implementación y test de invalidación `revalidateTag`).
- No-store: layout `force-dynamic` + `✔ T-16 layout ... no-store`; preview `Cache-Control: no-store` + `noindex` (`✔ T-22 route handler preview`). `Vary: Cookie` no se usa como mecanismo de separación (la moneda se resuelve request-time; `✔ T-16 snapshot ... cookie vendible gana al default` y `✔ T-14 header ... moneda efectiva`).
- Límite honesto: no se ejecutó muestreo p95 repetido ni `EXPLAIN` contra la BD de test en este cierre; la evidencia son contadores de query deterministas de los tests de integración y la duración registrada arriba. Queda como mejora de instrumentación, no como fallo de gate.

## Commit table (apply `origin/main..HEAD`)

| Commit | Mensaje |
|---|---|
| `f7cf966` | docs(home): registrar decisiones del dev 2026-12-14 en design |
| `de0a5ee` | feat(home): agregar códigos de error de dominio HOME_* (T-01) |
| `6aeb511` | feat(home): contrato de tipos, límites y DEFAULT_HOME_CONTENT (T-02) |
| `a20db5f` | feat(home): schema Zod estricto, anti-precio y canonicalización (T-03) |
| `9166db7` | feat(home): migración aditiva 0027 y esquema sincronizado (T-04) |
| `6f9dd19` | feat(home): tag de caché y lector de home publicado con fallo no cacheado (T-05) |
| `650d2e8` | feat(home): resolución batch de destinos, WhatsApp y adaptador legal (T-06) |
| `ecff2df` | feat(home): seed día 1 idempotente con contenido v1/v2 (T-07) |
| `24d0ee9` | feat(home): resolver y validadores de ImageSource con fallback local (T-08) |
| `2069bd5` | test(home): cobertura de allowlist, public_id, URL externa y fallback de imagen (T-08) |
| `4d19860` | feat(precios): resolución en lote de precios con paridad al resolver individual (T-09) |
| `fd908c8` | test(precios): contrato puro y guardia estática de precios en lote (T-09) |
| `a1864ff` | test(precios): paridad PG batch vs single y presupuesto de queries (T-09) |
| `22f1e8b` | feat(home): consulta de productos promocionales y tipos de vista (T-10) |
| `8718d5c` | feat(home): resolución de promociones, categorías y destinos con fallback seguro (T-10) |
| `49999a0` | feat(home): getHomeView request-time con secciones ordenadas y fallback resiliente (T-10) |
| `29aa820` | test(home): cobertura de fallback, destinos y resolución PG de la vista (T-10) |
| `96cb7f8` | feat(home): HomeView ordenado, página sin chrome y carrusel con slides resueltos (T-11) |
| `ba37aed` | test(home): render de HomeView orden/visibilidad y helpers de componente (T-11) |
| `ce7ab9c` | test(home): carrusel accesible con durationMs, reduced-motion y destinos seguros (T-12) |
| `6fd5a34` | feat(home): tarjetas de promoción con ribbon y precio batch sin PriceSlot (T-13) |
| `de94ca5` | test(home): ribbon, precios batch y paridad de PriceSlot en tarjetas (T-13) |
| `c06c7a8` | feat(home): navegación de categorías y promo con destinos seguros (T-14) |
| `d0de769` | feat(home): StoreHeader con logo, menú, saldo real y drawer accesible (T-14) |
| `e0eaa65` | test(home): cobertura de header, categorías, promo y drawer (T-14) |
| `0b9a66c` | feat(home): StoreFooter resuelto con legales, redes, WhatsApp y año (T-15) |
| `ab785da` | test(home): cobertura de footer, redes, WhatsApp y legales (T-15) |
| `c8d365d` | feat(home): snapshot de chrome en una query y moneda derivada (T-16) |
| `aaafc06` | feat(home): resolución pura del chrome con default seguro y fallos aislados (T-16) |
| `ab7fb5d` | feat(home): layout (shop) dueño único del chrome + skip link + loadShopChrome (T-16) |
| `bd10e37` | refactor(shop): páginas de catálogo, carrito, soporte y pedido sin chrome ni mocks (T-16) |
| `f45948f` | feat(checkout): aviso legal con enlaces publicados y omisión sin bloquear (T-16/O1) |
| `b935a1d` | test(home): chrome, snapshot, fallback de BD, presupuesto de queries y recuperación (T-16) |
| `ff5759b` | test(shop): layout único, skip link, páginas migradas y aviso legal (T-16) |
| `c63726d` | feat(admin): runAdminMutation con códigos de dominio, afterCommit y resumen de auditoría (T-18) |
| `8eaa4d9` | feat(admin): validación y destinos del home en DAL (T-19) |
| `4acf8f9` | feat(admin): escrituras atómicas de home con concurrencia y auditoría (T-19) |
| `8933ac8` | feat(admin): lectura del editor de home con versiones, categorías y productos (T-19) |
| `2e3d266` | feat(admin): exporta DAL de home y búsqueda server-side de productos (T-19) |
| `bdfa362` | test(admin): DAL de home con validación, publicación atómica, restauración y concurrencia (T-19) |
| `d42eb40` | feat(admin): firma de subida de imágenes delegada al firmador compartido (T-20) |
| `2fe5738` | feat(admin): Server Actions de home con sesión real y mapeo de errores (T-21) |
| `9c79fb4` | feat(admin): Route Handler y carga directa de preview de home (T-22) |
| `5a5e64d` | feat(admin): página interna de vista previa del home con banner y warnings (T-22) |
| `bf58097` | feat(admin): campos base y editor de destinos del home (T-23) |
| `ba7f81c` | feat(admin): campo de imagen del home con subida firmada y URL https (T-23) |
| `8fa7a31` | feat(admin): editores de hero y promociones con búsqueda de productos (T-23) |
| `fdc340e` | feat(admin): editores de ventajas y métodos de pago read-only (T-23) |
| `4282be2` | feat(admin): editor de header del home con logo, menú, promo y categorías (T-23) |
| `cb1e358` | feat(admin): editor de footer del home con grupos, enlaces y redes (T-23) |
| `562e5cc` | feat(admin): historial del home con vista previa y restauración confirmada (T-23) |
| `36fdd98` | feat(admin): orquestador del editor del home con guardar, publicar, conflicto e historial (T-23) |
| `42d8ed2` | feat(admin): ruta /admin/home y entrada en la navegación admin (T-23) |
| `aa7e337` | test(home): cumplimiento estático de UI admin, seguridad y delegación (T-23/T-26/T-27) |
| `219bf57` | fix(home): corregir efecto de búsqueda y limpiar imports sin uso |
| `f81b09e` | test(home): registrar actions del home en la matriz authz 401/403 |

Todos los commits sin trailers de atribución a IA (`0` coincidencias de `Co-authored-by`/Grok Build verificadas).

## Grupos completados y pendientes

- **Completados:** T-01..T-30 (4 grupos: modelo/persistencia; home público/chrome/checkout; admin/actions/preview/editor; verificación/regresiones/cierre).
- **Pendientes:** ninguno de los grupos base. T-31 es condicional y no aplica: no hubo enmiendas adicionales del dev; `emails/**` permanece sin cambios según O3.

## Desvíos con porqué

1. **BD de test `playnex_applyhome_test`** en lugar del nombre histórico de la spec (`playnex_spechome_test`): pedido explícito del dev para evitar colisiones; reflejada en `reports/mutation/local-pg.env` y `DATABASE_URL_TEST`.
2. **O1/O3:** el checkout omite enlaces legales no publicados sin bloquear ni redirigir; `emails/**` no se toca en este apply (correos transaccionales no se bloquean; enlace legal de correos pertenece a `plantillas-correo`). El footer y `/admin/home` muestran aviso estructurado/advertencia.
3. **O2:** preview por Route Handler `/admin/home/preview` + rewrite a `/admin-preview/home` para 401/403/404 exactos sin tocar `admin/layout.tsx`.
4. **Q1:** imports reales de `main`: `getPublishedLegalLinks()` vía `src/features/content-pages/data/legal-links.ts`, `signCloudinaryUpload` vía `src/lib/cloudinary/sign-upload.ts`, `CONTENT_PAGES_TAG` vía `src/lib/cache/content-tags.ts`; sin HMAC ni sanitizer propios.
5. **Migración:** número libre real `0027_home_editable.sql` (la `0026` ya existía en `main`), calculado por tests y no hardcodeado.

## Deuda técnica y preguntas abiertas

- Enlace legal en correos transaccionales: sigue en `specs/plantillas-correo` (fuera de scope O3); este apply no lo modifica.
- Instrumentación de performance: contadores deterministas en tests; no se agregó benchmark p95 ni plan `EXPLAIN` automatizado al gate.
- Verificación visual manual en 375/768/1280: cubierta por tests estáticos/componentes de a11y y tokens; no se ejecutó captura de navegador real en este entorno.
- T-31 (enmiendas condicionales adicionales): no ejecutada por falta de nuevas decisiones del dev.
