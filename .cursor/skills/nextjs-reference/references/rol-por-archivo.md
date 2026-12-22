# Rol por archivo y frontera server/cliente

> Resuelve el choque entre las reglas glob del kit y Next: `frontend-layers.mdc` matchea `**/*.tsx`, así que se dispara también sobre Server Components (y sobre actions escritas en `.tsx`). Esta tabla decide cuál aplica. Precedencia: constitución > esta skill > frontend/backend-reference.

## Cómo clasificar un archivo (en este orden)

1. ¿Tiene `'use client'` arriba, o solo lo importan archivos `'use client'`? → **Frontend.** `frontend-layers.mdc` aplica completo: estado de servidor con librería (React Query/SWR), sin fetch en componentes de presentación, etc.
2. ¿Tiene `'use server'` (archivo o función)? → **Controller público.** `patterns-by-layer.mdc` → Controllers: valida, autoriza, llama al use-case, traduce el resultado. Cero lógica de negocio.
3. ¿Es `app/**/route.ts`? → **Controller HTTP.** Igual que el punto 2, con respuesta RFC 9457 en error.
4. ¿Importa `'server-only'` y toca BD/API externa? → **DAL / Repository.** Autoriza y devuelve DTO.
5. ¿Es un componente en `app/` o `features/*/components` sin directiva? → **Server Component (presentación server).**

## Server Components — lo que cambia respecto de `frontend-layers.mdc`

| `frontend-layers.mdc` dice | En un Server Component | Por qué |
|---|---|---|
| "Ningún componente importa un cliente HTTP" | Sigue valiendo: no importa `fetch` crudo ni el ORM. Llama a una función del DAL/use-case (`await getProjects(user)`) | El DAL ES la capa de datos; llamarla directo no es mezclar capas |
| "Estado de servidor con React Query/SWR" | NO aplica. El dato llega por `await` en el render | React Query es para cliente; en server duplica cache y manda JS de más |
| "Separación presentación/estado/datos" | Se cumple con: Server Component (presentación) → DAL (datos). Sin hook intermedio | No hay estado cliente que orquestar |

**Prohibido en Server Components:** `fetch('/api/...')` a un Route Handler propio para reusar lógica → hop de red extra y doble autorización. La lógica compartida va a `use-cases.ts`/DAL y ambos la llaman directo.

## `'use client'` — lo más abajo posible

`'use client'` en un layout o página raíz convierte todo el subárbol en JS de cliente y anula RSC. Se empuja a la hoja interactiva (botón, form, widget). Hallazgo de audit 🟡 si está en `layout.tsx` sin razón escrita.

## Data Access Layer (DAL) — el patrón que recomienda la guía oficial de data security

- Módulos con `import 'server-only'`: el build falla si un Client Component los importa. Es la fitness function más barata del stack; va en todo módulo con BD, secretos o lógica interna.
- Cada función del DAL **autoriza adentro** (ESTE usuario, ESTE recurso — constitución → IDOR/BOLA) y **devuelve un DTO** con allowlist de campos (constitución → allowlist de lectura). Nunca la fila del ORM.
- Props que cruzan a un Client Component se serializan al navegador: lo que pasás como prop, el usuario lo ve. Pasá el DTO mínimo.
- **Taint APIs** (`experimental.taint`: `taintObjectReference` / `taintUniqueValue`): capa extra opcional para secretos (tokens, hashes). No reemplaza filtrar en el DAL.
- `NEXT_PUBLIC_*` se inlinea en el bundle del cliente: nunca un secreto (ya es señal del gate en el preset).

## Tamaño de la capa — anti-sobreingeniería

Proyecto chico: `features/<x>/data.ts` con `server-only` hace de DAL. Carpeta `dal/` separada solo cuando varias features comparten acceso a la misma entidad (Rule of Three). Detalle de estructura: `estructura.md`.
