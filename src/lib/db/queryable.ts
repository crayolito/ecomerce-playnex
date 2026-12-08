import type { Pool } from "pg";

/**
 * Contrato mínimo de lectura/escritura que necesitan los módulos de `src/lib`:
 * `Pool` y `PoolClient` lo cumplen. Vive acá porque `src/lib` no puede importar
 * de `src/features` (dependency-cruiser: `compartido-no-importa-features`).
 */
export type Queryable = Pick<Pool, "query">;
