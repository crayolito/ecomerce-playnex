# ENMIENDA — `.cursor/sdd.paths.json`: señales faltantes

**Estado:** propuesta; tocar el gate no está autorizado en esta auditoría.

**Motivo (auditoría A-05):** las señales actuales son `src/features/payment*/**`, `db/migrations/**`, y `tests/**/payments/**`. `src/features/admin/**` (mutaciones privilegiadas sobre catálogo, pedidos, reembolsos y códigos) y `src/features/vemper/**` (proveedor externo, dinero) **no son señal**, así que el gate nunca las mira: un cambio ahí puede commitearse sin spec.

**Propuesta:**

```json
"src/features/admin/**",
"src/features/vemper/**"
```

**Efecto:** los commits futuros en esas rutas exigen spec con sello. Los archivos que hoy quedan sin cobertura están listados en `INFORME.md` §A-04.
