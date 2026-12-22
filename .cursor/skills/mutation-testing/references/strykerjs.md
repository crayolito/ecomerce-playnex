# StrykerJS

> Leer para instalar, configurar o ejecutar en JS/TS. Índice: `../SKILL.md`.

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
