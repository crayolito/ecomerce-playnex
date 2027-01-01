# Gate go-live — backups (PlayNexStore)

Requisito constitucional (`data-safety` / Must #11 / AC-A5): **dump diario automático** de PostgreSQL + **retención 7–14 días**, fuera de la misma máquina cuando el destino lo permita.

## Estado actual (2026-12-15)

- **Dirección adoptada por el DEV (2026-12-15, L5):** se adopta la recomendación
  **A/B** — backup gestionado con destino S3-compatible o `pg_dump` cifrado
  off-site — con **prueba de restauración aislada antes del go-live**. La
  infraestructura, el destino y las credenciales concretas los aporta el DEV y
  quedan fuera del alcance del agente.
- **Estado verificado hoy:** no hay backup automático configurado, no hay destino
  declarado (`destination.all` → `[]` al último relevamiento) y no se ejecutó
  prueba de restauración. La decisión previa del 2026-12-13 (sin backups, riesgo
  aceptado) quedó reemplazada en dirección, no en hechos consumados.
- **Gate vigente:** por defecto, mientras el destino no esté declarado/configurado
  y la prueba de restauración no tenga resultado OK, corresponde reportar
  **`GO_LIVE_DATA_BLOCKED`** para go-live con datos reales. Excepción puntual:
  una operación nombrada puede avanzar solo con autorización explícita del dueño
  final y aceptación documentada del riesgo; no marca el checklist como hecho ni
  habilita otros go-live. Las casillas del checklist DEV **no se marcan en nombre
  del DEV**.
- **Excepción E registrada (2026-12-23):** operación nombrada
  `deploy-prod-binance-recarga-catalogo-usd` (variables `BINANCE_SAPI_*` en Dokploy,
  migraciones `0050`–`0052` en `playnex_pgprod` y deploy de `main` `e3a31b5`)
  ejecutada **sin dump/backup previo** por autorización explícita del dueño final
  («go sin backups ni nada», registrada en
  `odd/tasks/deploy-prod-binance-recarga-catalogo-usd.md`). Riesgo de pérdida total
  aceptado; RPO/RTO no definidos. No declara backup, no marca el checklist DEV y no
  habilita otras operaciones.
- **Excepción E registrada (2027-01-01):** operación nombrada
  `deploy-prod-observaciones-ene` (deploy de `main` en Dokploy y configuración
  mínima de pagos/legales en `playnex_pgprod`: QR de `binance_pay` publicado,
  método habilitado y páginas `terminos`/`privacidad` publicadas con el texto
  placeholder existente). Ejecutada **sin dump/backup previo** por autorización
  explícita del dueño final («no quiero dump de nada… no quiero backups ni
  nada… carga con deuda», registrada en
  `odd/tasks/deploy-prod-observaciones-ene.md`). Riesgo de pérdida total
  aceptado; RPO/RTO no definidos. No declara backup, no marca el checklist DEV,
  no habilita otras operaciones y deja como deuda los textos legales
  placeholder pendientes de aprobación legal.
- **Operación registrada (2026-12-29):** `deploy-prod-precios-region-billetera-usd`
  (migraciones `0053`–`0055` y deploy de `main` `ad2d354`), con dump local previo en
  `/root/playnex-dumps` del VPS. Es la mitigación C: no es backup externo, no se
  probó la restauración, no marca el checklist DEV y no habilita otras operaciones.

## Requisito (repo)

| Ítem | Contrato |
|---|---|
| Frecuencia | Dump diario automático |
| Retención | **7–14 días** |
| Destino | Lo define y configura el **DEV** (Dokploy y/o S3-compatible, o `pg_dump` cifrado off-site) |
| Prueba de restauración | Obligatoria antes del go-live con datos reales, en base aislada |
| Llaves / credenciales | **No pasan por el agente.** Nunca en chat, commit, `.env.example` con valor, ni docs del repo |

Este documento **no** inventa un destino concreto, nombres de bucket/job, ni
credenciales. Sin declaración del DEV → el destino se considera **ausente**.

## Opciones (comparación)

| Opción | Control | RPO / RTO | Esfuerzo / costo cualitativo | Dependencias | Restauración |
|---|---|---|---|---|---|
| **A (recomendada)** — backup gestionado de Dokploy a destino S3-compatible con versioning y cifrado en reposo; schedule diario full, retención 7–14 días, destino separado del VPS | Panel de Dokploy + bucket S3-compatible con versioning/cifrado | Dependen del schedule y del gestor; objetivo propuesto RPO ≤24 h y RTO a medir `[NO VERIFICADO]` | Bajo–medio; costo del proveedor S3 `[NO VERIFICADO]` | Cuenta/destino S3-compatible, credenciales y feature de backup de Dokploy disponibles `[NO VERIFICADO]` | Restaurar el último dump en base aislada `playnex_restore_test`, validar y destruir |
| **B** — `pg_dump` programado en host + cifrado (age/GPG) + copia off-site (S3/objeto o `rsync` a host distinto), retención 7–14 días y verificación de integridad | Cron/script propio + monitoreo de fallos + rotación de credenciales/clave de cifrado | Dependen de la periodicidad del cron; RTO manual; objetivo propuesto RPO ≤24 h y RTO por medir `[NO VERIFICADO]` | Medio–alto (cron, monitoreo, credenciales, script); costo de destino/host off-site `[NO VERIFICADO]` | Host con cron, destino off-site separado, gestor de la clave de cifrado y credenciales | Descifrar en host aislado, restaurar en `playnex_restore_test`, validar y destruir |
| **C** — `pg_dump` local en el VPS antes de migraciones destructivas (mitigación mínima actual) | Disco local del mismo VPS | No es backup: se pierde con disco/VPS/corrupción; RPO/RTO indefinidos ante pérdida total | Bajo costo operativo; sin piezas nuevas | El mismo VPS | Solo si el disco/VPS sobrevive; no cubre fallo de disco ni borrado amplio |
| **D** — mantener "sin backups" (riesgo aceptado) | Ninguno | RPO/RTO no definidos / sin recuperación ante pérdida total | Cero esfuerzo; costo cero | Decisión explícita del DEV registrada con fecha, dueño y RPO/RTO aceptados | Imposible ante pérdida del VPS/disco; sigue bloqueando go-live general con `GO_LIVE_DATA_BLOCKED` |
| **E** — excepción única del dueño para una operación nombrada | Ninguno | Riesgo de pérdida total; RPO/RTO no definidos | Cero esfuerzo; costo cero | Autorización explícita del dueño final, alcance exacto, riesgo aceptado y registro en ODD + documentación operativa | No hay recuperación ante pérdida total; no equivale a backup, no completa el checklist ni habilita otros go-live |

## Recomendación

Implementar **A** (o **B** si no se puede habilitar destino/feature en Dokploy)
**antes del go-live con datos reales**, con este objetivo propuesto:

- dump diario automático y **RPO ≤ 24 h**;
- **retención 7–14 días** aplicada en el destino;
- copia **fuera del VPS**, separada de la base y del keyring;
- verificación de integridad de cada dump (`pg_restore --list` o checksum);
- **prueba de restauración** periódica en base aislada `playnex_restore_test` que
  se destruye al terminar;
- credenciales y claves de cifrado del backup en panel/gestor del DEV, nunca en
  repo/chat/docs/`.env.example` con valor; el backup del keyring (S5,
  `docs/ops/keyring-rotation.md`) nunca se co-loca con el dump de la base.

Si el DEV mantiene **D**, actualizar este documento con la decisión firmada
(fecha, dueño, RPO/RTO aceptados) y reflejar que el gate sigue bloqueando datos
reales. La decisión del 2026-12-15 adoptó A/B; falta que el DEV aporte destino,
credenciales, job y prueba de restauración.

## Código de bloqueo

| Código | Cuándo | Efecto |
|---|---|---|
| `GO_LIVE_DATA_BLOCKED` | Destino de backup **no** declarado/configurado por el DEV, o falta la prueba de restauración con resultado OK | Bloquea por defecto el **go-live con datos reales** en verify/archive; una excepción E cubre solo la operación nombrada y registrada, sin cambiar el estado del gate para otras operaciones |

### Qué NO bloquea

- `sdd-gate approve` de spec/design
- Avance de apply de unidades **repo** (docs, migraciones versionadas, harness, etc.)
- Commits y PRs de artefactos sin datos de negocio en prod

Sin destino ni restauración probada = **no** poner datos reales en producción, salvo la excepción E: únicamente la operación expresamente nombrada y registrada puede avanzar. El gate permanece para cualquier otra operación. El apply de Base puede seguir en el repo.

## Checklist DEV (tarea humana — fuera del agente)

El agente **solo** comprueba si el DEV marcó presencia. **Nunca** recibe, genera ni escribe llaves de backup/S3/Dokploy.

Marcá cuando esté hecho (fecha + iniciales del DEV; sin pegar secretos):

- [ ] Destino elegido: A (Dokploy + S3-compatible) **o** B (`pg_dump` cifrado off-site) — sin detallar secretos aquí
- [ ] Job / cron de dump **diario** configurado en ese destino
- [ ] Retención **7–14 días** aplicada en el destino
- [ ] Copia off-site separada del VPS y del keyring; integridad verificable
- [ ] Credenciales y clave de cifrado del backup viven solo en panel ops / secret store del DEV (fuera del repo y del agente)
- [ ] Prueba de restauración aislada ejecutada con resultado OK (fecha: ________ / quién: ________)
- [ ] Declaración DEV: destino **presente** — fecha: ________ / quién: ________

Si **cualquier** casilla de destino/job/retención/restauración queda vacía → verify/archive debe reportar **`GO_LIVE_DATA_BLOCKED`** para go-live de datos. Una excepción E registrada permite únicamente la operación expresamente nombrada; no se marcan casillas ni se considera que el destino está presente.

## Procedimiento de prueba de restauración aislada

Ejecutado por el DEV (o por quien el DEV autorice) en un entorno aislado, nunca
contra producción ni con la base prod montada:

1. Aprovisionar una base PostgreSQL efímera **`playnex_restore_test`** en un
   host/entorno de prueba (mismo motor mayor que producción; credenciales
   desechables, nunca las de prod).
2. Descargar el último dump desde el destino off-site a un directorio temporal
   con permisos restrictivos (`umask 077`). Verificar checksum/integridad y, si
   es `pg_dump -Fc`, ejecutar `pg_restore --list <dump>` **sin restaurar sobre
   prod**.
3. Si la opción es B, descifrar el dump en el entorno aislado usando la clave
   recuperada desde el gestor del DEV (nunca imprimir la clave ni el dump).
4. Restaurar el dump en `playnex_restore_test`. Confirmar que no se tocó
   `playnex_pgprod`.
5. Validar la restauración sin exponer datos personales: número de tablas,
   migraciones aplicadas, conteos agregados y una consulta smoke de negocio
   acordada con el DEV (sin volcar filas con PII).
6. Registrar fecha, responsable y resultado **OK/FALLA** en la bitácora del DEV.
   Si falla, el gate permanece bloqueado y no se marca destino presente.
7. Destruir `playnex_restore_test` y borrar el dump temporal descargado según el
   procedimiento del DEV.

## Relación con borrados

Rollback de esquema (expand-contract / revert PR) **no** revive filas borradas. Para datos, la red de seguridad es el dump. Dump puntual antes de un borrado destructivo del agente: ver `backend-reference/references/data-safety.md` (regla 1). La mitigación mínima **C** (`pg_dump` local antes de migraciones destructivas) se conserva aunque se implemente A o B; no sustituye al backup off-site.

## Referencias

- `docs/ops/postgres-produccion.md` — estado del Postgres de producción y enlace a esta decisión
- `docs/ops/keyring-rotation.md` — respaldo del keyring separado del dump de la DB
- Spec Base AC-A5 / Must #11 — `specs/base/spec.md`
- Notas schema — `.cursor/skills/database/schema/notes.md` (Backups)
