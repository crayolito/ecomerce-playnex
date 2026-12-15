# ENMIENDA — `specs/cuenta` V11: el cierre de solicitud expone `closed_by` **y** `closed_by_type`

> **Estado: PENDIENTE — la aplica el DEV cuando resele `specs/cuenta`.** No se aplicó en esta sesión a propósito:
> `specs/cuenta/spec.md` está **sellada** (`sha256:98a01f1861f9`) y editar `spec.md` invalida su aprobación.
> El dueño del contrato de cierre es `specs/entrega-chat` (AC-C17/AC-C18) y ya está corregido ahí; esto es
> solo la redacción espejo de Cuenta.

- **Origen:** corrección de la enmienda 6 de `specs/entrega-chat` (2026-12-12, `db/migrations/0016_entrega_chat_cierre_trazado.sql`).
- **Qué cambia en V11:** donde dice que la pantalla refleja “el estado y `closed_by`”, debe decir que refleja
  **`closed_by_type`** (`customer` | `admin` | `system`) y **`closed_by`** cuando existe.
- **Por qué:** `closed_by` volvió a ser **`uuid` con FK a `users`**; para el invitado por token y para el cierre
  por resolución es `NULL`, así que `closed_by` sola **no alcanza** para mostrar quién cerró. Mostrar
  “quién cerró” leyendo solo `closed_by` produciría “cerró: nadie” en dos de los cuatro casos.
- **Consecuencia en código:** ninguna extra, porque el DTO/lector es de Entrega-Chat y ya expone ambos campos;
  Cuenta solo **renderiza** lo que el puerto devuelve y no inventa estados.
- **Propuesta concreta (reemplazo de la última oración de V11):**

  > **Enmienda 6 de Entrega-Chat (2026-12-10, corregida 2026-12-12):** una solicitud `cerrada` muestra el aviso
  > "Solicitud cerrada" **sin** acciones habilitadas y sin reapertura — la pantalla refleja el estado y quién
  > cerró según `closed_by_type` (`customer`/`admin`/`system`) más `closed_by` cuando hay usuario, tal como lo
  > expone el lector de Entrega-Chat; no inventa estados (AC-C18 del owner).

- **Cómo aplicarla:** editar `specs/cuenta/spec.md` con ese texto y re-sellar
  (`node .cursor/scripts/sdd/sdd-gate.mjs approve specs/cuenta`) en el mismo commit. Se propuso no hacerlo
  ahora para no invalidar un sello ajeno por una frase cosmética.
