# ENMIENDA 01 — `specs/ops`: sello pendiente

**Estado:** propuesta para el dev.
**Motivo (auditoría A-02):** `specs/ops/spec.md:400` dice `Aprobado por dev: PENDIENTE`. El gate no puede llevar la cuenta de qué está aprobado de esas operaciones.

**Propuesta:** revisar la spec y, si el dev la aprueba, reemplazar la línea por `Aprobado por dev: <YYYY-MM-DD> sha256:<12 hex del cuerpo>` (mismo formato que las otras 13 specs). Si todavía hay decisiones abiertas, listarlas arriba del sello y **no** sellar.
