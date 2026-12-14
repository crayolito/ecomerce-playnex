import type { Pool, PoolClient } from "pg";

/**
 * Acceso SQL de configuración de pagos (specs/pagos-config-admin, U4).
 * Solo allowlist de columnas; sin DELETE; el cifrado/descifrado no vive acá.
 */
export type ReadDb = Pick<Pool, "query">;

export type StoredCredentialRow = {
  id: string;
  fieldKey: string;
  valueEnc: Buffer;
  version: number;
  updatedBy: string | null;
  updatedAt: string;
};

type CredentialRowRaw = {
  id: string;
  field_key: string;
  value_enc: Buffer;
  version: number;
  updated_by: string | null;
  updated_at: Date | string;
};

export type QrStatusSummary = {
  status: "published" | "draft" | "none";
  publishedVersion: number | null;
  draftVersion: number | null;
};

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export async function readCredentialRows(
  db: ReadDb,
  methodCode: string,
): Promise<StoredCredentialRow[]> {
  const result = await db.query<CredentialRowRaw>(
    `SELECT id::text AS id, field_key, value_enc, version,
            updated_by::text AS updated_by, updated_at
       FROM payment_method_credentials
      WHERE method_code = $1
      ORDER BY field_key`,
    [methodCode],
  );
  return result.rows.map((row) => ({
    id: row.id,
    fieldKey: row.field_key,
    valueEnc: Buffer.from(row.value_enc),
    version: row.version,
    updatedBy: row.updated_by,
    updatedAt: toIso(row.updated_at),
  }));
}

export async function readQrStatusSummary(
  db: ReadDb,
  methodCode: string,
): Promise<QrStatusSummary> {
  const result = await db.query<{ version: number; status: string }>(
    `SELECT version, status
       FROM payment_qr_versions
      WHERE method_code = $1
      ORDER BY version DESC`,
    [methodCode],
  );
  let publishedVersion: number | null = null;
  let draftVersion: number | null = null;
  for (const row of result.rows) {
    if (row.status === "published" && publishedVersion === null) {
      publishedVersion = row.version;
    }
    if (row.status === "draft" && draftVersion === null) {
      draftVersion = row.version;
    }
  }
  if (publishedVersion !== null) {
    return { status: "published", publishedVersion, draftVersion };
  }
  if (draftVersion !== null) {
    return { status: "draft", publishedVersion: null, draftVersion };
  }
  return { status: "none", publishedVersion: null, draftVersion: null };
}

export async function readSupportEmail(db: ReadDb): Promise<string | null> {
  const result = await db.query<{ support_email: string | null }>(
    `SELECT support_email::text AS support_email
       FROM store_settings WHERE id = true LIMIT 1`,
  );
  const value = result.rows[0]?.support_email?.trim() ?? "";
  return value.length > 0 ? value : null;
}

export type CredentialForUpdate = {
  id: string;
  valueEnc: Buffer;
  version: number;
  updatedAt: string;
};

export async function readCredentialForUpdate(
  client: PoolClient,
  methodCode: string,
  fieldKey: string,
): Promise<CredentialForUpdate | null> {
  const result = await client.query<{
    id: string;
    value_enc: Buffer;
    version: number;
    updated_at: Date | string;
  }>(
    `SELECT id::text AS id, value_enc, version, updated_at
       FROM payment_method_credentials
      WHERE method_code = $1 AND field_key = $2
      FOR UPDATE`,
    [methodCode, fieldKey],
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    id: row.id,
    valueEnc: Buffer.from(row.value_enc),
    version: row.version,
    updatedAt: toIso(row.updated_at),
  };
}

export type UpsertCredentialResult = {
  id: string;
  version: number;
  updatedAt: string;
};

export async function upsertPaymentCredential(
  client: PoolClient,
  input: {
    methodCode: string;
    fieldKey: string;
    valueEnc: Buffer;
    expectedVersion: number;
    actorUserId: string;
    nowIso: string;
  },
): Promise<UpsertCredentialResult | null> {
  if (input.expectedVersion === 0) {
    const inserted = await client.query<{
      id: string;
      version: number;
      updated_at: Date | string;
    }>(
      `INSERT INTO payment_method_credentials
         (method_code, field_key, value_enc, version, updated_by, updated_at)
       VALUES ($1, $2, $3, 1, $4, $5::timestamptz)
       ON CONFLICT (method_code, field_key) DO NOTHING
       RETURNING id::text AS id, version, updated_at`,
      [
        input.methodCode,
        input.fieldKey,
        input.valueEnc,
        input.actorUserId,
        input.nowIso,
      ],
    );
    const row = inserted.rows[0];
    if (!row) return null;
    return { id: row.id, version: row.version, updatedAt: toIso(row.updated_at) };
  }

  const updated = await client.query<{
    id: string;
    version: number;
    updated_at: Date | string;
  }>(
    `UPDATE payment_method_credentials
        SET value_enc = $1,
            version = version + 1,
            updated_by = $2,
            updated_at = $3::timestamptz
      WHERE method_code = $4 AND field_key = $5 AND version = $6
      RETURNING id::text AS id, version, updated_at`,
    [
      input.valueEnc,
      input.actorUserId,
      input.nowIso,
      input.methodCode,
      input.fieldKey,
      input.expectedVersion,
    ],
  );
  const row = updated.rows[0];
  if (!row) return null;
  return { id: row.id, version: row.version, updatedAt: toIso(row.updated_at) };
}

export async function insertAuditLog(
  client: PoolClient,
  input: {
    actorUserId: string;
    action: string;
    entityType: string;
    entityId: string;
    before: unknown;
    after: unknown;
    ip: string | null;
    nowIso: string;
  },
): Promise<string> {
  const result = await client.query<{ id: string }>(
    `INSERT INTO audit_log
       (actor_type, actor_user_id, action, entity_type, entity_id, before, after, ip, created_at)
     VALUES ('user', $1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8::timestamptz)
     RETURNING id::text AS id`,
    [
      input.actorUserId,
      input.action,
      input.entityType,
      input.entityId,
      JSON.stringify(input.before),
      JSON.stringify(input.after),
      input.ip,
      input.nowIso,
    ],
  );
  const id = result.rows[0]?.id;
  if (!id) throw new Error("insertAuditLog: sin id");
  return id;
}

export async function insertEmailJob(
  client: PoolClient,
  input: {
    type: string;
    payload: unknown;
    dedupKey: string;
    nowIso: string;
  },
): Promise<void> {
  await client.query(
    `INSERT INTO jobs (queue, type, payload, run_at, dedup_key)
     VALUES ('email', $1, $2::jsonb, $3::timestamptz, $4)
     ON CONFLICT DO NOTHING`,
    [input.type, JSON.stringify(input.payload), input.nowIso, input.dedupKey],
  );
}
