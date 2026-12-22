# Stryker.NET

> Leer para instalar, configurar o ejecutar en .NET. Índice: `../SKILL.md`.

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
