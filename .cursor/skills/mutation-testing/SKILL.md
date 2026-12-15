---
name: mutation-testing
description: Configurar y ejecutar mutation testing con Stryker según el stack del proyecto (StrykerJS para Angular/Nest/Next/React/Node TS-JS; Stryker.NET para .NET). Cargar cuando la constitución → Testing lo dispare (camino crítico / nivel 3), cuando la verificación deba correr mutation sobre un módulo tocado, o cuando el dev pida instalar, configurar o interpretar Stryker. NO cargar para tests normales — esto es solo la capa de mutación.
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

## StrykerJS — instalación y config base

```bash
npm i -D @stryker-mutator/core @stryker-mutator/<runner>-runner
```

`stryker.config.json` mínimo — acotado al módulo crítico, NUNCA `src/**` entero:

```json
{
  "$schema": "./node_modules/@stryker-mutator/core/schema/stryker-schema.json",
  "testRunner": "jest",
  "mutate": [
    "src/payments/**/*.ts",
    "!src/**/*.spec.ts",
    "!src/**/*.dto.ts",
    "!src/**/migrations/**",
    "!src/**/*.module.ts"
  ],
  "incremental": true,
  "thresholds": { "high": 80, "low": 60, "break": null },
  "reporters": ["html", "clear-text", "progress"]
}
```

- **`incremental: true` siempre**: en PRs solo re-muta lo cambiado; el archivo `.stryker-tmp`/`stryker-incremental.json` va al `.gitignore` o a cache de CI, no al repo.
- **`break`**: dejalo `null` por defecto; solo se fija (p.ej. 70) en módulos de dinero/auth y con acuerdo del dev — un break global convierte mutation en bloqueo permanente y muere por fatiga.
- Excluí de `mutate`: specs, DTOs/tipos, migrations, módulos de wiring (`*.module.ts`), config. Mutar un DTO produce mutantes "equivalentes" que nadie puede matar.
- Vitest runner: `coverageAnalysis` se ignora y Browser Mode no está soportado — no pelees contra eso.
- Nest: el jest-runner usa la config Jest existente (`configFile` si no está en la raíz). Next: apuntá `mutate` a lógica pura (`lib/`, `services/`) — mutar componentes de página rinde poco.

Ejecución (verify usa EXACTAMENTE esto y pega salida + exit code como evidencia):

```bash
npx stryker run --mutate "src/payments/**/*.ts" --incremental
```

## Stryker.NET

```bash
dotnet tool install -g dotnet-stryker   # o local: dotnet tool install dotnet-stryker
cd tests/MyProject.Tests                # se corre desde el proyecto de TEST
dotnet stryker --project MyProject.csproj
```

`stryker-config.json` (en el proyecto de test) con el mismo criterio: `mutate` acotado al namespace crítico, thresholds 80/60, `since` (equivalente a incremental: muta solo el diff contra una rama) para PRs:

```json
{
  "stryker-config": {
    "project": "MyProject.csproj",
    "mutate": ["**/Payments/**", "!**/Migrations/**", "!**/*Dto.cs"],
    "thresholds": { "high": 80, "low": 60, "break": 0 },
    "since": { "target": "main" }
  }
}
```

## Cómo se interpreta (para verify y para el dev)

- **Score no es el objetivo; los mutantes vivos sí.** Un mutante vivo en lógica de dinero/auth = un bug que tus tests no verían → hallazgo de verify, con archivo:línea y el mutador (p.ej. `>=` → `>`).
- Mutantes vivos en logging, mensajes o mapeos triviales = ruido aceptable; anotalos, no bloquees.
- Mutante "equivalente" (imposible de matar) → `// Stryker disable next-line <mutador>: <por qué>` con justificación, nunca disable a nivel archivo por comodidad.
- Score bajo con cobertura alta = los tests ejecutan el código pero no afirman nada — ese es exactamente el "sello vacío" que la constitución prohíbe.

Salida obligatoria al usar esta skill: comando ejecutado + score + lista de mutantes vivos en lógica crítica + `📚 Referencias cargadas: [mutation-testing]`.
