# Next.js — fronteras y fuentes

> Leer ante duda de qué skill manda (errores, jobs, BD, UI, monorepo) o para ampliar esta skill. Índice: `../SKILL.md`.

## Fronteras con otras piezas — no dupliques criterio

- **Formato de error**: `.cursor/skills/error-contract/references/servidor.md` → sección "Transporte sin HTTP status". Acá solo cómo se cablea en Next.
- **Jobs / cron**: `.cursor/skills/backend-reference/references/jobs-scheduling.md`. Next no trae scheduler; acá solo el delta de runtime.
- **BD** (migraciones, Prisma, N+1): `.cursor/skills/database/SKILL.md`. Conexiones según runtime: `references/deploy-runtime.md`.
- **UI** (estado cliente, CSS, a11y, design language): `frontend-reference`. Next no cambia ese criterio.
- **Monorepo Next + Nest**: ambos índices, nunca los dos árboles. Si Nest es el backend real, Next queda como BFF/presentación y la lógica de negocio NO se duplica en actions.

## Fuentes para ampliar esta skill (no de memoria — constitución → Anti-invención)

Docs oficiales versionadas (`nextjs.org/docs`, llms.txt por versión), OWASP *Next.js Security Cheat Sheet*, y `vercel-labs/next-skills` como fuente de lectura (no instalar tal cual: sus defaults asumen Vercel y no conocen esta constitución).
