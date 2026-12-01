# Verify — dokploy-first-deploy

**Fecha:** 2026-12-01  
**SHA verificado:** `77be24f72086ec375c1381ec573c11e0906ca131` (`origin/main`)  
**Repo remoto:** `https://github.com/crayolito/ecomerce-playnex.git`  
**Prueba de lectura:** `constitution-fases.mdc` e3160314 · `constitution-codigo.mdc` 2c261a0a

---

## Veredicto

**NO listo para archive como go-live HTTPS verde.**

- Repo + build standalone + proyecto Dokploy nuevo + smoke **interno** Traefik: **cumplen**.
- **AC-7 y AC-9 permanecen ROJOS** — DNS Hostinger sigue en `2.57.91.91` (parking). Acción del **dev** en panel Hostinger (runbook). No se inventa DNS verde.
- Recibo determinista `npm run sdd:verify` / `verify-receipt.mjs`: **no emitido** (ver gate Recibo). No bloquea el cierre documental de esta feature ops, pero **sí** deja el pre-commit sin recibo hasta alinear scripts/gates.

Para re-verificar go-live: corregir A/`www` → `187.127.17.128`, pegar `nslookup`/`dig`, repetir smoke `https://playnexstore.com/` (+ `/login`).

---

## 1. Recibo SDD (gate determinista)

### Intento A — `npm run sdd:verify`

```text
comando: npm run sdd:verify
exit: 1
salida:
  npm error Missing script: "sdd:verify"
```

⚠️ **NO EJECUTADO como script npm** — `package.json` no declara `sdd:verify` (existe el runner `.cursor/scripts/sdd/verify-receipt.mjs`).

### Intento B — runner directo

```text
comando: node .cursor/scripts/sdd/verify-receipt.mjs
exit: 2
salida:
  ✖ Worktree ≠ index. Stageá todo lo que forma parte de la unidad (git add) o descartalo:
     M .cursor/mcp.json
     M specs/dokploy-first-deploy/runbook-dns-oauth.md
```

⚠️ **NO se emite recibo** (regla: verify no stagea). Bloque `=== RECIBO SDD ===`: **ausente**.

### Gates del `sdd.receipt.json` (estado del repo)

| Gate | Comando config | Resultado al correr a mano | Nota |
|---|---|---|---|
| typecheck | `npx tsc --noEmit` | ✅ exit **0** | Evidencia abajo |
| lint | `npm run lint` | ❌ exit **1** | Errores preexistentes en `src/features/account|admin` (hooks setState-in-effect); **fuera de paths de esta feature** |
| arch | `node .cursor/scripts/sdd/arch-guard.mjs src` | ❌ exit **1** | `depcruise` placeholder / no instalado |
| unit | `npx vitest run` | ⚠️ | Vitest **no** está en deps del proyecto |
| test:pg | `npm run test:pg` | ⚠️ | Script **ausente** (opt-out PG de la spec: Won't) |
| sdd-self-test | `node --test .cursor/scripts/sdd/*.test.mjs` | ✅ exit **0** (35 pass) | |

**Conclusión recibo:** no hay `=== RECIBO SDD ===` válido. Alinear `package.json` + gates del recibo al stack real = deuda de tooling (no inventar recibo verde).

---

## 2. Criterios de aceptación (uno a uno)

### AC-1 Standalone — ✅

```text
comando: rg -n "output" next.config.ts
salida: 5:  output: "standalone",
```

También en `git show 77be24f:next.config.ts` → `output: "standalone"`.

### AC-2 Dockerfile multi-stage — ✅

```text
comando: ls -la Dockerfile .dockerignore
exit: 0
salida: Dockerfile + .dockerignore presentes en raíz
```

Stages verificados en archivo: `deps` → `builder` → `runner`; `CMD ["node", "server.js"]`; sin Nixpacks como path único.

### AC-3 Build local — ⚠️ parcial

| Check | Estado | Evidencia |
|---|---|---|
| `npm run build` | ✅ (apply + artefacto local) | Orquestador: exit 0. Verify: `.next/standalone` **existe** (`STANDALONE_DIR_OK`) |
| `docker build` | ⚠️ / deuda | `docker info` → `DOCKER_DAEMON:1` (daemon no usable en este host). **No se inventa éxito.** Deuda documentada por orquestador 2026-12-01 |

Código ops: `OPS_BUILD_FAILED` no aplica al build Next; imagen local pendiente de daemon.

### AC-4 Git — ✅

```text
comando: git log -1 --oneline origin/main
salida: 77be24f feat(deploy): ship store UI and Dokploy standalone runtime

comando: git rev-parse HEAD && git rev-parse origin/main
salida: 77be24f72086ec375c1381ec573c11e0906ca131 (ambos)

comando: git show --name-only --oneline 77be24f | head
salida incluye: Dockerfile, next.config.ts, .dockerignore, UI admin/checkout, specs/dokploy-first-deploy/**
```

Remoto: `https://github.com/crayolito/ecomerce-playnex.git` / branch `main`.  
Dokploy (hechos orquestador): `customGitUrl` mismo repo, branch `main`, `buildType: dockerfile`.

### AC-5 Env allowlist — ✅ (evidencia ops orquestador; MCP verify no registrado)

Hechos orquestador 2026-12-01 (applicationId `BkJWAT5796PoXLsaCUlX2`):

- Env **solo:** `NODE_ENV=production` + `NEXT_PUBLIC_APP_URL=https://playnexstore.com`
- Ausentes secrets ops en Environment de la app

```text
comando: (env del proceso verify)
salida: DOKPLOY_URL:MISSING · DOKPLOY_API_KEY:MISSING
```

MCP `application-one` en esta sesión: *Cannot call tool before MCP process client is registered* → no re-consulta API. Se acepta evidencia del orquestador + `.env.example` sección A alineada (Should).

### AC-6 Aislamiento ElayBet — ✅

| Id | Valor |
|---|---|
| ElayBet (prohibido tocar) | `0xVdQOhRrnVbfc7Py2Zbx` |
| PlayNexStore projectId | `O6X-lh2EQ7eV4PHbBHbbd` |
| environmentId | `0ScbGcDJ5IYV1BkiaZxuH` |
| applicationId | `BkJWAT5796PoXLsaCUlX2` |

```text
comando: node -e "console.log('ids_distinct', 'O6X-lh2EQ7eV4PHbBHbbd'!=='0xVdQOhRrnVbfc7Py2Zbx')"
salida: ids_distinct true
```

Sin update/redeploy registrado contra ElayBet en el ciclo (orquestador).

### AC-7 DNS pre-smoke — ❌ PENDIENTE DEV (Hostinger)

```text
comando: nslookup playnexstore.com
exit: 0
salida:
  Nombre:  playnexstore.com
  Address:  2.57.91.91

comando: nslookup www.playnexstore.com
exit: 0
salida:
  Nombre:  playnexstore.com
  Address:  2.57.91.91
  Aliases:  www.playnexstore.com
```

Esperado: `187.127.17.128`. Actual: `2.57.91.91` (parking).  
Código ops: `OPS_DNS_WRONG_TARGET`.  
Runbook: `specs/dokploy-first-deploy/runbook-dns-oauth.md`.

### AC-8 Dominios Dokploy — ✅ (orquestador)

Hechos orquestador: dominios `playnexstore.com` + `www.playnexstore.com`, https true, letsencrypt; `applicationStatus: done`.  
MCP no re-verificó en esta sesión (cliente no registrado). Smoke interno con `Host: playnexstore.com` confirma Traefik enruta el hostname en el VPS.

### AC-9 Smoke HTTPS externo — ❌ PENDIENTE (depende de AC-7)

```text
comando: curl -sL https://playnexstore.com/ | rg -o '<title>[^<]+</title>'
exit: 0
salida: <title>Parked Domain name on Hostinger DNS system</title>
```

Headers públicos: `Server: hcdn` (Hostinger CDN), **no** PlayNexStore.

**Smoke interno (no sustituye AC-9):**

```text
comando: curl -sk -o /dev/null -w "internal_root:%{http_code}\n" -H "Host:playnexstore.com" https://187.127.17.128/
salida: internal_root:200

comando: curl -sk -o /dev/null -w "internal_login:%{http_code}\n" -H "Host:playnexstore.com" https://187.127.17.128/login
salida: internal_login:200

comando: curl -sk -H "Host:playnexstore.com" https://187.127.17.128/ | rg -o '<title>[^<]+</title>'
salida: <title>PlayNexStore</title>
```

Código ops: `OPS_SMOKE_HTTPS_FAILED` mientras DNS mal. Spec: **AC-9 permanece rojo si AC-7 falla** — cumplido (no se marcó verde).

### AC-10 Ops ≠ runtime — ✅

- Dockerfile: comentario explícito sin secrets/`DATABASE_URL`; sin `ARG` secretos (`rg` → `no_secret_args`).
- `.env.example`: sección A = 2 vars runtime; `DOKPLOY_*` / `VPS_SSH_*` solo comentados en sección B.
- Environment contenedor (orquestador): solo allowlist.

### AC-11 Contrato Vemper/IP — ✅

```text
comando: rg -n "187\.127\.17\.128|Vemper|playnexstore\.com" .cursor/skills/database/runtime/topology.md
salida: hosts con IP 187.127.17.128, dominio canónico, Allowlist Vemper = esta IP
```

Runbook: IP documentada.  
`rg` en `src/` por cliente Vemper: sin módulo.

### AC-12 Sin PG/OAuth en runtime — ✅

- Sin `DATABASE_URL` en Environment de app (orquestador + Won't).
- `login-form.tsx`: Google con `onClick={(event) => event.preventDefault()}` (mock intacto).
- Sin handlers NextAuth/OAuth nuevos en este ciclo.

---

## 3. Flujos conectados (tabla spec)

| Flujo | Disposición | Verify |
|---|---|---|
| Pipeline build/arranque | EN SCOPE | ✅ Next build + standalone dir; ⚠️ docker image local no corrida (daemon) |
| Git → Dokploy | EN SCOPE | ✅ SHA `77be24f` en origin/main; app apunta repo/rama (orquestador); status done |
| Working tree UI push | EN SCOPE | ✅ commit incluye admin/checkout |
| DNS ↔ Traefik/TLS | EN SCOPE | ❌ DNS; ✅ Traefik interno |
| Env runtime | EN SCOPE | ✅ allowlist |
| Ops Dokploy | EN SCOPE | ✅ proyecto/app nuevos; MCP flaky aceptado |
| Auth UI / OAuth código | FUERA | ✅ LoginForm mock no cableado |
| Vemper cliente | FUERA | ✅ sin cliente; IP documentada |
| PG / DDL | FUERA | ✅ no provisionado |
| Catálogo/shop exposición | EN SCOPE | ✅ smoke interno `/` title PlayNexStore; externo ❌ parking |
| Cron / observabilidad | FUERA | ✅ no creados |

---

## 4. Testing (escala spec)

- Nivel 3 / segundo eje: **N/A** (declarado ausente en spec).
- Opt-out harness unit/e2e app: **válido** (prototipo UI mock, sin camino crítico).
- Caracterización corrida en verify:

```text
npx tsc --noEmit                         → exit 0
npm run test:catalog                     → exit 0
npm run test:admin                       → exit 0
npm run test:checkout-discount           → exit 0
node --test .cursor/scripts/sdd/*.test.mjs → exit 0 (35 pass)
npm run lint                             → exit 1 (preexistente, fuera de paths feature)
```

- Diff de asserts debilitados: N/A (no hay suite Vitest/Jest de app tocada).
- Runtime endpoint/query BD: N/A (Won't PG; sin handlers nuevos).
- Mutation / Stryker: N/A (no nivel 3).

---

## 5. Arquitectura / seguridad / UI

| Gate | Resultado |
|---|---|
| Capas | ✅ Solo infra repo + ops; sin dominio/casos de uso nuevos (design) |
| Atomicidad UoW | N/A (sin BD) |
| Contrato API negocio | N/A (sin bump; sin endpoints nuevos) |
| Error-contract | N/A (sin errores API nuevos) |
| Seguridad situacional | Señales de auth/pagos/uploads **ausentes** en este ciclo; ops secrets fuera del contenedor ✅ |
| Frontend / lenguaje visual | N/A por design (feature no produce UI nueva; solo publica SHA). Smokes HTTP ≠ rediseño |
| Token-lint | Repo sin token-lint configurado — recomendación una vez: añadir stylelint/eslint de literales cuando nazca el gate visual |

---

## 6. Deuda explícita (verify)

| Ítem | Estado |
|---|---|
| AC-7 DNS Hostinger → `187.127.17.128` | **Abierta — bloquea go-live HTTPS** |
| AC-9 smoke HTTPS público | **Abierta — sigue a AC-7** |
| `docker build` local (daemon Desktop) | Abierta / documentada |
| `npm run sdd:verify` + gates receipt vs stack real | Abierta (tooling) |
| lint rojo en account/admin hooks | Preexistente; no introducido por paths Dockerfile/deploy |
| CI imagen / E2E post-deploy | Aceptada en spec |
| Sizing vCPU/RAM topology | Aceptada `(pendiente)` |
| MCP Dokploy no registrado en sesión verify | Aceptada (deuda MCP flaky); IDs/env/domains citados desde orquestador |

---

## 7. Próximo paso

1. **Dev:** Hostinger DNS A `@` + `www` → `187.127.17.128` (runbook).
2. Re-correr `nslookup` / `dig` → pegar evidencia AC-7.
3. Re-correr `curl -I https://playnexstore.com/` y `/login` → AC-9.
4. Opcional: levantar Docker Desktop y `docker build -t playnexstore:local .` para cerrar AC-3 imagen.
5. Tras AC-7/AC-9 verdes → re-verify corto → `sdd-archive`.

---

📚 Referencias cargadas: [constitution-fases.mdc e3160314, constitution-codigo.mdc 2c261a0a, spec.md, design.md, explore.md (vía spec), runbook-dns-oauth.md, topology.md, verify-receipt.mjs, sdd.receipt.json]
