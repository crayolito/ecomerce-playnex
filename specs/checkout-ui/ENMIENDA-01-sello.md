# ENMIENDA 01 — `specs/checkout-ui`: falta el sello

**Estado:** propuesta para el dev.
**Motivo (auditoría A-02):** la spec **no tiene línea `Aprobado por dev`** (`grep -n "Aprobado por dev" specs/checkout-ui/spec.md` → vacío). El gate la trata como no aprobada.

**Propuesta:** agregar al final la línea de sello con el formato vigente (`Aprobado por dev: <YYYY-MM-DD> sha256:<12 hex>`), o dejar explícito `Aprobado por dev: PENDIENTE` si aún no se aprobó, para que el estado sea legible.
