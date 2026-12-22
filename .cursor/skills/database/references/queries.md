# BD — queries, índices y transacciones

> Leer ANTES de escribir una query, un repository o una transacción. Índice y reglas críticas: `../SKILL.md`.

## Queries — las reglas que evitan la lentitud

### N+1 — el bug de performance #1, y nace en los repositories
```
# MAL — 1 query por la lista + 1 por cada elemento
orders = orderRepo.findByUser(userId)          # 1 query
for order in orders:
    order.items = itemRepo.findByOrder(order)  # N queries

# BIEN — traer la relación en la misma consulta (join / include / $lookup / eager loading según motor)
orders = orderRepo.findByUserWithItems(userId) # 1-2 queries, siempre
```
- Señal de alerta al revisar/escribir un repository: un query dentro de un loop = N+1 casi seguro.

### Índices e higiene
- Lo que se filtra, ordena o joinea con frecuencia, se indexa — incluidas las FK. Pero no indexar "todo por las dudas": cada índice encarece las escrituras (mismo criterio anti-sobreingeniería de la constitución).
- Traer solo las columnas necesarias (conecta con allowlist de lectura, constitución → Seguridad).
- Paginar en la QUERY (`LIMIT/OFFSET`, cursor), no traer todo y cortar en memoria (constitución → API: toda lista se pagina).
- Unicidad de negocio (email único, código único) = constraint en la BD, no solo validación en código: la BD es la última línea contra duplicados en concurrencia.

### Transacciones y concurrencia
- El límite de transacción lo define el caso de uso (Unit of Work, constitución). El repository no abre transacciones por su cuenta.
- Verificar-y-mutar en una sola operación atómica (constitución → Seguridad, TOCTOU). Aplica igual en SQL (`UPDATE ... WHERE`) y en documentos (operaciones atómicas del motor).
- Transacciones cortas: nunca I/O externo (HTTP, email) dentro de una transacción abierta.
