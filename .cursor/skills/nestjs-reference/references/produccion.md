# NestJS — Operación en producción

> Precedencia: constitución > esta skill > `backend-reference`. Nada de esto es "opcional" en prod real, pero se adopta gradual según la señal. Lo de base de datos apunta a `.cursor/skills/database/SKILL.md` — no se re-escribe acá.

## Menú operacional — por señal, no todo de una

| Práctica | Mecanismo Nest | Se adopta cuando… | Regla que refuerza |
|---|---|---|---|
| **Logging estructurado** | pino vía `nestjs-pino` (o equivalente): JSON, request-id de correlación, niveles | Desde que desplegás a un entorno compartido | OJO: logging de DEBUG es **opt-in** (constitución → Logging). El de **eventos de seguridad** NO lo es y va siempre (A09) |
| **Health checks** | `@nestjs/terminus`: liveness/readiness | Apenas haya orquestador (K8s/ECS) o load balancer | — |
| **Migraciones versionadas** | Migraciones del ORM en el repo; **NUNCA `synchronize: true` en prod** | Desde la primera tabla | Todo lo de migraciones vive en `.cursor/skills/database/SKILL.md` — reglas expand-contract, idempotencia, no acoplar al boot. Cargala si la tarea toca esquema |
| **Graceful shutdown** | `app.enableShutdownHooks()`: cerrar conexiones DB/colas al recibir SIGTERM | Apenas corras en contenedores | Evita dejar transacciones/jobs a medias en el deploy |
| **Versionado de API** | `app.enableVersioning()` | Cuando tengas consumidores que no controlás. No antes | "Cambios de contrato" de api-design (constitución): romper algo que un consumidor usa se versiona, no se cambia en el lugar |
| **Observabilidad (tracing)** | OpenTelemetry, métricas | Cuando tengas tráfico real que diagnosticar. Logging estructurado PRIMERO; tracing distribuido solo con múltiples servicios | Opt-in (constitución → Logging). No metas tracing completo en una app sin usuarios |

## Los dos que conectan directo con incidentes conocidos del stack

Estos dos cruzan con las lecciones del skill `database` (migraciones que tiraron prod). Tratalos como riesgo ALTO, nunca "trivial de 1 archivo":

- **`synchronize: true` en producción** = la DB se re-sincroniza contra las entities al boot → puede DROPear/alterar columnas silenciosamente. Prohibido en prod. Si aparece en un proyecto existente → hallazgo 🔴 para `sdd-audit`.
- **Migraciones acopladas al comando de arranque** (`migration:run` en el `start` del contenedor/nixpacks con abort en fallo) → una migración rota = apagón total del API. La constitución y el skill `database` ya lo marcan: cambio al comando de arranque = infraestructura de riesgo ALTO. Cargá `.cursor/skills/database/SKILL.md` antes de tocar esto.

## Anti-sobreingeniería en operación

- No montes tracing distribuido, dashboards y alertas en un MVP sin usuarios (constitución: "no observabilidad completa en una app sin usuarios reales").
- Logging estructurado ≠ loguear todo. Nivel proporcional; nunca secretos/tokens/passwords en el log (constitución → A09).
- Health check ≠ chequear 20 dependencias. Liveness liviano; readiness solo lo que bloquea servir tráfico.
