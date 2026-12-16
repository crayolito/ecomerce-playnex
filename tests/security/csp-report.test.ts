import assert from "node:assert/strict";
import { test } from "node:test";
import { DELETE, GET, POST } from "../../src/app/api/csp-report/route.ts";
import { resetRateLimit } from "../../src/lib/rate-limit/memory-rate-limit.ts";
import {
  CSP_REPORT_LIMIT,
  CSP_REPORT_MAX_BYTES,
  cspDocumentPath,
  cspReportRateKey,
} from "../../src/lib/security/csp-report.ts";

const IP = "203.0.113.10";

function reportRequest(body: string, init?: { type?: string; length?: string }): Request {
  const headers = new Headers({
    "content-type": init?.type ?? "application/csp-report",
    "x-forwarded-for": IP,
  });
  if (init?.length) headers.set("content-length", init.length);
  return new Request("http://localhost/api/csp-report", { method: "POST", headers, body });
}

test("document-uri pierde la query y el secreto de la puerta", () => {
  assert.equal(
    cspDocumentPath("https://playnexstore.com/_admin-gate/super-secret?token=abc"),
    "/_admin-gate",
  );
  assert.equal(cspDocumentPath("https://playnexstore.com/login?next=/admin"), "/login");
});

test("métodos, tipos, tamaño y JSON", async () => {
  const previous = process.env.TRUST_PROXY_HOPS;
  process.env.TRUST_PROXY_HOPS = "1";
  resetRateLimit(cspReportRateKey(IP));
  try {
    assert.equal((await GET(new Request("http://localhost/api/csp-report"))).status, 405);
    assert.equal((await DELETE(new Request("http://localhost/api/csp-report"))).status, 405);
    assert.equal((await POST(reportRequest("{}", { type: "text/plain" }))).status, 415);
    assert.equal(
      (await POST(reportRequest("{}", { length: String(CSP_REPORT_MAX_BYTES + 1) }))).status,
      413,
    );
    const huge = new Request("http://localhost/api/csp-report", {
      method: "POST",
      headers: {
        "content-type": "application/csp-report",
        "x-forwarded-for": IP,
      },
      body: "x".repeat(CSP_REPORT_MAX_BYTES + 1),
    });
    assert.equal((await POST(huge)).status, 413);
    assert.equal((await POST(reportRequest("{"))).status, 400);
  } finally {
    if (previous === undefined) delete process.env.TRUST_PROXY_HOPS;
    else process.env.TRUST_PROXY_HOPS = previous;
    resetRateLimit(cspReportRateKey(IP));
  }
});

test("reporte válido: 204, campos acotados y sin secreto ni cookie", async () => {
  const previous = process.env.TRUST_PROXY_HOPS;
  process.env.TRUST_PROXY_HOPS = "1";
  resetRateLimit(cspReportRateKey(IP));
  const lines: string[] = [];
  const original = console.warn;
  console.warn = (line?: unknown) => {
    lines.push(String(line));
  };
  try {
    const legacy = await POST(
      new Request("http://localhost/api/csp-report", {
        method: "POST",
        headers: {
          "content-type": "application/csp-report; charset=utf-8",
          "x-forwarded-for": IP,
          cookie: "playnex_session=sekrit",
        },
        body: JSON.stringify({
          "csp-report": {
            "document-uri": "https://playnexstore.com/_admin-gate/super-secret?x=1",
            "effective-directive": "script-src",
            "blocked-uri": "https://evil.example/a.js",
            disposition: "report",
          },
        }),
      }),
    );
    assert.equal(legacy.status, 204);
    assert.equal(lines.length, 1);
    const logged = JSON.parse(lines[0] ?? "{}") as Record<string, string>;
    assert.equal(logged.event, "csp_violation");
    assert.equal(logged.documentPath, "/_admin-gate");
    assert.equal(logged.effectiveDirective, "script-src");
    assert.equal(logged.blockedUri, "https://evil.example/a.js");
    assert.equal(logged.disposition, "report");
    assert.equal(lines[0]?.includes("super-secret"), false);
    assert.equal(lines[0]?.includes("sekrit"), false);

    lines.length = 0;
    const reports = await POST(
      reportRequest(
        JSON.stringify([
          {
            type: "csp-violation",
            body: {
              documentURL: "https://playnexstore.com/catalogo?page=2",
              effectiveDirective: "img-src",
              blockedURL: "http://insecure.example/a.png",
              disposition: "report",
            },
          },
        ]),
        { type: "application/reports+json" },
      ),
    );
    assert.equal(reports.status, 204);
    const second = JSON.parse(lines[0] ?? "{}") as Record<string, string>;
    assert.equal(second.documentPath, "/catalogo");
    assert.equal(second.effectiveDirective, "img-src");
  } finally {
    console.warn = original;
    if (previous === undefined) delete process.env.TRUST_PROXY_HOPS;
    else process.env.TRUST_PROXY_HOPS = previous;
    resetRateLimit(cspReportRateKey(IP));
  }
});

test("más de 60 reportes por minuto desde la misma IP responden 429", async () => {
  const previous = process.env.TRUST_PROXY_HOPS;
  process.env.TRUST_PROXY_HOPS = "1";
  resetRateLimit(cspReportRateKey(IP));
  const original = console.warn;
  console.warn = () => {};
  try {
    for (let i = 0; i < CSP_REPORT_LIMIT; i++) {
      const response = await POST(reportRequest("{}"));
      assert.equal(response.status, 204, `intento ${i}`);
    }
    const blocked = await POST(reportRequest("{}"));
    assert.equal(blocked.status, 429);
    assert.match(blocked.headers.get("retry-after") ?? "", /^[1-9]\d*$/);
  } finally {
    console.warn = original;
    if (previous === undefined) delete process.env.TRUST_PROXY_HOPS;
    else process.env.TRUST_PROXY_HOPS = previous;
    resetRateLimit(cspReportRateKey(IP));
  }
});
