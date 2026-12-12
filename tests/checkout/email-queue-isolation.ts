/**
 * Aislamiento de la cola `email` para los tests del outbox de reembolso.
 *
 * La cola es GLOBAL: `claimRefundEmailJobs` reclama sin filtro de origen
 * (`WHERE queue='email' AND type='pagos.refund_state' … LIMIT 10`), así que en
 * una BD de test compartida por todas las suites puede reclamar jobs ajenos
 * (residuo de una corrida interrumpida o de otra suite) y, con el `LIMIT`
 * saturado, dejar afuera los jobs del propio test. Ese es el flake documentado
 * (`actual: []` / `expected: ['578']`, y `claimed: 10` en vez de 4).
 *
 * Cada caso ya corre en su propia TX: acá se le da un clon efímero de `jobs`
 * con el esquema real (`LIKE … INCLUDING ALL`; la tabla no tiene triggers ni
 * FKs entrantes) y el `search_path` de la TX apunta a ese schema. El worker
 * ejercita el MISMO SQL y sólo ve las filas del caso. Al hacer rollback, el
 * schema desaparece: cero residuo y cero interferencia con otras suites.
 */
import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";

export async function isolateEmailQueue(c: PoolClient): Promise<void> {
  const schema = `email_case_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
  await c.query(`CREATE SCHEMA ${schema}`);
  await c.query(`CREATE TABLE ${schema}.jobs (LIKE public.jobs INCLUDING ALL)`);
  await c.query(`SET LOCAL search_path TO ${schema}, public`);
}
