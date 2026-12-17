# storefront-header-barra-moneda — utility bar configurable y BOB centrado

Objetivo: barra utility configurable desde admin (apagada por default); centrar texto BOB en el header. Branch: `feat/storefront-header-barra-moneda`. Runner: `npm run test:home-editable` + `test:storefront`.

Paths: src/features/shop-home/components/header-utility-bar.tsx, src/features/shop-home/components/store-header.tsx, data/home-editable.types.ts, data/home-editable.ts, src/features/admin/components/admin-home-header-editor.tsx, src/features/admin/data/home-schemas.ts, src/features/shop-home/**, tests/home-editable/**, tests/storefront/**, src/app/(shop)/layout.tsx, scripts/seed-home-editable.mts
Estado: cerrada
Lectura: .cursor/rules/constitution-fases.mdc 291ae5bf
Aprobado por dev: 2026-12-17 sha256:ffeaad18544a (sellado por agente; dev dijo: "Implement the plan as specified")

## Specs

- **S1** — Pedido: barra «Entrega instantánea 24/7» configurable desde admin, apagada por defecto. Sin hardcode de mensajes.
- **S2** — Compatibilidad: versiones publicadas sin el campo → interpretadas apagadas (defaults Zod).
- **S3** — Centrar verticalmente el texto «BOB» en el indicador de moneda del header; selector BOB/USD intacto.
- **S4** — Tests. `Risk: item 3 (chrome del home publicado; defaults seguros)`.

## Tasks

- [x] T1 — S1–S4 — delegated — hecho — Implementación + tests. `npm run test:home-editable` 96/96; `npm run typecheck` OK.

## Log

- L1 (2026-12-17): Plan autorizado «Implement the plan as specified» F8.
- L2 (2026-12-17): T1 implementado. `chrome.header.utilityBar: { enabled, messages[] }` (default `enabled: false`, `messages: []`; Zod `.default` para versiones viejas). Admin editor: toggle + lista máx 5. StoreHeader no renderiza barra si disabled/sin mensajes. BOB: `inline-flex items-center justify-center`. Superficies extra necesarias: `src/app/(shop)/layout.tsx`, `src/features/shop-home/content/schema.ts`, `scripts/seed-home-editable.mts`. Verificación: `test:home-editable` 96 pass; typecheck OK. Feature sigue abierta (sin commit).

- L3 (2026-12-17): Merge a main. Estado: cerrada.
