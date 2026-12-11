# ENMIENDA 01 — `specs/admin`: `BLOQUEADO-U4-REFUND` ya no aplica

**Estado:** propuesta, requiere aprobación del dev y re-sellado (`sha256`).
**Motivo (auditoría D-05):** `STATUS.md:109` y `tasks.md:31,214` afirman que `approveRefundRequest`/`rejectRefundRequest` **no existen** en Pagos. Con `feat/pagos-reembolsos-app` mergeada sí existen y Admin ya delega:

- `src/features/payments/lib/approve-refund.ts` (`approveRefundRequest`)
- `src/features/payments/lib/reject-refund.ts` (`rejectRefundRequest`)
- `src/features/admin/application/approve-refund.ts` / `reject-refund.ts` + `infra/refund-decision-adapter.ts` (adaptador Admin → Pagos)
- Cubierto por `tests/admin/refund-queue.test.ts` y `tests/pagos/refund-approval.test.ts`

**Propuesta:**
1. `STATUS.md` NV-ADM-8 → `**RESUELTO (2026-12-10)**: Pagos expone approveRefundRequest/rejectRefundRequest; Admin delega vía refund-decision-adapter.`
2. `tasks.md` 0.9 → cerrar la tarea con esa misma evidencia y quitar `BLOQUEADO-U4-REFUND` de las notas de U4.
3. Si U4 tenía trabajo de UI condicionado al bloqueo, el estado pasa a **implementable**, no a "simulado".
