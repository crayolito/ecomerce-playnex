#!/usr/bin/env node
/**
 * Arranca @dokploy/mcp cargando secretos desde .env.local del repo.
 * Cursor NO lee .env.local para MCP; ${env:VAR} solo ve el entorno del proceso.
 * Este wrapper evita hardcodear la API key en mcp.json.
 *
 * Windows: no se puede spawn npx.cmd con shell:false (EINVAL en Node 20+/24).
 * Usamos cmd.exe /c, igual que el patrón de codegraph en mcp.json.
 */
import { spawn } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const envPath = resolve(root, ".env.local");

function loadEnvFile(path) {
  if (!existsSync(path)) return {};
  const out = {};
  for (const raw of readFileSync(path, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    const key = line.slice(0, i).trim();
    let val = line.slice(i + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

const fileEnv = loadEnvFile(envPath);
const env = { ...process.env, ...fileEnv };

const url = env.DOKPLOY_URL;
const key = env.DOKPLOY_API_KEY;

if (!url || !key) {
  console.error(
    `[dokploy-mcp] Falta DOKPLOY_URL o DOKPLOY_API_KEY en ${envPath}`
  );
  process.exit(1);
}

env.DOKPLOY_REDACT_ENV ??= "true";
env.DOKPLOY_TOOL_PRESET ??= "core";

const isWin = process.platform === "win32";
const child = isWin
  ? spawn("cmd.exe", ["/d", "/s", "/c", "npx -y @dokploy/mcp"], {
      env,
      stdio: "inherit",
      shell: false,
      cwd: root,
      windowsHide: true,
    })
  : spawn("npx", ["-y", "@dokploy/mcp"], {
      env,
      stdio: "inherit",
      shell: false,
      cwd: root,
    });

child.on("error", (err) => {
  console.error("[dokploy-mcp] spawn failed:", err.message);
  process.exit(1);
});

child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  process.exit(code ?? 1);
});
