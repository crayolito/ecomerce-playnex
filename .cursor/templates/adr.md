---
status: proposed            # proposed | accepted | deprecated | superseded by decisions/NNNN-x.md
date: YYYY-MM-DD
decision-makers: dev
---
# NNNN — <problema y solución en una línea>

## Contexto y problema
2–3 oraciones. Qué fuerza obliga a decidir ahora. Enlazar `specs/<feature>/explore.md` y el número medido que lo justifica (sin número → no es momento de decidir; ver sdd-propose → Evidencia medida).

## Opciones consideradas
- Opción A
- Opción B
- No hacer nada / seguir con lo simple

## Decisión
Opción elegida: "<A>", porque <criterio que la separa de las otras>.

## Consecuencias
- Bien, porque …
- Mal, porque … (incluye el costo de revertir: qué hay que reescribir/migrar si en 12 meses fue un error)

## Confirmación
Cómo se verifica que se sigue cumpliendo con el tiempo (fitness function): regla de `.dependency-cruiser.cjs`, test de presupuesto, contrato en repo, o "manual" con fecha de revisión.

> Inmutable una vez `accepted`. Cambió la decisión → ADR nuevo con `superseded by`, nunca editar este. Numeración `decisions/NNNN-titulo-con-guiones.md`.
