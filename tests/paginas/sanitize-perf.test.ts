import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { test } from "node:test";
import { sanitizePageHtml } from "../../src/lib/html/sanitize.ts";
import { PAGE_HTML_MAX_BYTES } from "../../src/lib/html/constants.ts";

function buildPayload(): string {
  const chunk =
    '<section style="padding:8px;color:#222"><h2>Sección</h2>' +
    '<p style="font-size:16px;line-height:1.5">Texto <b>seguro</b> con <a href="https://playnexstore.com/x" target="_blank" rel="noopener noreferrer">enlace</a>.</p>' +
    '<img src="https://cdn.example/a.png" alt="x" width="200" height="100" loading="lazy" decoding="async" />' +
    '<ul><li>uno</li><li>dos</li></ul></section>';
  const fixed = sanitizePageHtml(chunk);
  assert.equal(fixed.ok, true);
  if (fixed.ok) assert.equal(fixed.html, chunk, "el chunk debe ser punto fijo del sanitizador");
  let html = "";
  while (Buffer.byteLength(html + chunk, "utf8") <= PAGE_HTML_MAX_BYTES) {
    html += chunk;
  }
  while (Buffer.byteLength(html, "utf8") < 128 * 1024) html += "a";
  assert.equal(Buffer.byteLength(html, "utf8"), 128 * 1024);
  return html;
}

function p95(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1);
  return sorted[index];
}

test("sanitizador 128 KiB: p95 ≤ 100 ms (warmup + 20 iteraciones)", () => {
  const input = buildPayload();
  assert.ok(Buffer.byteLength(input, "utf8") <= PAGE_HTML_MAX_BYTES);

  for (let i = 0; i < 3; i += 1) {
    const result = sanitizePageHtml(input);
    assert.equal(result.ok, true);
  }

  const samples: number[] = [];
  for (let i = 0; i < 20; i += 1) {
    const start = performance.now();
    const result = sanitizePageHtml(input);
    samples.push(performance.now() - start);
    assert.equal(result.ok, true);
  }

  const measured = p95(samples);
  console.log(`sanitize 128 KiB p95=${measured.toFixed(2)} ms (min=${Math.min(...samples).toFixed(2)}, max=${Math.max(...samples).toFixed(2)})`);
  assert.ok(measured <= 100, `p95 ${measured.toFixed(2)} ms > 100 ms`);
});
