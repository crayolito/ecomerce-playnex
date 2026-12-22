# Contrato de errores — verificación

> La ejecutan la skill `verificacion` y el `auditor`: la mitad que aplique, o las dos. Índice: `../SKILL.md`.

## Checklist (la ejecutan la verificación (skill `verificacion`) y `auditor` cuando la tarea toca errores)

**Backend**
- [ ] Existe manejador/filtro global de errores
- [ ] Toda respuesta de error HTTP es `application/problem+json` (RFC 9457) — cero formatos alternativos conviviendo. Sin status HTTP (Server Action, cola): `{ ok: false, error: { code, correlationId, fields? } }`
- [ ] Todo error lleva `code` estable y `correlationId`
- [ ] 422 devuelve `errors[]` completo, no el primer campo que falló
- [ ] El cliente no ve stack traces, mensajes de driver, paths internos ni nombres de proveedor
- [ ] `code`s nuevos documentados; ninguno cambió de significado sin versionar

**Frontend**
- [ ] Existe catálogo central `code → mensaje`; cero mensajes de error hardcodeados en componentes
- [ ] El `switch` es sobre `code`, nunca sobre texto
- [ ] `correlationId` visible y copiable en 5xx e inesperados; oculto en 4xx de negocio
- [ ] `code` desconocido tiene fallback definido **y** se reporta a observabilidad
- [ ] Cero errores tragados (`catch` vacío, `EMPTY` sin reportar)
- [ ] El input del usuario sobrevive a un error de submit
- [ ] Retry automático solo en GET idempotente
