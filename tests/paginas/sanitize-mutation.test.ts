import assert from "node:assert/strict";
import { test } from "node:test";
import {
  sanitizeContentHtml,
  sanitizePageHtml,
} from "../../src/lib/html/sanitize.ts";

function okHtml(raw: string): string {
  const result = sanitizePageHtml(raw);
  assert.equal(result.ok, true, raw.slice(0, 80));
  return result.ok ? result.html : "";
}

function styled(decl: string): string {
  return okHtml(`<p style="${decl}">x</p>`);
}

const ALLOWED_SAMPLES: ReadonlyArray<readonly [string, string]> = [
  ["a", '<a href="https://x.example">t</a>'],
  ["abbr", "<abbr>t</abbr>"],
  ["b", "<b>t</b>"],
  ["blockquote", "<blockquote>t</blockquote>"],
  ["br", "<br>"],
  ["caption", "<table><caption>t</caption></table>"],
  ["code", "<code>t</code>"],
  ["col", "<col>"],
  ["colgroup", "<table><colgroup>t</colgroup></table>"],
  ["dd", "<dl><dd>t</dd></dl>"],
  ["div", "<div>t</div>"],
  ["dl", "<dl>t</dl>"],
  ["dt", "<dl><dt>t</dt></dl>"],
  ["em", "<em>t</em>"],
  ["figcaption", "<figure><figcaption>t</figcaption></figure>"],
  ["figure", "<figure>t</figure>"],
  ["h2", "<h2>t</h2>"],
  ["h3", "<h3>t</h3>"],
  ["h4", "<h4>t</h4>"],
  ["h5", "<h5>t</h5>"],
  ["h6", "<h6>t</h6>"],
  ["hr", "<hr>"],
  ["i", "<i>t</i>"],
  ["img", '<img src="/x.png">'],
  ["li", "<ul><li>t</li></ul>"],
  ["ol", "<ol><li>t</li></ol>"],
  ["p", "<p>t</p>"],
  ["pre", "<pre>t</pre>"],
  ["s", "<s>t</s>"],
  ["section", "<section>t</section>"],
  ["small", "<small>t</small>"],
  ["span", "<span>t</span>"],
  ["strong", "<strong>t</strong>"],
  ["sub", "<sub>t</sub>"],
  ["sup", "<sup>t</sup>"],
  ["table", "<table><tbody><tr><td>t</td></tr></tbody></table>"],
  ["tbody", "<table><tbody><tr><td>t</td></tr></tbody></table>"],
  ["td", "<table><tbody><tr><td>t</td></tr></tbody></table>"],
  ["tfoot", "<table><tfoot><tr><td>t</td></tr></tfoot></table>"],
  ["th", "<table><tbody><tr><th>t</th></tr></tbody></table>"],
  ["thead", "<table><thead><tr><th>t</th></tr></thead></table>"],
  ["tr", "<table><tbody><tr><td>t</td></tr></tbody></table>"],
  ["u", "<u>t</u>"],
  ["ul", "<ul><li>t</li></ul>"],
  ["button", "<button>t</button>"],
];

test("tags de la allowlist se preservan", () => {
  for (const [tag, input] of ALLOWED_SAMPLES) {
    const output = okHtml(input);
    assert.match(output, new RegExp(`<${tag}(?:\\s|/?>)`), `${tag} → ${output}`);
  }
});

const KILLABLE_NON_TEXT = [
  "script",
  "style",
  "iframe",
  "object",
  "applet",
  "form",
  "textarea",
  "select",
  "option",
  "html",
  "head",
  "body",
  "svg",
  "math",
  "template",
  "noscript",
  "video",
  "audio",
  "canvas",
  "portal",
];

test("tags non-text descartan su contenido", () => {
  const sentinel = "SENTINEL_CONTENIDO";
  for (const tag of KILLABLE_NON_TEXT) {
    const output = okHtml(`<${tag}>${sentinel}</${tag}>`);
    assert.ok(!output.includes(sentinel), `${tag} → ${output}`);
  }
  for (const tag of ["embed", "input", "link", "meta", "base", "source", "track"]) {
    const output = okHtml(`<${tag}>${sentinel}</${tag}>`);
    assert.ok(!output.includes(`<${tag}`), `${tag} → ${output}`);
  }
});

test("atributos permitidos se preservan por tag", () => {
  assert.equal(
    okHtml('<a href="https://x.example" target="_blank" rel="opener" title="T">x</a>'),
    '<a href="https://x.example" target="_blank" rel="noopener noreferrer" title="T">x</a>',
  );
  for (const tag of ["abbr", "blockquote", "code", "span"]) {
    assert.equal(okHtml(`<${tag} title="T">x</${tag}>`), `<${tag} title="T">x</${tag}>`);
  }
  assert.equal(
    okHtml('<img src="/a.png" title="I" width="12" height="34">'),
    '<img src="/a.png" title="I" width="12" height="34" alt="" loading="lazy" decoding="async" />',
  );
  assert.equal(
    okHtml(
      '<table><tr><th colspan="2" rowspan="12" scope="colgroup" title="H">A</th><td colspan="12" rowspan="25" title="D">B</td></tr></table>',
    ),
    '<table><tr><th colspan="2" rowspan="12" scope="colgroup" title="H">A</th><td colspan="12" rowspan="25" title="D">B</td></tr></table>',
  );
  for (const scope of ["row", "col", "rowgroup", "colgroup"]) {
    assert.equal(
      okHtml(`<table><tr><th scope="${scope}">h</th></tr></table>`),
      `<table><tr><th scope="${scope}">h</th></tr></table>`,
    );
  }
  assert.equal(
    okHtml('<table><tr><th scope="bad">h</th></tr></table>'),
    "<table><tr><th>h</th></tr></table>",
  );
  assert.equal(
    okHtml('<table><tr><td scope="row">d</td></tr></table>'),
    "<table><tr><td>d</td></tr></table>",
  );
  for (const attr of ["colspan", "rowspan"]) {
    assert.equal(
      okHtml(`<table><tr><td ${attr}="12">d</td></tr></table>`),
      `<table><tr><td ${attr}="12">d</td></tr></table>`,
    );
    for (const bad of ["0", "101", "-1", "1x"]) {
      assert.equal(
        okHtml(`<table><tr><td ${attr}="${bad}">d</td></tr></table>`),
        "<table><tr><td>d</td></tr></table>",
      );
    }
  }
  assert.equal(okHtml('<ol start="12"><li>x</li></ol>'), '<ol start="12"><li>x</li></ol>');
  for (const bad of ["0", "01", "1x", "12345"]) {
    assert.equal(okHtml(`<ol start="${bad}"><li>x</li></ol>`), "<ol><li>x</li></ol>");
  }
});

const UPPERCASE_VALID = [
  "color:#ABC",
  "background-color:RED",
  "font-size:16PX",
  "font-weight:BOLD",
  "font-style:ITALIC",
  "letter-spacing:2PX",
  "text-align:CENTER",
  "text-decoration:UNDERLINE",
  "text-transform:UPPERCASE",
  "margin:10PX 20PX",
  "padding:4PX",
  "border:1PX SOLID RED",
  "border-width:2PX",
  "border-style:SOLID",
  "border-color:#AABBCC",
  "border-radius:8PX",
  "width:AUTO",
  "max-width:NONE",
  "height:AUTO",
  "max-height:NONE",
  "display:INLINE-BLOCK",
  "vertical-align:MIDDLE",
  "list-style-type:DISC",
  "box-shadow:0 2PX 4PX RED",
];

test("valores válidos con mayúsculas conservan el flag case-insensitive", () => {
  for (const decl of UPPERCASE_VALID) {
    assert.equal(styled(decl), `<p style="${decl}">x</p>`, decl);
  }
});

const EXTRA_VALID = [
  "font-weight:100",
  "font-weight:900",
  "line-height:12",
  "line-height:1",
  "line-height:1.25",
  "line-height:normal",
  "letter-spacing:normal",
  "letter-spacing:2px",
  "opacity:.5",
  "opacity:0.25",
  "opacity:1",
  "opacity:0",
  "margin:10px",
  "padding:0",
  "border-radius:10px 20px 30px 40px",
  "vertical-align:10px",
  "width:auto",
  "max-width:none",
  "height:auto",
  "max-height:none",
  "box-shadow:inset 0 1px 2px red",
];

test("límites y valores alternativos de la allowlist de estilos", () => {
  for (const decl of EXTRA_VALID) {
    assert.equal(styled(decl), `<p style="${decl}">x</p>`, decl);
  }
});

const INVALID_STYLES = [
  "font-size:banana",
  "font-size:12pxmedium",
  "font-size:mediumx",
  "font-weight:xbold",
  "font-weight:boldx",
  "font-style:xitalic",
  "font-style:italicx",
  "line-height:banana",
  "line-height:x1.5",
  "line-height:1.5x",
  "letter-spacing:banana",
  "text-align:xleft",
  "text-align:leftx",
  "text-decoration:xunderline",
  "text-decoration:underlinex",
  "text-transform:xuppercase",
  "text-transform:uppercasex",
  "margin:10px 20px 30px 40px 50px",
  "padding:10px 20px 30px 40px 50px",
  "border:1px 2px 3px 4px",
  "border-top:1px 2px 3px 4px",
  "border-width:1px 2px 3px 4px 5px",
  "border-style:xsolid",
  "border-style:solidx",
  "border-radius:1px 2px 3px 4px 5px",
  "width:xauto",
  "width:autox",
  "max-width:banana",
  "max-width:xauto",
  "max-width:autox",
  "height:banana",
  "height:xauto",
  "height:autox",
  "max-height:banana",
  "max-height:xauto",
  "max-height:autox",
  "display:xblock",
  "display:blockx",
  "vertical-align:banana",
  "vertical-align:xmiddle",
  "vertical-align:middlex",
  "list-style-type:xdisc",
  "list-style-type:discx",
  "opacity:-0.5",
  "opacity:0.5e0",
  "opacity:1e0",
  "box-shadow:1px 2px",
];

test("valores fuera de patrón se descartan (anclas, cuantificadores y clases)", () => {
  for (const decl of INVALID_STYLES) {
    assert.equal(styled(decl), "<p>x</p>", decl);
  }
});

test("límite exacto de 1000 caracteres en style se conserva", () => {
  const raw = "color:red;".repeat(100);
  assert.equal(raw.length, 1000);
  const expected = `${"color:red;".repeat(99)}color:red`;
  assert.equal(
    okHtml(`<p style="${raw}">x</p>`),
    `<p style="${expected}">x</p>`,
  );
});

test("se normalizan espacios en declaraciones y valores", () => {
  assert.equal(okHtml('<p style="color : red">x</p>'), '<p style="color:red">x</p>');
  assert.equal(okHtml('<p style=" color : red ">x</p>'), '<p style="color:red">x</p>');
  assert.equal(
    okHtml('<p style="color:   red   ">x</p>'),
    '<p style="color:red">x</p>',
  );
  assert.equal(
    okHtml('<p style="margin:10px    20px">x</p>'),
    '<p style="margin:10px 20px">x</p>',
  );
});

test("anclas de esquema y rutas relativas rechazan prefijos y sufijos inválidos", () => {
  const rejectedHrefs = [
    "xhttps://playnexstore.com/x",
    "xmailto:a@b.example",
    "mailto:",
    "tel:",
    "x#seccion",
    "foo/bar",
  ];
  for (const href of rejectedHrefs) {
    assert.equal(okHtml(`<a href="${href}">x</a>`), "<a>x</a>", href);
  }
  const rejectedSrcs = [
    "xhttps://cdn.example/a.png",
    "foo/a.png",
    "//cdn.example/a.png",
    "https://",
  ];
  for (const src of rejectedSrcs) {
    assert.ok(!okHtml(`<img src="${src}">`).includes("src="), src);
  }
  assert.equal(okHtml('<a href="#">x</a>'), '<a href="#">x</a>');
  assert.equal(okHtml('<a href="/">x</a>'), '<a href="/">x</a>');
  assert.equal(okHtml('<a href="mailto:a@b.example">x</a>'), '<a href="mailto:a@b.example">x</a>');
  assert.equal(okHtml('<a href="tel:+123">x</a>'), '<a href="tel:+123">x</a>');
});

test("el límite por bytes del input rechaza antes de sanitizar aunque la salida sea chica", () => {
  const result = sanitizeContentHtml(
    `<script>${"a".repeat(100)}</script>`,
    { maxBytes: 50 },
  );
  assert.deepEqual(result, { ok: false, code: "CONTENT_HTML_TOO_LARGE" });
});
