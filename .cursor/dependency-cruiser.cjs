/** Fitness function de capas (constitución → "dependencias solo hacia adentro").
 *  npm i -D dependency-cruiser ; gate en sdd.receipt.json: "arch": "node .cursor/scripts/sdd/arch-guard.mjs src"
 *  (arch-guard falla también si cruza 0 módulos: depcruise no soporta TypeScript >= 7 → verde falso sin el guard). Los paths asumen <módulo>/{domain,application,infrastructure,presentation};
 *  si tu estructura es otra, ajustá SOLO las regex de `path`, no la intención de cada regla. */
module.exports = {
  forbidden: [
    {
      name: "domain-no-importa-nada-de-afuera",
      comment: "El dominio no conoce framework, ORM, HTTP ni otras capas.",
      severity: "error",
      from: { path: "^src/.*/domain/" },
      to: { path: "^src/.*/(application|infrastructure|presentation)/|node_modules/(@nestjs|typeorm|@prisma|prisma|express|axios)" },
    },
    {
      name: "application-no-importa-infra-ni-presentation",
      comment: "Los casos de uso hablan con puertos (interfaces del dominio), no con adapters ni controllers.",
      severity: "error",
      from: { path: "^src/.*/application/" },
      to: { path: "^src/.*/(infrastructure|presentation)/|node_modules/(typeorm|@prisma|prisma|express)" },
    },
    {
      name: "presentation-no-toca-persistencia",
      comment: "Controllers no importan repositories/ORM: pasan por el caso de uso.",
      severity: "error",
      from: { path: "^src/.*/presentation/" },
      to: { path: "^src/.*/infrastructure/(persistence|repositories)/|node_modules/(typeorm|@prisma|prisma)" },
    },
    {
      name: "modulos-no-se-importan-por-dentro",
      comment: "Un módulo consume a otro por su índice público (contrato), no por archivos internos.",
      severity: "error",
      from: { path: "^src/modules/([^/]+)/" },
      to: { path: "^src/modules/(?!$1/)[^/]+/(?!index\\.ts$).+" },
    },
    { name: "no-circular", severity: "error", from: {}, to: { circular: true } },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    tsConfig: { fileName: "tsconfig.json" },
    tsPreCompilationDeps: true,
    exclude: { path: "\\.(spec|test)\\.ts$" },
  },
};
