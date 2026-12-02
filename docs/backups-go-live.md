# Gate go-live — backups (PlayNexStore)

Requisito constitucional (`data-safety` / Must #11 / AC-A5): **dump diario automático** de PostgreSQL + **retención 7–14 días**, fuera de la misma máquina cuando el destino lo permita.

## Requisito (repo)

| Ítem | Contrato |
|---|---|
| Frecuencia | Dump diario automático |
| Retención | **7–14 días** |
| Destino | Lo define y configura el **DEV** (Dokploy y/o bucket S3-compatible) |
| Llaves / credenciales | **No pasan por el agente.** Nunca en chat, commit, `.env.example` con valor, ni docs del repo |

Este documento **no** inventa un destino concreto ni nombres de bucket/job. Sin declaración del DEV → el destino se considera **ausente**.

## Código de bloqueo

| Código | Cuándo | Efecto |
|---|---|---|
| `GO_LIVE_DATA_BLOCKED` | Destino de backup **no** declarado/configurado por el DEV | Bloquea **go-live con datos reales** en verify/archive |

### Qué NO bloquea

- `sdd-gate approve` de spec/design
- Avance de apply de unidades **repo** (docs, migraciones versionadas, harness, etc.)
- Commits y PRs de artefactos sin datos de negocio en prod

Sin destino = **no** poner datos reales en producción. El apply de Base puede seguir en el repo.

## Checklist DEV (tarea humana — fuera del agente)

El agente **solo** comprueba si el DEV marcó presencia. **Nunca** recibe, genera ni escribe llaves de backup/S3/Dokploy.

Marcá cuando esté hecho (fecha + iniciales del DEV; sin pegar secretos):

- [ ] Destino elegido: Dokploy **y/o** S3-compatible (sin detallar secretos aquí)
- [ ] Job / cron de dump **diario** configurado en ese destino
- [ ] Retención **7–14 días** aplicada en el destino
- [ ] Credenciales viven solo en panel ops / secret store del DEV (fuera del repo y del agente)
- [ ] Declaración DEV: destino **presente** — fecha: ________ / quién: ________

Si **cualquier** casilla de destino/job/retención queda vacía → verify/archive debe reportar **`GO_LIVE_DATA_BLOCKED`** para go-live de datos.

## Relación con borrados

Rollback de esquema (expand-contract / revert PR) **no** revive filas borradas. Para datos, la red de seguridad es el dump. Dump puntual antes de un borrado destructivo del agente: ver `backend-reference/references/data-safety.md` (regla 1).

## Referencias

- Spec Base AC-A5 / Must #11 — `specs/base/spec.md`
- Design paso 8 — `specs/base/design.md` (sección Backups)
- Notas schema — `.cursor/skills/database/schema/notes.md` (Backups)
