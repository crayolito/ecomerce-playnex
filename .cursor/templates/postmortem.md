# Postmortem — <incidente> — <fecha>

## Qué pasó (3 líneas, hechos, sin adjetivos)

## Qué gate determinista lo hubiera rechazado (OBLIGATORIO — única pregunta que importa)
Elegí UNA y escribí el cambio concreto. Si ninguna aplica, el mecanismo de fallo no está entendido: volvé a la sección anterior.
- [ ] Señal nueva en `.cursor/sdd.paths.json` → glob/regex:
- [ ] Pregunta nueva en `## Propiedades del cambio` (la exploración (ODD)) → pregunta y consecuencia:
- [ ] Test/gate nuevo en `sdd.receipt.json` → nombre del test y qué afirma:
- [ ] Dato faltante en `database/runtime/topology.md` o `schema/` → cuál:

## Verificación
- El commit que rompió prod, ¿hubiera sido rechazado por el gate nuevo? (correr `node .cursor/scripts/sdd/sdd-gate.mjs` sobre ese rango y pegar la salida)
- ¿Entró con bypass? (`odd/tasks/_bypass.log`)

## Qué NO se hace
Sin párrafos nuevos en reglas/agentes. Sin porcentajes de culpa. Sin checklist para humanos.
