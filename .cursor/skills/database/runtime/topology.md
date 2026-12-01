# Runtime — topología de producción (fuente de verdad del entorno)

> Espejo de `schema/`. `sdd-explore` lo lee en cambios recurrentes o de infra. Los números de acá alimentan los presupuestos de la spec (N queries, T segundos, V ítems). Vacío o desactualizado = el agente pregunta, no asume.

## Hosts
| Host | vCPU | RAM | Servicios que lo comparten | Notas |
|---|---|---|---|---|
| VPS Hostinger `187.127.17.128` | ? (medir post go-live) | ? (medir post go-live) | Dokploy panel `:3000`; ElayBet (existente); PlayNexStore Next (Dokploy, dominio `playnexstore.com`) | Allowlist Vemper = esta IP. DNS apex/`www` deben apuntar acá (no a `2.57.91.91`). Sizing vCPU/RAM pendiente de medir. |

## Observabilidad
| Exporter / agente | Destino | Estado hoy | Intervalo | Costo si el destino cae |
|---|---|---|---|---|
| — | — | no configurado | — | — |

## Jobs y polls que YA corren
| Nombre | Cadencia | Queries por corrida (medido) | Duración típica | Lock de solapamiento | Dónde corre (in-process / proceso aparte) | Límite CPU/RAM |
|---|---|---|---|---|---|---|
| — | — | — | — | — | — | — |

> Criterio de dónde corre y cuánta CPU: `backend-reference/references/jobs-scheduling.md`.

## Tablas grandes (volumen real)
| Tabla | Filas hoy | Crecimiento estimado / mes | Índices faltantes conocidos |
|---|---|---|---|
| — | — | — | — |

## Presupuestos por defecto (si la spec no dice otra cosa)
- Job recurrente: ≤ 20 queries por corrida independientemente del volumen (batch/include, no loop); ≤ 30 s con 500 ítems; un solo proceso a la vez.
- Endpoint público: p95 ≤ 500 ms con el volumen real de la tabla.

_Última actualización: 2026-12-01 — primer deploy Dokploy PlayNexStore (`playnexstore.com`); sizing CPU/RAM aún pendiente._
