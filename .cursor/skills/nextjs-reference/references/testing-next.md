# Testing en Next — el CÓMO

> El QUÉ (escala de 3 niveles, recovery, segundo eje, mutation) lo define la constitución → Testing y no cambia por framework. BD en tests: `test-infra/SKILL.md`.

## Qué herramienta para qué pieza

| Pieza | Herramienta | Nota |
|---|---|---|
| `use-cases.ts` (lógica pura) | Vitest unit | Acá vive la mayoría de los tests de lógica — es la razón para mantener la capa sin `next/*` |
| DAL / `data.ts` | Vitest de integración contra BD efímera (`test-infra`) | `server-only` se mockea en el setup de Vitest (`vi.mock('server-only', () => ({}))`) |
| Server Action / Route Handler | Invocación directa como función / request (Vitest) | Tests de authz: sin sesión, otro usuario, rol insuficiente (ver `auth.md`) |
| Client Components y Server Components **síncronos** | Vitest + Testing Library | — |
| Server Components **async** | **E2E (Playwright)** | Vitest no los soporta (docs oficiales de Next): no los fuerces con hacks de render |
| Flujo crítico completo | E2E sobre build de producción (`next build && next start`) | En dev los errores y el cache se comportan distinto que en prod |

## Reglas

- E2E contra `next start`, no `next dev`: el mensaje de error de una action lanzada y el cache difieren entre modos.
- E2E marcado aparte (`test:e2e`) y corrido en CI; si el proyecto lo tiene, se agrega como gate en `sdd.receipt.json`.
- Mutation (nivel 3): `mutate` sobre `use-cases.ts` y `data.ts` del módulo crítico, nunca sobre componentes (`mutation-testing/SKILL.md`).
