# pagos-confirmacion-qr — pagos unificados: mover confirmación QR a configuración de pagos

Objetivo: mover el panel «Pagos por confirmar» (`AdminPendingQrPanel`) de `/admin/pedidos` a la sección de pagos (`/admin/configuracion/pagos`), conservando `data-testid="admin-pending-qr"` y el flujo `confirmQrBobPaymentAction` sin cambios. Branch: `feat/pagos-confirmacion-qr`. Runner: `npm run test:admin-suite` + `test:pagos` + `test:entrega`.

Paths: src/app/(admin)/admin/pedidos/page.tsx, src/app/(admin)/admin/configuracion/pagos/page.tsx, src/features/admin/components/admin-payment-config-view.tsx, src/features/admin/components/admin-pending-qr-panel.tsx, tests/admin/**

Estado: abierta
Lectura: .cursor/rules/constitution-fases.mdc 291ae5bf
Aprobado por dev: 2026-12-18 sha256:4036702e2521 (sellado por agente; dev dijo: "Implement the plan as specified")

## Specs

- **S1** — Mover `AdminPendingQrPanel` de `/admin/pedidos` (`src/app/(admin)/admin/pedidos/page.tsx`) a la sección de pagos (`src/app/(admin)/admin/configuracion/pagos/page.tsx` / `admin-payment-config-view.tsx`), conservando `data-testid="admin-pending-qr"` y el flujo `confirmQrBobPaymentAction` sin cambios.
- **S2** — Dejar la carga de pendientes en Suspense igual que hoy; quitar el panel y su carga de `pedidos/page.tsx`.
- **S3** — Actualizar tests que esperan el panel en pedidos (buscar `admin-pending-qr` en `tests/`), sin eliminar cobertura de confirmación QR. Agregar cobertura de que el panel se renderiza en `/admin/configuracion/pagos` y ya no en `/admin/pedidos`.

## Tasks

- [x] T1 — S1–S3 — inline — done — Mover panel QR a pagos + ajustar página de pedidos + tests.

## Log

- L1 (2026-12-17): Plan autorizado «Implement the plan as specified» F5.
- L2 (2026-12-18): Implementación S1–S3. `src/app/(admin)/admin/configuracion/pagos/page.tsx` carga `listPendingQrPayments(adminDeps())` en `<Suspense>` y la pasa como `pendingQr` a `AdminPaymentConfigView` (prop opcional `ReactNode`), que la renderiza dentro del `<main>` tras el header. `src/app/(admin)/admin/pedidos/page.tsx` ya no importa ni carga el panel (`PendingQrData`/`PendingQrFallback`/`PendingQrLoadError` eliminados); se conserva `data-testid="admin-pending-qr"` y `confirmQrBobPaymentAction` en `admin-pending-qr-panel.tsx` sin cambios de flujo (solo se actualizó su comentario de ubicación). Tests: nuevo `tests/admin/pending-qr-placement.test.ts` (3/3) que verifica placement en pagos, ausencia en pedidos y conservación del testid/flujo; RED observado contra la base (stash de fuentes → falla `doesNotMatch` de pedidos y asserts de pagos ausentes), GREEN tras el cambio. Suites: `npm run test:admin-suite` 311/311; `npm run test:pagos` 196/196; `npm run test:entrega` 93/93. `Risk: none` (reubicación de UI; authz de página y acciones de pago sin cambios).
