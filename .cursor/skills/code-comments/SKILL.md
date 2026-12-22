---
name: code-comments
description: "Trigger: docstring, JSDoc, TSDoc, comentarios engañosos o redundantes, TODO/FIXME, review de comentarios, documentación inline. NO cargar solo por escribir código: el piso ya está en la constitución."
license: Apache-2.0
metadata:
  author: kit
  version: "2.0"
---

# Estándar de comentarios en código

Criterio único para todo el código que generes o revises, sin importar si es frontend, backend, infra o scripts. No es "comentar mucho" ni "comentar cero" — es un test de decisión.

## Principio rector

> El comentario explica el **por qué**. El código explica el **qué**.

Si hace falta un comentario para entender **qué** hace una línea, el problema es que el código no es claro — la solución es refactorizar (nombres, funciones más chicas), no añadir texto. Un comentario nunca es excusa para código confuso.

## Test de decisión (aplicar antes de escribir CUALQUIER comentario)

1. ¿Este comentario explica una decisión, no una acción? Si solo describe la acción → bórralo, no lo escribas.
2. ¿El motivo detrás de esta línea es recuperable leyendo solo el código? Si sí → no hace falta comentario.
3. ¿Si borro este comentario mañana, alguien puede repetir un error ya pagado (bug, regresión, decisión de negocio, limitación externa)? Si sí → el comentario se queda.
4. ¿Esto pertenece a una decisión de una sola línea/función, o a un flujo/arquitectura que cruza módulos? Si cruza módulos → no va en comentario, va en documentación externa (ver sección correspondiente).
5. ¿Vas a poder mantener este comentario actualizado cuando el código cambie? Si no estás seguro → mejor no escribirlo. Un comentario incorrecto es peor que ningún comentario.

## Cuándo SÍ comentar

| Categoría | Ejemplo |
|---|---|
| Workaround por bug/limitación externa | `// Safari <16 no soporta :has(), fallback manual abajo` |
| Regla de negocio no obvia | `// No aplica IVA a clientes con exención fiscal activa (ticket FIN-204)` |
| Código no idiomático a propósito | `// Loop manual en vez de map() por límite de memoria en el batch` |
| Fórmula, algoritmo o constante no trivial | `// Coeficientes ITU-R BT.601 para luminancia perceptual` |
| Riesgo de concurrencia / thread-safety | `// No mover: el lock debe adquirirse antes de leer sharedState` |
| Seguridad / validación crítica | `// No remover: previene inyección SQL en el filtro dinámico` |
| Referencia externa (RFC, ticket, doc) | `// Ver RFC 7519 §4.1.4 para el claim exp` |
| Atribución de código copiado | Link a la fuente original (licencia, crédito) |
| TODO/FIXME con contexto accionable | `// TODO: migrar a SDK v2 al salir de beta (JIRA-4521)` |
| Contrato de API pública | Docstring/JSDoc que documenta comportamiento, no implementación |
| Regex no trivial | Explicar qué patrón captura y por qué esa forma |

## Cuándo NO comentar

- Lo que un nombre de variable/función bien elegido ya dice (`getUserById` no necesita `// obtiene el usuario por id`).
- Código obvio (`i++ // incrementa i`).
- Comentarios de autoría/fecha tipo `// modificado por Juan 12/03` — para eso está `git blame`.
- Código muerto comentado en vez de borrado — para eso está el control de versiones.
- Explicaciones largas que compensan una función mal dividida. Si necesitas un párrafo, refactoriza primero.
- Repetir en el comentario lo que ya dice el tipo/firma de la función (en lenguajes tipados, no dupliques el tipo en texto).

**Señal de alerta:** si un archivo tiene muchos comentarios explicando "qué hace esto", el diagnóstico no es "faltan más comentarios" — es que el código necesita refactor.

## Checklist final antes de terminar cualquier tarea de código

- [ ] Ningún comentario describe una acción obvia.
- [ ] Todo comentario que quedó explica un "por qué", no un "qué".
- [ ] Nada de arquitectura/flujo multi-módulo metido en un comentario inline.
- [ ] APIs públicas y funciones exportadas tienen docstring/JSDoc del contrato.
- [ ] TODOs tienen ticket o motivo, no quedaron sueltos.
- [ ] Ningún comentario quedó desactualizado respecto al código que se acaba de cambiar.

Code review, convenciones por stack o comentario vs. ADR → leé `references/criterio-ampliado.md`.
