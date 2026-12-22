# BD — verificación

> La ejecutan la skill `verificacion` y el `auditor` cuando hay BD. Índice y reglas críticas: `../SKILL.md`.

## Verificación (checklist que la verificación y auditor EJECUTAN cuando hay BD)
- [ ] Toda tabla/columna referenciada en DDL tiene evidencia en `schema/` o entities (correctitud)
- [ ] Toda migración DDL es idempotente contra DB legacy; baseline confirmado o hecho
- [ ] Migraciones NO acopladas al boot sin plan y modo de fallo declarado
- [ ] Todo cambio de esquema es una migración versionada, chica, con reversa (o irreversibilidad documentada)
- [ ] Cero cambios destructivos en un paso: renombrar/cambiar tipo/borrar siguen expand-contract
- [ ] Cero NOT NULL sin default sobre tablas existentes; backfills en lotes
- [ ] Cero N+1: ningún query dentro de un loop en repositories
- [ ] Consultas frecuentes con índice; unicidad de negocio como constraint
- [ ] Queries consistentes con `schema/` (nombres reales, no inventados)
- [ ] Sin I/O externo dentro de transacciones
- [ ] Flujo recurrente (cron/cola/poll): test de presupuesto (queries ≤ N, duración ≤ T, fixture de V) verde y solapamiento cubierto
- [ ] Números N/T/V consistentes con `runtime/topology.md` (no inventados)
