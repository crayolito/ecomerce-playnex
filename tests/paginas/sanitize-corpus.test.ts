import assert from "node:assert/strict";
import { test } from "node:test";
import { sanitizePageHtml } from "../../src/lib/html/sanitize.ts";

function okHtml(raw: string): string {
  const result = sanitizePageHtml(raw);
  assert.equal(result.ok, true, raw.slice(0, 80));
  return result.ok ? result.html : "";
}

export const XSS_CORPUS: readonly string[] = [
  "<script>alert(1)</script>",
  "<img src=x onerror=alert(1)>",
  "<svg><script>alert(1)</script></svg>",
  "<svg onload=alert(1)>",
  '<a href="javascript:alert(1)">x</a>',
  '<div style="background:url(javascript:alert(1))">x</div>',
  '<div style="position:fixed;z-index:9999">x</div>',
  '<iframe src="https://evil"></iframe>',
  '<object data="x">',
  '<embed src="x">',
  "<style>body{display:none}</style>",
  '<form action="//evil"><input></form>',
  "<math><mtext><script>alert(1)</script></mtext></math>",
  '<noscript><p title="</noscript><img src=x onerror=alert(1)>">',
  '<a href="data:text/html;base64,PHNjcmlwdD4=">x</a>',
  "<!-- --><script>alert(1)</script>",
  "<template><script>alert(1)</script></template>",
  "<h1>t</h1>",
  '<img src="data:image/svg+xml,<svg onload=alert(1)>">',
  // Variantes de evasión: mayúsculas, entidades, atributos sin comillas, anidado.
  "<ScRiPt>alert(1)</sCrIpT>",
  "<IMG SRC=javascript:alert(1)>",
  '<a href="JaVaScRiPt:alert(1)">x</a>',
  "<a href='java&#x09;script:alert(1)'>x</a>",
  '<a href="javascript&colon;alert(1)">x</a>',
  '<img src="https://ok.example/a.png" onerror=alert(1)>',
  '<p style="width:expression(alert(1))">x</p>',
  '<div style="background:url(&#106;avascript:alert(1))">x</div>',
  '<a href="%09javascript:alert(1)">x</a>',
  '<a href="vbscript:msgbox(1)">x</a>',
  '<a href="blob:https://x/y">x</a>',
  '<a href="file:///etc/passwd">x</a>',
  '<a href="//evil.example/x">x</a>',
  '<a href="/\\evil.example/x">x</a>',
  '<button formaction="javascript:alert(1)" onclick="alert(1)">x</button>',
  '<table><tr><td background="javascript:alert(1)">x</td></tr></table>',
  '<img src="/ok.png" srcset="javascript:alert(1) 1x">',
  '<a href="https://ok.example" target="_blank" rel="opener">x</a>',
  '<p style="color:red!important;position:fixed;background-image:url(x)">x</p>',
  '<div><script>alert(1)</script><p onclick="alert(1)">ok</p></div>',
  '"><script>alert(1)</script>',
  "<a href=\"https://ok.example/\\u2028x\">x</a>",
];

const EXECUTABLE_PATTERNS: readonly RegExp[] = [
  /<script/i,
  /<style/i,
  /<iframe/i,
  /<object/i,
  /<embed/i,
  /<svg/i,
  /<math/i,
  /<form/i,
  /<template/i,
  /<noscript/i,
  /\son[a-z]+\s*=/i,
  /javascript:/i,
  /vbscript:/i,
  /expression\s*\(/i,
  /@import/i,
  /behavior\s*:/i,
  /-moz-binding/i,
  /url\s*\(/i,
  /!important/i,
  /position\s*:/i,
  /z-index\s*:/i,
  /<h1[\s>]/i,
  /srcdoc\s*=/i,
];

test("corpus XSS: ninguna salida conserva construcciones ejecutables", () => {
  for (const input of XSS_CORPUS) {
    const output = okHtml(input);
    for (const pattern of EXECUTABLE_PATTERNS) {
      assert.doesNotMatch(output, pattern, `${input} → ${output}`);
    }
  }
});

test("corpus XSS: toda URL emitida usa esquemas permitidos y href/src seguro", () => {
  for (const input of XSS_CORPUS) {
    const output = okHtml(input);
    for (const match of output.matchAll(/\s(?:href|src)="([^"]*)"/g)) {
      const url = match[1];
      assert.ok(
        /^(?:https:\/\/[^\s/\\]+|mailto:[^\s]+|tel:[^\s]+|#|[^/])/.test(url) ||
          /^\/(?!\/)[^\s\\]*$/.test(url),
        `${input} → ${url}`,
      );
      assert.doesNotMatch(url, /^(?:http|javascript|data|vbscript|blob|file):/i);
      assert.doesNotMatch(url, /^\/\//);
    }
  }
});

test("idempotencia sobre el corpus y combinaciones", () => {
  const combinations: string[] = [
    ...XSS_CORPUS,
    XSS_CORPUS.slice(0, 12).join(""),
    `<div style="position:fixed;color:red;z-index:9">${XSS_CORPUS[0]}<p>${XSS_CORPUS[1]}</p></div>`,
    `<section style="padding:8px; background:url(javascript:alert(1))"><h1>${XSS_CORPUS[3]}</h1></section>`,
    `<a href="https://ok.example" target="_blank">${XSS_CORPUS[14]}</a>`,
  ];
  for (const input of combinations) {
    const once = okHtml(input);
    const twice = okHtml(once);
    assert.equal(twice, once, input);
  }
});

test("sentinels concretos: h1→h2, img sin alt y target=_blank con rel", () => {
  assert.equal(okHtml("<h1>t</h1>"), "<h2>t</h2>");
  assert.equal(okHtml("<img src=/ok.png>"), '<img src="/ok.png" alt="" loading="lazy" decoding="async" />');
  assert.equal(
    okHtml('<a href="https://ok.example" target="_blank" rel="opener">x</a>'),
    '<a href="https://ok.example" target="_blank" rel="noopener noreferrer">x</a>',
  );
  assert.equal(
    okHtml('<a href="javascript:alert(1)">x</a>'),
    "<a>x</a>",
  );
  assert.equal(
    okHtml('<div style="background:url(javascript:alert(1))">x</div>'),
    "<div>x</div>",
  );
  assert.equal(
    okHtml('<div style="position:fixed;z-index:9999">x</div>'),
    "<div>x</div>",
  );
});
