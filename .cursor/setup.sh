#!/bin/sh
# Instala el kit SDD en el proyecto actual. Idempotente. Ejecutar desde la raíz del repo: sh .cursor/setup.sh
set -e
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "✖ No es un repo git. git init primero."; exit 1; }
cd "$ROOT"
command -v node >/dev/null || { echo "✖ Falta Node ≥18."; exit 1; }

git config core.hooksPath .cursor/githooks
chmod +x .cursor/githooks/* .cursor/setup.sh 2>/dev/null || true
# El chmod de arriba es solo en disco: el bit viaja en el índice (100755) o no
# viaja. Si algún hook quedó 100644, todo clon/CI arranca con el gate apagado.
if git ls-files -s .cursor/githooks 2>/dev/null | grep -q '^100644'; then
  git update-index --chmod=+x .cursor/githooks/* 2>/dev/null \
    && echo "✓ modo +x de los hooks registrado en git (stagealo para que viaje)" \
    || echo "⚠ hooks en 100644 en el índice: git update-index --chmod=+x .cursor/githooks/*"
fi

grep -qx '.sdd/' .gitignore 2>/dev/null || printf '\n# SDD receipt (local, no se commitea)\n.sdd/\n' >> .gitignore
grep -qx '.atl/' .gitignore 2>/dev/null || printf '\n# registro de skills de Gentleman (lo genera gentle-ai skill-registry refresh)\n.atl/\n' >> .gitignore
mkdir -p odd/tasks decisions
[ -f odd/tasks/README.md ] || printf '# odd/tasks/
Un documento por feature grande o de zona sensible (formato ODD: cabecera, ## Specs, ## Tasks, ## Log). Tareas chicas no dejan archivos. `_bypass.log` lo escribe el hook post-commit.
' > odd/tasks/README.md
[ -f decisions/README.md ] || printf '# decisions/\nUn archivo por decisión de un solo sentido (ADR). Plantilla: `.cursor/templates/adr.md`. Inmutables una vez `accepted`; se reemplazan con `superseded by`.\n' > decisions/README.md
touch odd/tasks/_bypass.log
# El log de bypass es append-only y cada rama le agrega líneas: union evita el conflicto en cada merge.
grep -qF 'odd/tasks/_bypass.log merge=union' .gitattributes 2>/dev/null || printf '\n# log append-only del kit SDD: se juntan las líneas de ambas ramas\nodd/tasks/_bypass.log merge=union\n' >> .gitattributes
# Worktrees del kit (wt.mjs): config local con tope, puertos y BD por slot.
[ -f .cursor/sdd.worktrees.json ] || cp .cursor/templates/sdd.worktrees.json .cursor/sdd.worktrees.json

if [ -f package.json ] && ! grep -q '"dependency-cruiser"' package.json; then
  npm i -D dependency-cruiser >/dev/null 2>&1 && echo "✓ dependency-cruiser instalado" || echo "⚠ no pude instalar dependency-cruiser; el gate 'arch' del recibo va a fallar hasta que lo instales"
fi

if [ -f package.json ]; then
  TSV=$(node -p "try{require('typescript/package.json').version}catch(e){''}" 2>/dev/null)
  case "$TSV" in 7*|8*|9*) echo "⚠ TypeScript $TSV: dependency-cruiser no lo soporta (el gate 'arch' falla con '0 módulos cruzados'). Fijá: npm i -D typescript@5";; esac
fi

# Archivos grandes o generados (lockfiles, builds, mapas) fuera del alcance del agente.
node .cursor/scripts/sdd/cursorignore.mjs

# Esquema de BD: el dump real queda fuera del alcance del agente (.cursorignore) y se lee por índice.
SRC=$(sed -n 's/^[[:space:]]*-\{0,1\}[[:space:]]*\**Fuente:\**[[:space:]]*`\{0,1\}\([^` ]*\)`\{0,1\}.*/\1/p' .cursor/skills/database/schema/notes.md 2>/dev/null | head -1)
if [ -n "$SRC" ] && [ -f "$SRC" ]; then
  grep -qxF "$SRC" .cursorignore 2>/dev/null || printf '\n# dump completo del esquema: el agente lee .cursor/skills/database/schema/INDICE.md + tablas/\n%s\n' "$SRC" >> .cursorignore
  node .cursor/scripts/db/schema-index.mjs && echo "✓ esquema indexado ($SRC en .cursorignore)"
else
  echo "· esquema: poné 'Fuente: <ruta al dump>' en .cursor/skills/database/schema/notes.md y volvé a correr setup"
fi

node --test .cursor/scripts/sdd/*.test.mjs >/dev/null 2>&1 && echo "✓ tests del kit SDD: verdes" || echo "⚠ tests del kit SDD fallan: corré node --test .cursor/scripts/sdd/*.test.mjs"

echo
echo "Listo. Ahora, por proyecto (ver .cursor/INICIO.md):"
echo "  1. .cursor/sdd.paths.json        → globs de paths sensibles de ESTE repo"
echo "  2. .cursor/sdd.receipt.json      → comandos reales (typecheck, lint, tests)"
echo "  3. .cursor/dependency-cruiser.cjs → regex de capas según tu estructura"
echo "  4. .cursor/skills/database/runtime/topology.md → números reales de prod"
echo "  5. .cursor/skills/database/schema/notes.md → 'Fuente: <ruta al dump>' y reglas del esquema"
echo "  6. .cursor/sdd.worktrees.json    → solo si vas a trabajar features en paralelo: db.create/drop del slot"
