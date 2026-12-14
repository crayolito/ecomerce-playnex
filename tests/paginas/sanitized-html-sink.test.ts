import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const SRC = new URL("../../src/", import.meta.url);
const SINK_REL = "features/content-pages/components/sanitized-html.tsx";

function walk(dir: URL): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const child = new URL(entry.name, dir);
    if (entry.isDirectory()) files.push(...walk(new URL(`${entry.name}/`, dir)));
    else files.push(child.pathname);
  }
  return files;
}

test("dangerouslySetInnerHTML solo aparece en SanitizedHtml dentro de src/", () => {
  const hits: string[] = [];
  for (const file of walk(SRC)) {
    if (!/\.(?:ts|tsx|js|jsx|mjs)$/.test(file)) continue;
    const source = readFileSync(file, "utf8");
    if (source.includes("dangerouslySetInnerHTML")) {
      hits.push(file.slice(SRC.pathname.length));
    }
  }
  assert.deepEqual(hits, [SINK_REL]);
});

test("SanitizedHtml es un sink neutral: sin sanitizador ni server-only", () => {
  const source = readFileSync(new URL(SINK_REL, SRC), "utf8");
  assert.match(source, /export function SanitizedHtml\(\{\s*html,\s*className\s*\}/);
  assert.match(source, /dangerouslySetInnerHTML=\{\{\s*__html:\s*html\s*\}\}/);
  assert.match(source, /<div\b/);
  assert.doesNotMatch(source, /from\s+["']sanitize-html["']/);
  assert.doesNotMatch(source, /from\s+["']server-only["']/);
  assert.doesNotMatch(source, /dangerouslySetInnerHTML.*dangerouslySetInnerHTML/);
});
