# Sellos pendientes — enmiendas fundidas (2026-12-10, rama `spec/enmiendas`)

> **Contexto:** sesión de fusión de enmiendas sobre los artefactos SDD. **Solo documentos** + el archivo de config autorizado (`.cursor/sdd.paths.json`). **Cero código de aplicación**. Cada commit pasó `npm run sdd:verify` (15 gates, EXIT=0) sobre la BD dedicada `playnex_enmiendas_test` (`127.0.0.1:5433`). Sin `--no-verify`, sin `restore/reset/clean/stash/rebase/merge`, commits sin trailers de IA.
>
> **Regla:** el agente **no sella**. Los re-sellos son del DEV con `node .cursor/scripts/sdd/sdd-gate.mjs approve <spec>`. Esta lista permite hacerlo **en un solo bloque** al final.

## 1. Qué cambió por spec

| Spec / archivo | Enmienda(s) fundidas | Cambio esencial | Sello anterior | Sello después |
|---|---|---|---|---|
| `specs/storefront` | ENMIENDA-08 (paths) | Globs `data/*` exactos en spec + tasks T26 verificada y marcada | invalidado previamente por la enmienda 8 | **PENDIENTE** re-sello DEV (`sha256:10d70f48be56` citado como referencia vieja) |
| `specs/checkout-ui` | ENMIENDA-01 (sello) | `Aprobado por dev: PENDIENTE` explícito + paths faltantes declarados | sin sello (nunca sellada) | **PENDIENTE** primera aprobación |
| `specs/admin` | ENMIENDA-01-u4-refund | `NV-ADM-8` y `RECONCILIAR-8` → RESUELTO; bloqueo `BLOQUEADO-U4-REFUND` levantado (la pantalla `/admin/proveedores` es de vemper U4.10; Admin la referencia) | `fcca67bbef95` INVALIDADO por la enmienda Proveedores v2 | **PENDIENTE** re-sello DEV |
| `specs/vemper` | admin-proveedores (E-1/E-2/E-3) + ENMIENDA-01-paths + **resiliencia nueva** | E-1: últimas 20 `provider_requests` sin payloads; E-2: linking para `input_schema={}` (ZonaMovie) con verificación previa de Catálogo; E-3: columna `visible` desde la vista; §11 Paths; §3.9 reglas RES-1..10 + §4 AC-RES-1..10 (cola Postgres `SKIP LOCKED`, backoff persistido, circuit breaker, edad 24 h → reembolso, prueba obligatoria de 100 pedidos); design §2.2 columnas + §8.4; tasks U9 y 4.11–4.14; STATUS actualizado | `39739ccaeb62` invalidado (especificado en el header) | **PENDIENTE** re-sello DEV (era `Aprobación DEV: PENDIENTE` sin sello) |
| `.cursor/sdd.paths.json` | ENMIENDA-paths-gate (autorizada) | +2 señales: `src/features/admin/**`, `src/features/vemper/**` | no aplica (config) | efecto: commits futuros en esas rutas exigen spec sellada |
| `specs/entrega-chat` | proveedores-v2 (A-1/A-2/A-3) + **enmienda 5** (reveal por ítem) + **enmienda 6** (cierre) | Enm. 4: contrato `ProviderFulfillmentPort` alineado al código ya fusionado (`isAvailable(provider)`, `attemptNo/previousAttemptAt/externalRef`, `reconcile?`, intent con `provider` por join; AC-ENM-1..8). Enm. 5: `DeliveryContentPort` (`ports/delivery-content-port.ts` + `application/get-item-content.ts`; AC-E19/E19b) para AC-P6/P6b de Cuenta. Enm. 6: cierre trazado y terminal (`closed_by` + audit `chat.conversation_closed`, sin reapertura, avisos UI; AC-C17/C18). Paths + `src/app/api/account/deliveries/**` | `05fdab62dbfc` (spec) / `3782b22f6731` (gate) invalidados | **PENDIENTE** re-sello DEV |
| `specs/cuenta` | enmiendas 5 y 6 (consumidoras) | `design.md §10.4` ajustado: reveal por **puerto** de Entrega (antes: keyring de Entrega importado por Cuenta); STATUS §18.2 deuda → RESUELTA; tasks U9 → consume `DeliveryContentPort`; V11 → aviso "Solicitud cerrada" sin acciones | sin sello vigente (PENDIENTE) | **PENDIENTE** primera aprobación DEV |
| `docs/escalabilidad.md` | nuevo (encargo) | Baseline 10k usuarios / 100k pedidos / 1k variantes / 50k stock; paginación server-side obligatoria con tope por página; `EXPLAIN` obligatorio; excepción única: mensajes de una conversación individual; tabla de conformidad por spec | no aplica (doc nuevo) | no requiere sello |

## 2. Riesgo del conjunto

- **Bajo en esta rama:** todo el cambio es documental; `sdd:verify` (15 gates, incl. suites con BD real) da **EXIT=0** en cada commit.
- **Riesgo a gestionar al aplicar (fases de apply, no de esta rama):**
  1. **Resiliencia AC-RES** (vemper): es camino crítico con dinero — su prueba de 100 pedidos y el breaker son nivel 3; no reducirlos.
  2. **Contrato del puerto (A-1/A-3)**: callers ya adaptados en código; cualquier spec que cite la firma vieja debe citar la nueva (ya reconciliado en entrega-chat/vemper).
  3. **`closed_by` + terminalidad**: nueva columna en `0007` (o aditiva si `0007` ya aplicó) — coordinar con el estado real de migraciones al aplicar.
  4. **`sdd.paths.json` ahora exige spec para `admin/**` y `vemper/**`**: los PRs de apply de esas features necesitan la spec sellada ANTES de tocar código (existe el bypass log como válvula documentada).

## 3. Decisiones ASUMIDAS (tomadas por el agente ante vacíos; el DEV puede revertir con una línea)

| # | ASUMIDO | Dónde | Alternativa si el DEV prefiere otra |
|---|---|---|---|
| A1 | La enmienda de resiliencia quedó numerada **AC-RES-1..10** (sin AC-RES-11): la "ejecución inmediata + tick de respaldo" se verificó **dentro de AC-RES-1** y el webhook quedó en AC-RES-10; nota de consolidación en §4 | `specs/vemper/spec.md` §3.9/§4 | Si prefieren 11 ACs planos, renumerar y actualizar la nota |
| A2 | `closed_by` como **columna `text` con CHECK** (`guest` \| uuid \| `system`) dentro de `0007` (nota: si `0007` ya aplicó, migración aditiva) en lugar de tabla de auditoría aparte | `specs/entrega-chat/design.md` §4 | Tabla dedicada `conversation_events` si quieren historial completo de transiciones |
| A3 | El aviso de UI del cierre en **Admin** vive en la bandeja dueña de Entrega-Chat (`/admin/conversaciones`, tasks U11.3) y **no** como AC nuevo de `specs/admin` (Admin no es dueña de esa pantalla; su spec no la menciona) | `specs/entrega-chat/tasks.md` U11.3 | Si Admin debe tener AC propio, enmienda menor en `specs/admin` |
| A4 | El doc de escalabilidad fija el **tope de página en `least($limit, 100)` como ejemplo** y el **EXPLAIN como requisito de revisión de fase**, no como gate automático | `docs/escalabilidad.md` §2 | Convertirlo en gate (`sdd.paths.json` diffPattern) si lo quieren determinístico |
| A5 | En `specs/cuenta/design.md §10.4` se **reemplazó** el snippet de autorización/descifrado local por el consumo del puerto (borrador antiguo del snippet eliminado); la frase "si `flattenForView` no está exportada ⇒ RECONCILIAR" quedó absorbida por la dependencia del puerto | `specs/cuenta/design.md` §10.4 | Mantener el snippet viejo como "modo fallback si el puerto no existe" — hoy no corresponde porque el puerto queda definido por AC-E19 |
| A6 | El STATUS de `specs/cuenta` sigue listando la deuda §18.2 con tabla nueva "RESUELTA POR ENMIENDA" (no se borró la fila histórica) para trazabilidad | `specs/cuenta/STATUS.md` §18.2 | Compactar a una línea si prefieren STATUS mínimo |

## 4. Bloque de sellado sugerido (solo DEV)

```bash
# 1) Storefront (re-sello por enmienda 8)
node .cursor/scripts/sdd/sdd-gate.mjs approve specs/storefront
# 2) Checkout-UI (primera aprobación)
node .cursor/scripts/sdd/sdd-gate.mjs approve specs/checkout-ui
# 3) Admin (re-sello tras enmienda Proveedores v2 + u4-refund)
node .cursor/scripts/sdd/sdd-gate.mjs approve specs/admin
# 4) Vemper (aprobación v2 + enmiendas fundidas)
node .cursor/scripts/sdd/sdd-gate.mjs approve specs/vemper
# 5) Entrega-Chat (re-sello tras enmiendas 4/5/6)
node .cursor/scripts/sdd/sdd-gate.mjs approve specs/entrega-chat
# 6) Cuenta (aprobación)
node .cursor/scripts/sdd/sdd-gate.mjs approve specs/cuenta
# 7) Actualizar los hashes citados en los headers si el gate los imprime
```

## 5. Recibo de verificación final y commits

- `npm run sdd:verify`: **15/15 gates ✔** (`EXIT=0`), receipt en `.sdd/receipt.json`, BD `playnex_enmiendas_test`.
- Commits de la rama `spec/enmiendas` (verificados **sin trailers de IA**, tamaño ≤ 400 líneas):

| Commit | Contenido |
|---|---|
| `915b32f` | docs(storefront): enmienda 8 — globs `data/*` y T26 |
| `00d64c5` | docs(checkout-ui): sello pendiente explícito y paths |
| `899ec3c` | docs(vemper): E-1/E-2/E-3 + paths + resiliencia AC-RES |
| `b93ae77` | docs(gate): señales admin/vemper en `sdd.paths.json` |
| `724c93c` | docs(entrega-chat): A-1/A-2/A-3 al contrato del puerto |
| `eabbedb` | docs(entrega-chat,cuenta): enmienda 5 — `DeliveryContentPort` |
| `1ab9572` | docs(entrega-chat): enmienda 6 — cierre trazado y terminal |
| `8eb1d94` | docs: baseline de escalabilidad |
