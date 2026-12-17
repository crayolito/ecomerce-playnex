# admin-home-sin-preview — quitar vista previa e historial; guard de cambios

Objetivo: en `/admin/home` quitar Vista previa (botón y panel) e Historial; detectar cambios sin guardar estilo Shopify (Descartar / Guardar); mejorar el layout en el espacio liberado. Branch: `feat/admin-home-sin-preview`. Entrega: commit de unidad. Runner: `npm run test:home-editable`.

Paths: src/features/admin/components/admin-home-view.tsx, src/features/admin/components/admin-home-history.tsx, src/features/admin/components/admin-home-preview.tsx, src/features/admin/components/admin-unsaved-changes-guard.tsx, src/features/admin/hooks/use-unsaved-changes-guard.ts, src/app/(admin)/admin/home/preview/**, src/app/(preview)/admin-preview/home/**, src/features/admin/data/home-preview-route.ts, src/features/shop-home/data/home-preview.ts, tests/home-editable/**
Estado: cerrada
Lectura: .cursor/rules/constitution-fases.mdc 291ae5bf
Aprobado por dev: 2026-12-17 sha256:6af6a659cb53 (sellado por agente; dev dijo: "Implement the plan as specified")

## Specs

- **S1** — Pedido del plan (dev): «1. si quitalo aprovedom es se espacio para mejorar… historial chau» y «al modifica algo al crea no se como ahce shoipfiy lo detecta no lo deja salir o ir otro le salta un boton descartar o guardar simple». En `/admin/home` se eliminan el botón/enlace «Vista previa», el pane embebido (iframe `/admin-preview/home`), el toggle «Historial» y la vista de historial. Se conserva Guardar borrador / Publicar / estado de borrador publicado.
- **S2** — Se elimina la infraestructura de preview del home: `src/app/(admin)/admin/home/preview/route.ts`, `src/app/(preview)/admin-preview/home/page.tsx`, `src/features/admin/data/home-preview-route.ts`, `src/features/admin/components/admin-home-preview.tsx`, `src/features/shop-home/data/home-preview.ts` y `admin-home-history.tsx`. NO se toca `/admin-preview/[id]` ni preview de páginas de contenido. Server actions `saveHomeDraft`/`publishHome`/`restoreHomeVersion` y tabla `page_versions` se mantienen (restore queda sin UI).
- **S3** — Guard de cambios sin guardar: si `dirty`, beforeunload + intento de salir/navegar muestra `AlertModal` con «Descartar» y «Guardar» (guardar = saveHomeDraft y continuar). Hook/componente reutilizable bajo `src/features/admin/` para reusar en productos (F3).
- **S4** — Layout: con el espacio liberado, el editor pasa a 2 columnas (nav + editor) en desktop; se quitan controles de preview/historial; tokens existentes, sin literales nuevos.
- **S5** — Tests: actualizar `tests/home-editable/admin-home-panel.test.ts` y `admin-home-ui-compliance.test.ts` para reflejar la eliminación de preview/historial (asserts que exigían `/admin/home/preview`, `Vista previa — no publicado`, `inert`, `Confirmar restaurar v`, iframe, Historial). Motivo declarado: el pedido del plan quita esas superficies. Agregar tests del guard (dirty bloquea; limpio deja pasar). `Risk: item 3 (quita preview/historial que otros tests y specs históricos consumían; se actualizan tests y se mantiene restore en backend)`.

## Tasks

- [x] T1 — S1–S5 — inline — hecha — Vista previa e historial quitados; guard Descartar/Guardar/Seguir editando; layout 2 columnas; tests home-editable 93/93.

## Log

- L1 (2026-12-17): Pedido del plan autorizado por el dev: «Implement the plan as specified» / Plan de cambios admin y tienda F1.
- L2 (2026-12-17): turnstile-solo-produccion aparcado en stash `turnstile-solo-produccion - aparcado para plan admin-tienda (2026-12-17)` antes de ramificar.
- L3 (2026-12-17): Implementado. Eliminados preview route/page/helpers/history. Guard reutilizable en `use-unsaved-changes-guard` + `AdminUnsavedChangesGuard`. Tests actualizados (asserts de preview/historial retirados con motivo en S5). `npm run test:home-editable` → 93/93.
- L4 (2026-12-17): `PLAYNEX_TEST_DB=playnex_adminhomesin_test NEXT_PUBLIC_APP_URL=https://playnexstore.com npm run sdd:verify` → 27/27 gates. Recibo en `.sdd/receipt.json` del árbol stageado. `Estado: cerrada`.
