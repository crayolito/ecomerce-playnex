#!/usr/bin/env node
/**
 * Plan de activación de los ticks en Dokploy (U19, D-1 = (a)).
 *
 * NO toca Dokploy ni la red: imprime las definiciones de scheduled job que el
 * DEV carga a mano en el panel durante el go-live, derivadas del registro
 * canónico (`src/lib/ops/tick-registry.ts`). Es el insumo de
 * `docs/ops/activacion-dokploy.md`.
 *
 * Uso:
 *   node scripts/ops-activation-plan.mjs --application-id=<id> [--providers=a,b] [--purge-time=HH:MM]
 *   node scripts/ops-activation-plan.mjs --check
 *
 * `--providers` es obligatorio para emitir el fan-out de los 2 ticks de
 * proveedores: el repositorio NO conoce qué cuentas están habilitadas, así que
 * no se inventa la lista (sale de `provider_accounts.enabled = true`).
 * `--purge-time` es obligatorio para `purge-tick`: la cadencia es 1/día pero la
 * hora es una decisión del DEV, no del registro.
 */
import { loadRegistry } from "./ops-tick-config.mjs";

const CHECK = process.argv.includes("--check");
const arg = (name) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : null;
};

const PROVIDER_TICKS = new Set(["provider-sync", "provider-tick"]);
const PURGE_ID = "purge-tick";
const FAILURE_POLICY_NOTE = "200 ok · retry next-cadence · 401/403 sin retry · alerta a 2 misses";

/** Cron de minutos del registro. `1440` no tiene hora: la pone el DEV. */
function cronFor(tick, purgeTime) {
  const minutes = tick.cadence.minutes;
  if (minutes === 1440) {
    if (!purgeTime) return null;
    const [hh, mm] = purgeTime.split(":");
    return `${Number(mm)} ${Number(hh)} * * *`;
  }
  if (minutes === 60) return "0 * * * *";
  if (minutes === 1) return "* * * * *";
  if (minutes > 60 || minutes < 1 || 1440 % minutes !== 0) return null;
  return `*/${minutes} * * * *`;
}

/** Comando verificado en `design.md §6`: la imagen no trae curl, sí node+fetch. */
function commandFor(tick, provider) {
  const query = provider ? `?provider=${provider}` : "";
  return (
    `timeout ${tick.timeoutSeconds} node -e 'fetch("http://127.0.0.1:3000${tick.route}${query}",` +
    `{method:"POST",headers:{authorization:"Bearer "+process.env.CRON_SECRET}})` +
    `.then(r=>r.text()).then(t=>console.log(t)).catch(e=>{console.error(e);process.exit(1)})'`
  );
}

const registry = await loadRegistry();
const active = registry.filter((tick) => tick.status === "active");

if (CHECK) {
  // Contrato del plan: 7 activos, cadencia derivable y ruta propia por tick.
  const problems = [];
  if (active.length !== 7) problems.push(`esperaba 7 ticks active, hay ${active.length}`);
  if (registry.some((tick) => tick.status === "reserved")) problems.push("reserved no vacío");
  for (const tick of active) {
    if (!tick.route.startsWith("/api/")) problems.push(`${tick.id}: ruta fuera de /api`);
    if (cronFor(tick, "04:00") === null) problems.push(`${tick.id}: cadencia no derivable`);
    if (!PROVIDER_TICKS.has(tick.id) && !commandFor(tick)) problems.push(`${tick.id}: sin comando`);
  }
  if (new Set(active.map((tick) => tick.route)).size !== active.length) {
    problems.push("dos ticks comparten ruta");
  }
  if (problems.length) {
    console.error("✖ plan inválido:");
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exit(1);
  }
  console.log(`✔ plan derivable: ${active.length} ticks active, reserved vacío, rutas únicas`);
  process.exit(0);
}

const applicationId = arg("application-id");
const providers = (arg("providers") ?? "").split(",").map((p) => p.trim()).filter(Boolean);
const purgeTime = arg("purge-time");

const missingProviders = [...PROVIDER_TICKS].filter((id) =>
  active.some((tick) => tick.id === id) && providers.length === 0,
);
if (!applicationId || missingProviders.length || (purgeTime === null && active.some((t) => t.id === PURGE_ID))) {
  console.error(
    [
      "Uso: node scripts/ops-activation-plan.mjs --application-id=<id> --providers=<a,b> --purge-time=HH:MM",
      missingProviders.length
        ? "  --providers: falta la lista de proveedores con provider_accounts.enabled = true"
        : "  --providers: lista a usar para el fan-out",
      "  --purge-time: hora UTC de la corrida diaria de purge-tick (decisión del DEV)",
      "  --application-id: id de la app `web` (Dokploy: application-search)",
    ].join("\n"),
  );
  process.exit(2);
}

const jobs = [];
for (const tick of active) {
  const cron = cronFor(tick, purgeTime ?? undefined);
  if (!cron) continue; // purge-tick sin hora: se omite, no se inventa
  const targets = tick.providerParam ? providers.map((provider) => ({ provider })) : [{}];
  for (const target of targets) {
    jobs.push({
      name: target.provider ? `${tick.id}:${target.provider}` : tick.id,
      applicationId,
      scheduleType: "application",
      timezone: "UTC",
      shellType: "sh",
      enabled: true,
      cron,
      provider: target.provider ?? null,
      route: tick.providerParam ? `${tick.route}?provider=${target.provider}` : tick.route,
      timeoutSeconds: tick.timeoutSeconds,
      failurePolicy: FAILURE_POLICY_NOTE,
      command: commandFor(tick, target.provider),
    });
  }
}

if (purgeTime === null) {
  console.error("⚠ purge-tick omitido: falta --purge-time=HH:MM (no se inventa la hora)");
}
for (const job of jobs) console.log(JSON.stringify(job));
