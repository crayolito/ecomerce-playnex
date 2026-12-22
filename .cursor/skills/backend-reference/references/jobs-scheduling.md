# Jobs programados y trabajo en background — cuándo, dónde y con cuánta CPU

> Transversal (Nest, Next, Node suelto). Lo que YA exige el pipeline y no se repite acá: explore marca lo recurrente como riesgo MEDIO, spec fija N queries / T segundos / V ítems + solapamiento, verify corre el test de presupuesto (`database/SKILL.md`, `## Specs` del documento ODD). Esta referencia agrega lo que faltaba: **si hace falta un cron, dónde corre y cuánta CPU puede comerse.** Números del host: `database/runtime/topology.md` — vacío = preguntar, no asumir.

## 1. Primero: ¿es trabajo de reloj o reacción a un cambio?

| Señal | Qué es | Solución |
|---|---|---|
| "Todos los días a las 3", "fin de mes", "cada hora consolidar" | Trabajo de reloj | Cron (nivel 1+) |
| "Revisar cada X si cambió algo / si llegó algo" | Reacción disfrazada de reloj | **No cron.** Encolar o ejecutar en el momento de la escritura (nivel 0) |
| "Cuando el usuario hace X, después mandar Y" | Evento | Encolar en la misma transacción de X (outbox o cola sobre Postgres) |
| Poll del frontend cada pocos segundos | Carga constante por usuario conectado | Justificar con número; si no, subir intervalo, backoff cuando la pestaña no está visible, o push (SSE) |

Un poll que no encuentra trabajo quema CPU y queries igual. Es la causa más común de CPU alta "sin tráfico".

## 2. Escalera — se sube de nivel con número, no por intuición (la propuesta (ODD))

| Nivel | Cuándo | Qué | Costo que agrega |
|---|---|---|---|
| 0 | Reacción a un cambio | Hacerlo en la escritura / encolar | Nada de scheduler |
| 1 | Reloj, acotado, idempotente, baja frecuencia | Scheduler de la plataforma (Dokploy, cron del host, Vercel Cron) que dispara un endpoint protegido con secreto **o** un script en proceso aparte | Un secreto y un endpoint |
| 2 | Hace falta reintento con backoff, dead letter, singleton, backpressure | Cola sobre el Postgres existente (pg-boss, basada en `SKIP LOCKED`: sin Redis) | Carga extra sobre el MISMO Postgres: medir su polling en hosts chicos |
| 3 | Volumen medido que el nivel 2 no aguanta, o >1 servicio consume | BullMQ + Redis (`nestjs-reference/references/ecosistema.md`) o worker en host aparte | Un componente de runtime más que operar → ADR |

## 3. Dónde corre — la decisión que satura (o no) la CPU

- **In-process dentro del API** (`@Cron` de `@nestjs/schedule` en la misma app, `setInterval`, `node-cron`): el job comparte el event loop con los requests. Un job CPU-bound (parseo, cálculo, serialización grande) sube la latencia de TODOS los endpoints mientras corre. Aceptable solo si el job es I/O liviano y cabe en el presupuesto de spec.
- **Con más de una réplica**, el scheduler in-process corre una vez POR réplica → ejecución duplicada. Lock obligatorio (advisory lock de Postgres / flag con TTL) o sacarlo del proceso.
- **Proceso aparte** (Nest standalone app / script Node / worker de la cola): default para todo lo que no sea trivial. Reusa el dominio sin compartir event loop.
- Next: detalle en `nextjs-reference/references/deploy-runtime.md` (nunca scheduler en `instrumentation.ts`).

## 4. Aislamiento de CPU en host compartido (VPS)

Un VPS chico donde API, BD y jobs comparten núcleos: el job no puede competir de igual a igual con Postgres.

| Objetivo | Herramienta | Cuándo |
|---|---|---|
| "Que use CPU libre, pero ceda apenas otro la necesita" | `nice -n 19` (CPU) + `ionice -c3` (disco) | Default de todo job pesado programado. Casi no alarga el job y deja de afectar al resto |
| "Que nunca pase de X" | Tope duro: `--cpus` / límite de CPU del servicio en Docker/Dokploy, `CPUQuota=` en systemd | Worker o servicio que se porta mal o es no confiable. Deja CPU ociosa a propósito |

Regla: todo worker/job con límite de CPU y memoria declarado en `topology.md` (columna "Límite CPU/RAM"). Sin límite declarado = hallazgo de audit 🟡.

## 5. Las cuatro propiedades de todo job (spec las lista, verify las prueba)

1. **Autenticado** si se dispara por HTTP (`Authorization: Bearer <secreto>` comparado en tiempo constante; nunca endpoint público sin secreto).
2. **Idempotente**: correrlo dos veces no duplica efectos (constitución → idempotencia).
3. **Sin solapamiento**: lock; dos corridas simultáneas → una ejecuta (test ya exigido por spec).
4. **Observable**: registra inicio/fin/duración/ítems con `correlationId`; y un **heartbeat** (ping a un monitor al terminar OK): si el job deja de correr, alguien se entera. Un cron que falla en silencio es el modo de falla por defecto.

Además: escalonar horarios (no todo a `:00`), procesar en lotes (batch/include, no loop de queries — presupuesto de spec), y trabajo largo en chunks reanudables en vez de una corrida gigante.

## Hallazgos de audit

- Poll/cron que reacciona a cambios sin justificación numérica → 🟡.
- Scheduler in-process con >1 réplica sin lock → 🟠 (efectos duplicados).
- Job CPU-bound in-process en el API → 🟠.
- Endpoint de cron sin secreto → 🔴.
- Worker sin límite de CPU en host compartido con la BD → 🟡.
