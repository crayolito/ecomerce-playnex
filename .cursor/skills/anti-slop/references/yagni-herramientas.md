# Anti-slop — YAGNI y herramientas

> Leer al discutir si una abstracción se justifica o si el dev quiere una herramienta de detección. Índice: `../SKILL.md`.

## 2. YAGNI y familia — qué pregunta responde cada una

| Regla | Origen | Pregunta en el review |
|---|---|---|
| YAGNI | XP (Beck, Jeffries) | ¿Hay un caso real HOY, o es para "cuando crezca"? |
| DTSTTCPW | XP | ¿Es lo más simple que resuelve el caso de hoy? |
| 4 reglas de Simple Design | Kent Beck | ¿Pasa tests → revela intención → sin duplicación → mínimo de elementos? (en ese orden de prioridad) |
| Rule of Three | Don Roberts, vía Fowler (*Refactoring*) | ¿Esta abstracción tiene 3 usos reales o 1-2? |
| AHA | Kent C. Dodds | ¿Esta abstracción es correcta, o es peor que duplicar? |
| Premature optimization | Knuth, 1974 | ¿Hay medición que justifique la optimización? |

Límite de YAGNI: decisiones caras de revertir (esquema de tabla grande, contrato público, protocolo con terceros) sí merecen diseño anticipado — eso es el diseño (en el documento ODD) + ADR, no especulación. YAGNI se templa ahí, no se ignora.

## 6. Herramientas opcionales (NO son gate por defecto)

- `jscpd` — detección de duplicación, madura. Candidata a gate del recibo si el equipo la adopta.
- `slop-scan` — heurísticas de código generado (catch que loguea y sigue, wrappers pass-through, firmas duplicadas); su modo `delta` falla solo por hallazgos NUEVOS respecto de la rama base, que es lo único útil en un repo existente. Proyecto joven (2026): evaluarlo antes de hacerlo gate.
- `deslop` (CLI sobre el diff, salida JSON) — muy joven (repo de un commit al verificar, 2026-09-22). No usar como gate.

Adoptar cualquiera es dependencia nueva → pedirlo al dev (constitución → Anti-invención). Ninguna reemplaza el paso 1 de la sección 5.
