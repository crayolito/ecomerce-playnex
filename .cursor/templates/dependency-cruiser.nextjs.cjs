/** Fitness function de capas para NEXT.JS con estructura feature-based (nextjs-reference/references/estructura.md).
 *  Uso: copiar sobre .cursor/dependency-cruiser.cjs en proyectos Next, y en sdd.receipt.json el gate "arch":
 *    "node .cursor/scripts/sdd/arch-guard.mjs src"                          (si el código vive en src/)
 *    "node .cursor/scripts/sdd/arch-guard.mjs app features lib components"  (si vive en la raíz)
 *  Límite conocido: depcruise NO ve directivas ('use client' / 'use server'). La frontera server→cliente la cubre
 *  `import 'server-only'` (falla el build). Estas reglas cubren la dirección de dependencias. Ajustá SOLO las regex de path. */
const P = "^(?:src/)?"; // raíz o src/
module.exports = {
  forbidden: [
    {
      name: "use-cases-sin-framework-ni-orm",
      comment: "Lógica pura: testeable sin Next ni BD. El acceso a datos entra por parámetro (constitución → dependencias hacia adentro).",
      severity: "error",
      from: { path: `${P}features/[^/]+/use-cases(\\.ts|/)` },
      to: { path: `node_modules/(next|react-dom|@prisma|prisma|drizzle-orm|typeorm|pg|mysql2)/|${P}app/` },
    },
    {
      name: "features-no-importan-app",
      comment: "app/ es solo routing: invoca features, nunca al revés.",
      severity: "error",
      from: { path: `${P}features/` },
      to: { path: `${P}app/` },
    },
    {
      name: "compartido-no-importa-features",
      comment: "components/ y lib/ son compartidos: si dependen de una feature, no son compartidos.",
      severity: "error",
      from: { path: `${P}(components|lib)/` },
      to: { path: `${P}(features|app)/` },
    },
    {
      name: "hooks-cliente-no-tocan-dal",
      comment: "hooks/ corre en el navegador: nunca importa el DAL (data.ts / dal/). Server Components sí pueden — por eso la regla es sobre hooks.",
      severity: "error",
      from: { path: `(^|/)hooks/` },
      to: { path: `${P}(dal/|features/[^/]+/data\\.ts$)` },
    },
    {
      name: "features-se-consumen-por-indice",
      comment: "Una feature usa otra por su index.ts público, no por archivos internos.",
      severity: "error",
      from: { path: `${P}features/([^/]+)/` },
      to: { path: `${P}features/(?!$1/)[^/]+/(?!index\\.ts$).+` },
    },
    { name: "no-circular", severity: "error", from: {}, to: { circular: true } },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    tsConfig: { fileName: "tsconfig.json" },
    tsPreCompilationDeps: true,
    exclude: { path: "\\.(spec|test)\\.tsx?$|\\.next/" },
  },
};
