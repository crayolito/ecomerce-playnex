# tema-sweep-publicacion

Cobertura ODD para publicar en `main` el barrido de tema ya integrado desde `integ/2026-12-15` (HEAD `106a384`) y continuar el cierre de la integración. Branch: `main` · Runner: `npm run sdd:verify`.

Paths: src/features/auth-pages/**, src/features/chat/**, src/features/cuenta/**, src/features/entrega/**, src/features/vemper/**
Estado: cerrada
Lectura: .cursor/rules/constitution-fases.mdc 291ae5bf
Aprobado por dev: 2026-12-15 sha256:f184922cb861 (sellado por agente; dev dijo: "si autorizo")

## Specs

- **S1** — Pedido textual del dev (2026-12-15): "si autorizo" — en respuesta a la propuesta de crear y aprobar un documento ODD nuevo que cubra los paths sensibles del barrido de tema para desbloquear el pre-push de `main`.
- **S2** — El documento cubre en "Paths:" los 5 globs sensibles que el hook `pre-push` bloqueó del rango `e35568d..106a384`: `src/features/auth-pages/**`, `src/features/chat/**`, `src/features/cuenta/**`, `src/features/entrega/**`, `src/features/vemper/**`; el cambio subyacente es el barrido ya integrado (commits `24b2157`, `590531c`, `d5ff722`, `e7f3b29`), sin cambios de código nuevos en este documento.
- **S3** — Verificación: `npm run sdd:verify` verde (6/6 gates rápidos) y `git push origin main` sin force con este documento abierto y aprobado.

## Tasks

- [x] **T1** (S1–S3) — Crear, aprobar (`--dev-dijo "si autorizo"`) y commitear este documento para habilitar el push de `main`; luego empujar `origin main` sin force. Route: inline. Cerrado 2026-12-15 (ver L2).

## Log

- **L1** (2026-12-15) — Pedido textual del dev: "si autorizo" (respuesta a la propuesta de crear un documento ODD nuevo que cubra los paths del barrido de tema para desbloquear el push de `main`). Contexto: el `pre-push` rechazó `e35568d..106a384` porque `odd/tasks/tema-sitio-sweep.md` está cerrada.
- **L2** (2026-12-15) — Cierre autorizado por el dev con cita textual: "autorizo cerrar odd/tasks/tema-sweep-publicacion.md y pushear ese commit de cierre a main". `## Specs` sin cambios; se marca T1 y `Estado: cerrada`. Recibo SDD verde (6/6 gates rápidos) y push a `main` sin force.
