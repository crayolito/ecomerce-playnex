/**
 * H3 — parser de variables de BUILD del Dockerfile y drift del doc generado.
 * node --test scripts/audit-env.test.mjs
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  parseDockerfileBuildVars,
  parseDockerfileStages,
  renderMarkdown,
} from "./audit-env.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const FIXTURE = `
FROM node:20-alpine AS deps
ARG DEPS_ONLY
ENV DEPS_ENV=ignored

FROM node:20-alpine AS builder
# ARG COMENTADO
RUN echo "ARG TAMBIEN_IGNORADO"
ARG A
ARG B=2
ENV B=\${B}
ENV C=3 D=4
ENV LEGACY value

FROM node:20-alpine AS runner
ENV NODE_ENV=production
`;

test("parseDockerfileBuildVars: solo etapa builder, dedupe y defaults", () => {
  const vars = parseDockerfileBuildVars(FIXTURE);
  assert.deepEqual(
    vars.map((v) => v.name),
    ["A", "B", "C", "D", "LEGACY"],
  );
  assert.equal(vars.every((v) => v.stage === "builder"), true);
  const byName = Object.fromEntries(vars.map((v) => [v.name, v]));
  assert.equal(byName.A.defaultValue, null);
  assert.equal(byName.B.defaultValue, "2");
  assert.deepEqual(
    byName.B.declarations.map((d) => d.kind),
    ["ARG", "ENV"],
  );
  assert.equal(byName.C.defaultValue, "3");
  assert.equal(byName.D.defaultValue, "4");
  assert.equal(byName.LEGACY.defaultValue, "value");
  assert.equal("NODE_ENV" in byName, false);
  assert.equal("DEPS_ONLY" in byName, false);
  assert.equal("COMENTADO" in byName, false);
  assert.equal("TAMBIEN_IGNORADO" in byName, false);
});

test("parseDockerfileStages: registra múltiples etapas con sus variables", () => {
  const stages = parseDockerfileStages(FIXTURE);
  assert.deepEqual(
    stages.map((s) => s.stage),
    ["deps", "builder", "runner"],
  );
  assert.deepEqual(
    stages.find((s) => s.stage === "runner").vars.map((v) => v.name),
    ["NODE_ENV"],
  );
});

test("parseDockerfileBuildVars: sin etapa builder devuelve []", () => {
  assert.deepEqual(parseDockerfileBuildVars("FROM node AS runner\nENV X=1\n"), []);
});

const RESULT_FIXTURE = {
  valueFiles: [{ file: ".env.local", present: false }],
  rows: [
    {
      name: "NEXT_PUBLIC_APP_URL",
      example: "declarada",
      files: [],
      definedIn: null,
      readIn: ["src/lib/email/app-url.ts"],
    },
  ],
  exampleOnly: [],
};

test("renderMarkdown: emite sección de BUILD con tabla y dónde se lee", () => {
  const md = renderMarkdown(RESULT_FIXTURE, [
    {
      name: "NEXT_PUBLIC_APP_URL",
      stage: "builder",
      declarations: [
        { kind: "ARG", raw: "ARG NEXT_PUBLIC_APP_URL" },
        { kind: "ENV", raw: "ENV NEXT_PUBLIC_APP_URL=${NEXT_PUBLIC_APP_URL}" },
      ],
      defaultValue: null,
    },
  ]);
  assert.match(md, /## Variables de BUILD \(Dokploy → Build Args\)/);
  assert.match(
    md,
    /\| `NEXT_PUBLIC_APP_URL` \| builder \| `ARG NEXT_PUBLIC_APP_URL`<br>`ENV NEXT_PUBLIC_APP_URL=\$\{NEXT_PUBLIC_APP_URL\}` \| — \| src\/lib\/email\/app-url\.ts \|/,
  );
  assert.ok(md.indexOf("## Variables de BUILD") < md.indexOf("## Variables que el código lee"));
});

test("renderMarkdown: 0 variables mantiene la sección y frase explícita", () => {
  const md = renderMarkdown(RESULT_FIXTURE, []);
  assert.match(md, /## Variables de BUILD \(Dokploy → Build Args\)/);
  assert.match(md, /Sin variables ARG\/ENV en la etapa builder del Dockerfile\./);
});

test("drift real: Dockerfile y docs/ops/env-produccion.md tienen las variables de BUILD", () => {
  const buildVars = parseDockerfileBuildVars(readFileSync(join(root, "Dockerfile"), "utf8"));
  assert.ok(buildVars.some((v) => v.name === "NEXT_PUBLIC_APP_URL"));
  const doc = readFileSync(join(root, "docs", "ops", "env-produccion.md"), "utf8");
  assert.match(doc, /## Variables de BUILD \(Dokploy → Build Args\)/);
  for (const buildVar of buildVars) {
    assert.match(doc, new RegExp(`\\| \`${buildVar.name}\` \\| ${buildVar.stage} \\|`));
  }
});
