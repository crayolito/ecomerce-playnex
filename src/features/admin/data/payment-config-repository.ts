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
    correlationId?: string | null;
  },
): Promise<string> {
  const correlationId =
    typeof input.correlationId === "string" ? input.correlationId.trim() || null : null;
  const result = await client.query<{ id: string }>(
    `INSERT INTO audit_log
       (actor_type, actor_user_id, action, entity_type, entity_id, before, after, ip, created_at, correlation_id)
     VALUES ('user', $1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8::timestamptz, $9)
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
      correlationId,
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

// ---------------------------------------------------------------------------
// QR estático versionado (U5). Allowlist de columnas; sin DELETE; locks y
// transiciones de estado atómicas en TX.
// ---------------------------------------------------------------------------

export type QrVersionStatus = "draft" | "published" | "archived";

export type QrVersionRow = {
  id: string;
  methodCode: string;
  version: number;
  status: QrVersionStatus;
  publicId: string;
  format: string;
  width: number;
  height: number;
  bytes: number;
  sha256: Buffer;
  sha256Hex: string;
  createdBy: string;
  createdAt: string;
  publishedBy: string | null;
  publishedAt: string | null;
  archivedAt: string | null;
};

type QrRowRaw = {
  id: string;
  method_code: string;
  version: number;
  status: string;
  public_id: string;
  format: string;
  width: number;
  height: number;
  bytes: number;
  sha256: Buffer;
  created_by: string;
  created_at: Date | string;
  published_by: string | null;
  published_at: Date | string | null;
  archived_at: Date | string | null;
};

function nullableIso(value: Date | string | null): string | null {
  if (value === null || value === undefined) return null;
  return toIso(value);
}

function toQrRow(row: QrRowRaw): QrVersionRow {
  const sha = Buffer.from(row.sha256);
  return {
    id: row.id,
    methodCode: row.method_code,
    version: row.version,
    status:
      row.status === "published" || row.status === "archived"
        ? row.status
        : "draft",
    publicId: row.public_id,
    format: row.format,
    width: row.width,
    height: row.height,
    bytes: row.bytes,
    sha256: sha,
    sha256Hex: sha.toString("hex"),
    createdBy: row.created_by,
    createdAt: toIso(row.created_at),
    publishedBy: row.published_by,
    publishedAt: nullableIso(row.published_at),
    archivedAt: nullableIso(row.archived_at),
  };
}

const QR_COLUMNS = `id::text AS id, method_code, version, status, public_id, format,
  width, height, bytes, sha256, created_by::text AS created_by, created_at,
  published_by::text AS published_by, published_at, archived_at`;

export async function lockPaymentQrMethod(
  client: PoolClient,
  methodCode: string,
): Promise<void> {
  await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
    `payment_qr:${methodCode}`,
  ]);
}

export async function nextPaymentQrVersion(
  client: PoolClient,
  methodCode: string,
): Promise<number> {
  const result = await client.query<{ next_version: number }>(
    `SELECT COALESCE(MAX(version), 0)::int + 1 AS next_version
       FROM payment_qr_versions WHERE method_code = $1`,
    [methodCode],
  );
  return result.rows[0]?.next_version ?? 1;
}

export async function insertPaymentQrVersion(
  client: PoolClient,
  input: {
    methodCode: string;
    version: number;
    status: QrVersionStatus;
    publicId: string;
    format: string;
    width: number;
    height: number;
    bytes: number;
    sha256: Buffer;
    createdBy: string;
    createdAt: string;
    publishedBy?: string | null;
    publishedAt?: string | null;
  },
): Promise<QrVersionRow> {
  const result = await client.query<QrRowRaw>(
    `INSERT INTO payment_qr_versions
       (method_code, version, status, public_id, format, width, height, bytes,
        sha256, created_by, created_at, published_by, published_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::timestamptz, $12, $13::timestamptz)
     RETURNING ${QR_COLUMNS}`,
    [
      input.methodCode,
      input.version,
      input.status,
      input.publicId,
      input.format,
      input.width,
      input.height,
      input.bytes,
      input.sha256,
      input.createdBy,
      input.createdAt,
      input.publishedBy ?? null,
      input.publishedAt ?? null,
    ],
  );
  return toQrRow(result.rows[0]!);
}

export async function readQrVersionForUpdate(
  client: PoolClient,
  methodCode: string,
  versionId: string,
): Promise<QrVersionRow | null> {
  const result = await client.query<QrRowRaw>(
    `SELECT ${QR_COLUMNS}
       FROM payment_qr_versions
      WHERE id = $1 AND method_code = $2
      FOR UPDATE`,
    [versionId, methodCode],
  );
  const row = result.rows[0];
  return row ? toQrRow(row) : null;
}

export async function readPublishedQrVersionForUpdate(
  client: PoolClient,
  methodCode: string,
): Promise<QrVersionRow | null> {
  const result = await client.query<QrRowRaw>(
    `SELECT ${QR_COLUMNS}
       FROM payment_qr_versions
      WHERE method_code = $1 AND status = 'published'
      ORDER BY version DESC
      LIMIT 1
      FOR UPDATE`,
    [methodCode],
  );
  const row = result.rows[0];
  return row ? toQrRow(row) : null;
}

export async function archivePublishedQrVersion(
  client: PoolClient,
  methodCode: string,
  nowIso: string,
): Promise<QrVersionRow | null> {
  const result = await client.query<QrRowRaw>(
    `UPDATE payment_qr_versions
        SET status = 'archived', archived_at = $2::timestamptz
      WHERE method_code = $1 AND status = 'published'
      RETURNING ${QR_COLUMNS}`,
    [methodCode, nowIso],
  );
  const row = result.rows[0];
  return row ? toQrRow(row) : null;
}

export async function publishQrDraftVersion(
  client: PoolClient,
  input: {
    methodCode: string;
    versionId: string;
    publishedBy: string;
    publishedAt: string;
  },
): Promise<QrVersionRow | null> {
  const result = await client.query<QrRowRaw>(
    `UPDATE payment_qr_versions
        SET status = 'published', published_by = $3, published_at = $4::timestamptz
      WHERE id = $1 AND method_code = $2 AND status = 'draft'
      RETURNING ${QR_COLUMNS}`,
    [input.versionId, input.methodCode, input.publishedBy, input.publishedAt],
  );
  const row = result.rows[0];
  return row ? toQrRow(row) : null;
}

export async function readQrVersionByVersion(
  db: ReadDb,
  methodCode: string,
  version: number,
): Promise<QrVersionRow | null> {
  const result = await db.query<QrRowRaw>(
    `SELECT ${QR_COLUMNS}
       FROM payment_qr_versions
      WHERE method_code = $1 AND version = $2
      LIMIT 1`,
    [methodCode, version],
  );
  const row = result.rows[0];
  return row ? toQrRow(row) : null;
}

export async function readQrVersionById(
  db: ReadDb,
  methodCode: string,
  versionId: string,
): Promise<QrVersionRow | null> {
  const result = await db.query<QrRowRaw>(
    `SELECT ${QR_COLUMNS}
       FROM payment_qr_versions
      WHERE id = $1 AND method_code = $2
      LIMIT 1`,
    [versionId, methodCode],
  );
  const row = result.rows[0];
  return row ? toQrRow(row) : null;
}

export type QrHistoryItem = {
  id: string;
  version: number;
  status: QrVersionStatus;
  createdAt: string;
  publishedAt: string | null;
  archivedAt: string | null;
  createdByLabel: string | null;
  publishedByLabel: string | null;
  sha256Hex: string;
  format: string;
  width: number;
  height: number;
  bytes: number;
};

export type QrHistoryPage = {
  items: QrHistoryItem[];
  nextCursor: number | null;
};

type QrHistoryRaw = QrRowRaw & {
  created_by_email: string | null;
  published_by_email: string | null;
};

export async function listPaymentQrVersionsPage(
  db: ReadDb,
  input: {
    methodCode: string;
    cursorVersion: number | null;
    limit: number;
    maskEmail: (email: string) => string;
  },
): Promise<QrHistoryPage> {
  const result = await db.query<QrHistoryRaw>(
    `SELECT ${QR_COLUMNS
      .split(",")
      .map((col) => `q.${col.trim()}`)
      .join(", ")},
       cu.email::text AS created_by_email,
       pu.email::text AS published_by_email
       FROM payment_qr_versions q
       LEFT JOIN users cu ON cu.id = q.created_by
       LEFT JOIN users pu ON pu.id = q.published_by
      WHERE q.method_code = $1
        AND ($2::int IS NULL OR q.version < $2::int)
      ORDER BY q.version DESC
      LIMIT $3`,
    [input.methodCode, input.cursorVersion, input.limit + 1],
  );
  const rows = result.rows;
  const hasMore = rows.length > input.limit;
  const pageRows = hasMore ? rows.slice(0, input.limit) : rows;
  const items = pageRows.map((row) => {
    const mapped = toQrRow(row);
    return {
      id: mapped.id,
      version: mapped.version,
      status: mapped.status,
      createdAt: mapped.createdAt,
      publishedAt: mapped.publishedAt,
      archivedAt: mapped.archivedAt,
      createdByLabel: row.created_by_email
        ? input.maskEmail(row.created_by_email)
        : null,
      publishedByLabel: row.published_by_email
        ? input.maskEmail(row.published_by_email)
        : null,
      sha256Hex: mapped.sha256Hex,
      format: mapped.format,
      width: mapped.width,
      height: mapped.height,
      bytes: mapped.bytes,
    };
  });
  return {
    items,
    nextCursor:
      hasMore && pageRows.length > 0
        ? pageRows[pageRows.length - 1]!.version
        : null,
  };
}

export async function readLatestQrVersion(
  db: ReadDb,
  methodCode: string,
): Promise<QrVersionRow | null> {
  const result = await db.query<QrRowRaw>(
    `SELECT ${QR_COLUMNS}
       FROM payment_qr_versions
      WHERE method_code = $1
      ORDER BY version DESC
      LIMIT 1`,
    [methodCode],
  );
  const row = result.rows[0];
  return row ? toQrRow(row) : null;
}
