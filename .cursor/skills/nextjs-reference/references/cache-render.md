# Cache y render (Next 16)

> Verificado 2026-09-22 contra docs de Next 16. Si el proyecto está en 15, el modelo de cache es otro: leé `versiones-seguridad.md` antes de aplicar esto.

## Modelo de Next 16: nada se cachea salvo que lo pidas

- **Cache Components** se habilita con `cacheComponents: true` en `next.config` (reemplaza el viejo `experimental.ppr`). Con eso cada ruta mezcla: estático (prerender), cacheado (`'use cache'`) y dinámico (streaming con `<Suspense>`).
- `'use cache'` en función o componente + `cacheLife(...)` (cuánto vive) + `cacheTag(...)` (para invalidar).

## Invalidación — cuál usar

| API | Dónde | Semántica | Usar cuando |
|---|---|---|---|
| `updateTag(tag)` | Solo Server Actions | Read-your-writes: el que escribió ve el cambio ya | Después de una mutación del usuario |
| `revalidateTag(tag, perfil)` | Actions / Route Handlers | Stale-while-revalidate. **En 16 el 2º argumento (perfil de cacheLife) es obligatorio**; la forma de un argumento está deprecada | Webhook o proceso externo cambió datos |
| `refresh()` | Solo Server Actions | Re-render de lo dinámico sin tocar cache | Contadores, estados en vivo |

Proyecto migrado de 15 → 16: grep de `revalidateTag(` con un solo argumento es tarea obligatoria de la migración.

## Regla de seguridad del cache — incluí la audiencia

Todo `'use cache'` sobre datos de usuario es un bug de fuga esperando pasar: la entrada cacheada la ve el siguiente usuario. Cachear solo datos públicos o con la identidad del usuario como parte de la clave; datos por usuario → dinámico. Hallazgo 🔴 si se cachea algo que depende de la sesión sin keyear por ella.

## Estrategia de render por ruta — decidida, no default

Por ruta crítica, el documento ODD declara: estática / cacheada (con qué `cacheLife` y qué tag la invalida) / dinámica. "Quedó el default" no es decisión. Presupuesto de bundle y Core Web Vitals: `frontend-reference/references/performance.md` (no cambia por Next).

## Suspense y streaming

`loading.tsx` genérico por ruta es el piso; boundaries `<Suspense>` por componente lento es lo que mejora percepción real. Accesibilidad del contenido que llega en partes (foco, anuncios): `frontend-reference/references/accessibility.md`.
