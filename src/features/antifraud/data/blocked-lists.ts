import "server-only";
import type { Queryable } from "../../product-detail/lib/price-fx";

/** Listas de bloqueo nivel B (IP y dominios desechables). */

export async function isIpBlocked(
  db: Queryable,
  ip: string | null,
): Promise<boolean> {
  if (!ip) return false;
  const result = await db.query(
    `SELECT 1 FROM antifraud_blocked_ips WHERE ip = $1::inet LIMIT 1`,
    [ip],
  );
  return (result.rowCount ?? 0) > 0;
}

export async function isDomainBlocked(
  db: Queryable,
  domain: string | null,
): Promise<boolean> {
  if (!domain) return false;
  const result = await db.query(
    `SELECT 1 FROM antifraud_blocked_domains WHERE domain = $1::citext LIMIT 1`,
    [domain],
  );
  return (result.rowCount ?? 0) > 0;
}

export type BlockedIpRow = {
  id: string;
  ip: string;
  reason: string | null;
  createdAt: string;
  createdBy: string | null;
};

export type BlockedDomainRow = {
  id: string;
  domain: string;
  reason: string | null;
  createdAt: string;
  createdBy: string | null;
};

export async function listBlockedIps(
  db: Queryable,
  limit = 100,
): Promise<BlockedIpRow[]> {
  const result = await db.query<BlockedIpRow>(
    `SELECT id, host(ip) AS ip, reason, created_at::text AS "createdAt",
            created_by AS "createdBy"
     FROM antifraud_blocked_ips
     ORDER BY created_at DESC
     LIMIT $1`,
    [limit],
  );
  return result.rows;
}

export async function listBlockedDomains(
  db: Queryable,
  limit = 100,
): Promise<BlockedDomainRow[]> {
  const result = await db.query<BlockedDomainRow>(
    `SELECT id, domain::text AS domain, reason, created_at::text AS "createdAt",
            created_by AS "createdBy"
     FROM antifraud_blocked_domains
     ORDER BY created_at DESC
     LIMIT $1`,
    [limit],
  );
  return result.rows;
}

export async function insertBlockedIp(
  db: Queryable,
  input: { ip: string; reason: string | null; createdBy: string },
): Promise<BlockedIpRow> {
  const result = await db.query<BlockedIpRow>(
    `INSERT INTO antifraud_blocked_ips (ip, reason, created_by)
     VALUES ($1::inet, $2, $3)
     RETURNING id, host(ip) AS ip, reason, created_at::text AS "createdAt",
               created_by AS "createdBy"`,
    [input.ip, input.reason, input.createdBy],
  );
  return result.rows[0];
}

export async function deleteBlockedIp(
  db: Queryable,
  ip: string,
): Promise<BlockedIpRow | null> {
  const result = await db.query<BlockedIpRow>(
    `DELETE FROM antifraud_blocked_ips
     WHERE ip = $1::inet
     RETURNING id, host(ip) AS ip, reason, created_at::text AS "createdAt",
               created_by AS "createdBy"`,
    [ip],
  );
  return result.rows[0] ?? null;
}

export async function insertBlockedDomain(
  db: Queryable,
  input: { domain: string; reason: string | null; createdBy: string },
): Promise<BlockedDomainRow> {
  const result = await db.query<BlockedDomainRow>(
    `INSERT INTO antifraud_blocked_domains (domain, reason, created_by)
     VALUES ($1::citext, $2, $3)
     RETURNING id, domain::text AS domain, reason, created_at::text AS "createdAt",
               created_by AS "createdBy"`,
    [input.domain, input.reason, input.createdBy],
  );
  return result.rows[0];
}

export async function deleteBlockedDomain(
  db: Queryable,
  domain: string,
): Promise<BlockedDomainRow | null> {
  const result = await db.query<BlockedDomainRow>(
    `DELETE FROM antifraud_blocked_domains
     WHERE domain = $1::citext
     RETURNING id, domain::text AS domain, reason, created_at::text AS "createdAt",
               created_by AS "createdBy"`,
    [domain],
  );
  return result.rows[0] ?? null;
}
