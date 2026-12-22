# kit-sdd-sync — sincronización del kit SDD (.cursor)

Paths: .cursor/rules/**, .cursor/skills/**, .cursor/scripts/**, .cursor/agents/**, .cursor/INICIO.md
Estado: cerrada
Lectura: .cursor/rules/constitution-fases.mdc 932b5e9e
Aprobado por dev: 2026-12-22 sha256:99fcee77abdc (sellado por agente; dev dijo: "Kit aparte + mi unidad (Recomendado)")

## Specs

### S1 — Commit del sync del kit como unidad aparte

Pedido textual (decisión del dev ante árbol sucio con dos unidades mezcladas): «Kit aparte + mi unidad (Recomendado)» — primero un commit `chore(kit)` con los archivos `.cursor/**` (reglas compactadas, skills nuevas en `_shared/odd/`, `corto.mjs` y tests del kit, `verify-receipt.mjs`), después la unidad `antifraude-pagina-propia-y-miniaturas` con su recibo.

- El contenido del kit fue generado/actualizado por el propio kit (upgrade del stack), no por esta feature; el commit es de registro, sin cambios de código de producto.
- El gate `pre-commit` dispara sobre `frontend.md` (menciona `dangerouslySetInnerHTML` en su texto de seguridad): este doc lista los globs de `.cursor/` para que el gate lo acepte.

## Tasks

- [x] T1 · `git add .cursor` + commit `chore(kit)`, luego la unidad de la feature con `npm run sdd:verify`.

## Log

- L1 — Pedido original (verbatim): «Kit aparte + mi unidad (Recomendado)» (selección del dev en la pregunta sobre cómo manejar los commits con el árbol sucio).
- L2 — Kit validado por `npm run sdd:verify` (incluyó build y todas las gates sensibles) con `NEXT_PUBLIC_APP_URL=https://playnexstore.com` temporal; commit `f28202d chore(kit): sincroniza reglas, skills y scripts del kit SDD`.

Risk: none — solo documentación del kit; sin código de producto, BD, auth ni contratos.
