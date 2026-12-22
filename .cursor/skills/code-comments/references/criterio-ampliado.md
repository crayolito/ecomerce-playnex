# Comentarios — criterio ampliado

> Leer al revisar comentarios existentes, elegir convención por stack o decidir entre comentario y ADR. Índice: `../SKILL.md`.

## Comentarios vs. documentación externa

No son sustitutos, resuelven problemas distintos. No subir de nivel una cosa a la otra.

| | Comentario inline | Documentación externa (README, ADR, wiki) |
|---|---|---|
| Alcance | Una línea, función o bloque puntual | Arquitectura, flujos entre servicios, decisiones de producto |
| Se consulta | Al leer/editar esa línea específica | Al diseñar, onboardear, planear |
| Vida útil | Corta, ligada a esa implementación | Más larga, riesgo de quedar desactualizada sin que nadie lo note |

Regla práctica: decisión de negocio o técnica que afecta a **un módulo puntual** → comentario. Decisión que afecta a **varios servicios, el flujo general o la arquitectura** → ADR o doc externo, no un comentario de 5 líneas al inicio del archivo.

## Convenciones por stack (aplicar la de contexto)

- **Frontend (JS/TS, React, Vue):** JSDoc/TSDoc en hooks, componentes y funciones exportadas. Evitar comentar el JSX obvio; sí comentar efectos secundarios no evidentes en `useEffect`, condiciones de render no triviales, y hacks de CSS/navegador.
- **Backend (Node, Python, Java, Go, etc.):** docstring/Javadoc/Godoc en toda función pública o endpoint. Comentar validaciones de seguridad, contratos de idempotencia, y por qué una query no usa el ORM si aplica.
- **SQL/migraciones:** comentar siempre el motivo de un índice no obvio, un constraint inusual, o una migración destructiva.
- **Infra/IaC:** comentar por qué un recurso tiene una configuración fuera del default (costos, compliance, límites de proveedor).

En todos los casos el test de decisión de arriba manda por encima de la convención del lenguaje — la convención dice *cómo* formatear el comentario, no si hace falta.

## Aplicación en code review

Al revisar comentarios existentes, marcar:
- **Redundante:** repite lo que el código ya dice → sugerir eliminarlo.
- **Desactualizado:** contradice el comportamiento actual del código → bug de documentación, corregir o eliminar.
- **Mal ubicado:** documenta arquitectura/flujo multi-módulo dentro de un comentario de una línea → mover a documento externo.
- **TODO sin contexto:** sin ticket ni motivo → exigir contexto o eliminar antes de mergear a rama principal.
- **Comentario que tapa código complejo:** si el comentario es más largo que el bloque que explica → señalar necesidad de refactor, no aprobar el comentario como solución.
