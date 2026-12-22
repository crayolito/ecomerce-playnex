---
name: mutation-testing
description: "Trigger: Stryker, mutation testing, mutantes vivos, camino crítico nivel 3 (dinero, auth, webhooks, fulfillment). Configurar, ejecutar e interpretar Stryker por stack. NO cargar para tests normales."
license: Apache-2.0
metadata:
  author: kit
  version: "2.0"
---

# Mutation testing con Stryker — configuración por stack

> Regla madre (constitución → Testing): mutation corre SOLO sobre el **módulo crítico tocado** (nivel 3: dinero, auth, webhooks, fulfillment). Nunca sobre toda la codebase — es caro y el ruido entierra la señal. Si el repo no tiene Stryker y el cambio es nivel 3, esta skill es la guía para configurarlo (verify ya no solo "recomienda": ofrece instalarlo con esto).

## Paso 0 — detectar stack y runner ANTES de instalar nada

No asumas el runner: leelo del repo.

| Señal en el repo | Stack | Herramienta |
|---|---|---|
| `jest.config.*` o preset Jest (default de **NestJS**, común en Next/React) | JS/TS con Jest | StrykerJS + `@stryker-mutator/jest-runner` |
| `vitest.config.*` / `vite.config.*` con test (común en **React/Next** modernos) | JS/TS con Vitest | StrykerJS + `@stryker-mutator/vitest-runner` |
| `angular.json` con builder de test **Karma** | Angular clásico | StrykerJS + `@stryker-mutator/karma-runner` (guía Angular de la doc oficial de Stryker) |
| `angular.json` con builder de test **Vitest** (Angular moderno) | Angular nuevo | Intentar `vitest-runner` contra una config vitest standalone; si el builder de Angular no lo permite, fallback: **command runner** (`ng test --watch=false`). ⚠️ Integración menos madura — verificá la doc oficial vigente antes de prometer nada. |
| `*.csproj` / `*.sln` | .NET | **Stryker.NET** (`dotnet-stryker`) |

Notas de estado (verificar contra doc oficial si algo no cuadra — esto cambia):
- StrykerJS es **ESM puro** desde v7+; runners soportados: jest, vitest, karma, mocha, cucumber, tap y `command` como último recurso.
- El core y cada plugin de runner deben ir en la **misma versión mayor** (`@stryker-mutator/core@latest` + runner `@latest` juntos).

## Cómo se interpreta (para verify y para el dev)

- **Score no es el objetivo; los mutantes vivos sí.** Un mutante vivo en lógica de dinero/auth = un bug que tus tests no verían → hallazgo de verify, con archivo:línea y el mutador (p.ej. `>=` → `>`).
- Mutantes vivos en logging, mensajes o mapeos triviales = ruido aceptable; anotalos, no bloquees.
- Mutante "equivalente" (imposible de matar) → `// Stryker disable next-line <mutador>: <por qué>` con justificación, nunca disable a nivel archivo por comodidad.
- Score bajo con cobertura alta = los tests ejecutan el código pero no afirman nada — ese es exactamente el "sello vacío" que la constitución prohíbe.

Salida obligatoria al usar esta skill: comando ejecutado + score + lista de mutantes vivos en lógica crítica + `📚 Referencias cargadas: [mutation-testing]`.

Antes de instalar o ejecutar es OBLIGATORIO leer la de tu stack: JS/TS → `references/strykerjs.md`; .NET → `references/stryker-net.md`.
