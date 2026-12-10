# ENMIENDA 01 — `specs/vemper`: paths en scope

**Estado:** propuesta, requiere aprobación del dev y re-sellado (`sha256`).
**Motivo (auditoría A-03):** la spec está sellada pero **no tiene sección `## Paths en scope`**, así que el gate solo cubre los paths de la señal (`src/features/payment*/**`). Los 4 archivos del proveedor quedan sin spec que los respalde:

```
src/features/vemper/adapters/zonamovie/http-zonamovie-client.ts
src/features/vemper/data/provider-requests.ts
src/features/vemper/domain/error-classification.ts
src/features/vemper/ports/zonamovie-client.ts
```

**Propuesta:** agregar, antes de `Aprobado por dev`, exactamente:

```md
## Paths en scope

- `src/features/vemper/**`
- `tests/vemper/**`
- `scripts/run-vemper-tests.mjs`
```

**Costo de aplicarlo:** ninguno en código; el gate empieza a exigir spec para cambios en esos paths (que es lo buscado). Al aplicarlo, recalcular el `sha256` del sello.
