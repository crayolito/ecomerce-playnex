-- Admin — índice de paginación del listado de clientes (0009).
-- Justificado por EXPLAIN (ANALYZE, BUFFERS) en apply (specs/admin §9): el
-- listado ordena por (created_at DESC, id); sin índice el plan hace
-- Parallel Seq Scan + Sort de toda `users` para devolver 25 filas.
-- Aditiva: solo crea el índice demostrado. Sin columnas nuevas.

-- migrate:up

CREATE INDEX IF NOT EXISTS ix_users_created_at_id ON users (created_at DESC, id);

-- migrate:down

DROP INDEX IF EXISTS ix_users_created_at_id;
