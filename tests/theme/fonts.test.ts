import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { FONT_CSS_VAR, FONT_KEYS, type FontKey } from "../../src/lib/theme/tokens.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const layout = readFileSync(join(root, "src/app/layout.tsx"), "utf8");
const migration = readFileSync(join(root, "db/migrations/0028_site_theme.sql"), "utf8");

function fontBlocks(): Map<string, string> {
  const blocks = new Map<string, string>();
  for (const match of layout.matchAll(/const\s+(\w+)\s*=\s*localFont\(\{([\s\S]*?)\}\);/g)) {
    const name = match[1];
    const body = match[2];
    if (name !== undefined && body !== undefined) blocks.set(name, body);
  }
  return blocks;
}

function collectSources(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const absolute = join(dir, entry.name);
    if (entry.isDirectory()) collectSources(absolute, acc);
    else if (/\.(ts|tsx|css)$/.test(entry.name)) acc.push(absolute);
  }
  return acc;
}

test("C4/AC-8: el CHECK de font_key coincide exactamente con FONT_KEYS", () => {
  const match = migration.match(
    /font_key\s+text\s+not\s+null(\s+default\s+'sora')?\s+check\s*\(\s*font_key\s+in\s*\(([^)]+)\)\s*\)/i,
  );
  assert.ok(match, "0028_site_theme.sql debe declarar el CHECK de font_key");
  const sqlKeys = (match[2] ?? "")
    .split(",")
    .map((part) => part.trim().replace(/^'|'$/g, ""));
  assert.deepEqual(sqlKeys, [...FONT_KEYS]);
});

test("C4/AC-8: localFont configura 3 fuentes, solo Sora precargada, sin Google Fonts", () => {
  const blocks = fontBlocks();
  assert.deepEqual([...blocks.keys()], ["sora", "inter", "manrope"]);
  for (const key of FONT_KEYS) {
    const body = blocks.get(key);
    assert.ok(body, `falta localFont para ${key}`);
    assert.ok(body.includes(`variable: "${FONT_CSS_VAR[key]}"`), `${key}: variable`);
    assert.ok(body.includes(`src: "./fonts/${key}-latin.woff2"`), `${key}: src`);
    assert.ok(body.includes('weight: "400 700"'), `${key}: weight`);
    assert.ok(body.includes('style: "normal"'), `${key}: style`);
    assert.ok(body.includes('display: "swap"'), `${key}: display`);
    const preload = key === "sora" ? /preload:\s*true/ : /preload:\s*false/;
    assert.match(body, preload, `${key}: preload`);
  }
  assert.ok(!layout.includes("next/font/google"));
  for (const file of collectSources(join(root, "src"))) {
    const source = readFileSync(file, "utf8");
    assert.ok(!source.includes("next/font/google"), `${file} no debe usar Google Fonts`);
    assert.ok(!source.includes("fonts.googleapis.com"), `${file} no debe llamar a Google Fonts`);
  }
});

test("C4/AC-8: los 3 woff2 y sus licencias OFL existen y son válidos", () => {
  const fontsDir = join(root, "src/app/fonts");
  const licenses: Record<FontKey, string> = {
    sora: "OFL.txt",
    inter: "OFL-Inter.txt",
    manrope: "OFL-Manrope.txt",
  };
  for (const key of FONT_KEYS) {
    const fontPath = join(fontsDir, `${key}-latin.woff2`);
    assert.ok(existsSync(fontPath), `${key}-latin.woff2 debe existir`);
    assert.ok(statSync(fontPath).size > 0, `${key}-latin.woff2 no debe estar vacío`);
    assert.equal(
      readFileSync(fontPath).subarray(0, 4).toString("ascii"),
      "wOF2",
      `${key}-latin.woff2 debe ser WOFF2`,
    );
    const licensePath = join(fontsDir, licenses[key]);
    assert.ok(existsSync(licensePath), `${licenses[key]} debe existir`);
    assert.match(
      readFileSync(licensePath, "utf8"),
      /SIL Open Font License/,
      `${licenses[key]} debe ser OFL`,
    );
  }
});
