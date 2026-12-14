import assert from "node:assert/strict";
import { test } from "node:test";
import { sanitizePageHtml } from "../../src/lib/html/sanitize.ts";

function okHtml(raw: string): string {
  const result = sanitizePageHtml(raw);
  assert.equal(result.ok, true);
  return result.ok ? result.html : "";
}

const ALLOWED: ReadonlyArray<[string, string]> = [
  ["color", "color:red"],
  ["background-color", "background-color:#fff"],
  ["font-size", "font-size:16px"],
  ["font-weight", "font-weight:bold"],
  ["font-style", "font-style:italic"],
  ["line-height", "line-height:1.5"],
  ["letter-spacing", "letter-spacing:0.5px"],
  ["text-align", "text-align:center"],
  ["text-decoration", "text-decoration:underline"],
  ["text-transform", "text-transform:uppercase"],
  ["margin", "margin:10px 20px"],
  ["margin-top", "margin-top:8px"],
  ["margin-right", "margin-right:8px"],
  ["margin-bottom", "margin-bottom:8px"],
  ["margin-left", "margin-left:8px"],
  ["padding", "padding:4px 8px 4px 8px"],
  ["padding-top", "padding-top:4px"],
  ["padding-right", "padding-right:4px"],
  ["padding-bottom", "padding-bottom:4px"],
  ["padding-left", "padding-left:4px"],
  ["border", "border:1px solid #ccc"],
  ["border-top", "border-top:2px dashed red"],
  ["border-right", "border-right:1px solid rgb(0, 0, 0)"],
  ["border-bottom", "border-bottom:0"],
  ["border-left", "border-left:1px solid rgba(0,0,0,0.1)"],
  ["border-width", "border-width:1px 2px"],
  ["border-style", "border-style:solid"],
  ["border-color", "border-color:#000"],
  ["border-radius", "border-radius:8px"],
  ["width", "width:100%"],
  ["max-width", "max-width:640px"],
  ["height", "height:auto"],
  ["max-height", "max-height:320px"],
  ["display", "display:inline-block"],
  ["vertical-align", "vertical-align:middle"],
  ["list-style-type", "list-style-type:disc"],
  ["opacity", "opacity:0.8"],
  ["box-shadow", "box-shadow:0 2px 4px rgba(0, 0, 0, 0.2)"],
];

test("cada propiedad permitida sobrevive con salida normalizada", () => {
  for (const [prop, decl] of ALLOWED) {
    const html = okHtml(`<p style="${decl}">x</p>`);
    assert.equal(html, `<p style="${decl.replace(/\s+/g, " ")}">x</p>`, prop);
  }
});

test("propiedades y valores prohibidos se descartan", () => {
  const bad = [
    "position:fixed",
    "z-index:9999",
    "float:left",
    "transform:scale(2)",
    "filter:blur(2px)",
    "clip-path:circle(50%)",
    "background-image:linear-gradient(red,blue)",
    "content:'x'",
    "top:0",
    "right:0",
    "bottom:0",
    "left:0",
    "font-family:Arial",
    "color:expression(alert(1))",
    "background:url(javascript:alert(1))",
    "background:url(https://evil/x.png)",
    "color:red !important",
    "color:var(--x)",
    "color:red\\9",
    "color:'red'",
    "position:fixed;z-index:9999",
    "width:calc(100% - 10px)",
    "display:flex",
    "opacity:1.5",
    "/* comentario */",
    "behavior:url(x.htc)",
    "@import url(x)",
    "color:javascript:alert(1)",
  ];
  for (const decl of bad) {
    const html = okHtml(`<div style="${decl}">x</div>`);
    assert.equal(html, "<div>x</div>", `${decl} → ${html}`);
  }
});

test("declaraciones inválidas se eliminan y las válidas se conservan", () => {
  assert.equal(
    okHtml('<p style="color:red; position:fixed; font-size:14px; !important">x</p>'),
    '<p style="color:red;font-size:14px">x</p>',
  );
  assert.equal(
    okHtml('<p style="color:red; position:fixed; z-index:9999">x</p>'),
    '<p style="color:red">x</p>',
  );
  assert.equal(
    okHtml('<p style="color:red; /* comentario */">x</p>'),
    '<p style="color:red">x</p>',
  );
  assert.equal(okHtml('<p style="   ">x</p>'), "<p>x</p>");
  assert.equal(okHtml('<p style="">x</p>'), "<p>x</p>");
});

test("style crudo de más de 1000 caracteres se descarta completo", () => {
  const longValue = `color:red;${" ".repeat(1000)}`;
  assert.equal(okHtml(`<p style="${longValue}">x</p>`), "<p>x</p>");
  const exact = `color:${"r".repeat(994)}`; // 6 + 994 = 1000, valor inválido
  assert.equal(exact.length, 1000);
  assert.equal(okHtml(`<p style="${exact}">x</p>`), "<p>x</p>");
});

test("el estilo es idempotente en una segunda pasada", () => {
  for (const [, decl] of ALLOWED) {
    const once = okHtml(`<p style="${decl}">x</p>`);
    const twice = okHtml(once);
    assert.equal(twice, once, decl);
  }
});
