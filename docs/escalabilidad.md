# Escalabilidad — presupuesto y decisiones (2026-12-10)

> **Alcance:** lineamiento de arquitectura transversal (no feature SDD). Las specs vecinas lo citan; si una spec contradice este doc, gana la spec (regla del repo) y se registra la contradicción acá. Los artefactos SDD viven en `specs/`; este doc es el presupuesto compartido.

## 1. Baseline de aceptación (volumen objetivo)

| Dimensión | Baseline |
|---|---|
| Usuarios registrados | **10 000** |
| Pedidos | **100 000** |
| Variantes de producto | **1 000** |
| Unidades de stock | **50 000** |

El sistema debe sostener esos volúmenes **sin** cambios de arquitectura: los índices correctos y la paginación obligatoria son parte de la definición de hecho de cada feature.

## 2. Reglas obligatorias

1. **Toda lista se pagina en servidor**, sin excepciones: cursor (preferente) u offset acotado. El cliente nunca recibe una tabla entera para paginar en browser.
2. **Límite máximo por página** en toda query listable: el default puede ser cómodo (p. ej. 20–50) pero el **tope está acotado por la app** (p. ej. `LIMIT least($limit, 100)`); un `limit` pedido por el cliente mayor al tope se recorta, nunca se honra.
3. **`EXPLAIN (ANALYZE, BUFFERS)`** obligatorio para toda query listable sobre `orders`/`order_items`/`wallet_ledger`/`deliveries`/`conversations`/`provider_orders`/`jobs`/`stock_units` en la revisión de la fase; el plan debe mostrar **Index Scan** (o Bitmap Heap con filtrado selectivo) sobre índices que ya existen en el esquema, y un costo que no crece lineal con el tamaño de la tabla. Si la query fuerza Seq Scan a volumen, se agrega el índice al diseño (migración aditiva) antes de aprobar.
4. **Nunca se carga todo al cliente** para procesar en memoria: ni conteos exactos sobre tablas grandes (`count(*)` completo solo si la tabla es acotada o con filtro selectivo indexado), ni exportaciones sin cursor, ni "listar todos los X" sin paginación.
5. **Excepción declarada (única):** los **mensajes de un hilo de chat** — es decir, las notas y eventos de **una sola conversación** (`messages`/`conversations` de un pedido) — se cargan completos: una conversación individual es acotada por diseño (nota ≤ 280 chars, acciones tipadas sin hilo libre). **No** se pagina el hilo individual; sí se pagina la lista de conversaciones.
6. **Índices:** toda FK/columna de filtro/sort de listas debe tener índice en el esquema (ya cubierto por `0001`–`0013` para las listas vigentes; nuevas listas ⇒ nuevo índice en la misma migración de la feature).

## 3. Implicaciones por spec (verificación en la próxima revisión de cada una)

| Spec | Listas vigentes | Estado respecto de este doc |
|---|---|---|
| `cuenta` | `/cuenta/ordenes`, `/cuenta/billetera` (ledger), `/cuenta/giftcards` | Conforme: paginado cursor server-side declarado en sus ACs (AC-P3, AC-P7); giftcards con `LIMIT 50` |
| `entrega-chat` | bandeja `/admin/conversaciones`, solicitudes por usuario | Conforme: paginado server-side (U9.4); **el hilo individual de una conversación es la excepción declarada (§2.5)** |
| `admin` | pedidos, reembolsos, clientes, dashboard | Conforme en diseño: colas paginadas en servidor (AC-ORD-7 FIFO paginado); dashboard agrega por consulta, sin `SELECT *` global |
| `checkout` / `pagos-reembolsos` | jobs, colas internas | Conforme: siempre por lotes acotados (`LIMIT` en cada claim) |
| `vemper` | tick de proveedor | Conforme: lotes ≤ 50 con `SKIP LOCKED` |
| `catalogo` / `storefront` | catálogo público, búsqueda | Conforme en diseño: paginación server-side por cursor |
| `specs/ops` | — | **No se toca** (fuera de alcance por encargo) |

**Regla para nuevas specs:** al escribir una lista nueva, declarar en el AC: paginación server-side, tope por página y el índice que la sostiene. Si el diseño propusiera "cargar todo", se enmienda a paginado antes de aprobar.

## 4. Fuera de alcance de este doc

- Sharding/particionado, réplicas de lectura, caché distribuida: **no** se diseñan para el baseline de §1. Si un volumen real supera 10× el baseline, se abre enmienda propia.
- La retención/purga por volumen es tema de cada dueño (`purge_provider_requests` en vemper, `purge_refund_guest_contact` en Pagos).
