# Notas de esquema — PlayNex Store

- **Producto:** PlayNex Store (ecommerce).
- **DDL canónico:** `schema.sql` en este directorio — PostgreSQL **v1.1** (billetera / saldo propio).
- **Motor:** PostgreSQL **18** (`uuidv7()` nativo). En versiones anteriores reemplazar `DEFAULT uuidv7()` por `gen_random_uuid()` o generar UUIDv7 en la app.
- **Estado del runtime:** aún **no** hay migraciones versionadas, ORM ni cliente de BD cableados en la app Next. Este archivo es la fuente de verdad del esquema para agentes y diseño; **no** se ejecuta DDL en el ciclo de andamiaje.
- No usar Virtumall ni Prisma como fuente de verdad de este schema.
