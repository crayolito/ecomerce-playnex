import "server-only";
import type { PoolClient } from "pg";
import { DEFAULT_HOME_CONTENT } from "../../../../data/home-editable";
import type { HomeContent } from "../../../../data/home-editable.types";
import {
  HOME_CONFLICT,
  HOME_INVALID,
  HOME_VERSION_NOT_FOUND,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { contentHash } from "../../shop-home/content/canonical";
import { validateHomeContent } from "../../shop-home/content/validate";
import {
  AdminValidationError,
  auditBeforeAfter,
  type AdminActor,
  type MutationOutcome,
} from "./admin-mutation";
import { validateHomeReferences } from "./home-destinations";
import type {
  PublishHomeInput,
  RestoreHomeVersionInput,
  SaveHomeDraftInput,
} from "./home-schemas";

type PageRow = { id: string };
type VersionRow = {
  id: string;
  version: number;
  revision: number;
  schema_version: number;
  content: unknown;
};

function validationFields(
  errors: readonly { path: string; message: string }[],
): Record<string, string[]> {
  const fields: Record<string, string[]> = {};
  for (const error of errors) {
    const key = error.path.length > 0 ? error.path : "_";
    (fields[key] ??= []).push(error.message);
  }
  return fields;
}

function validateContentOrThrow(raw: unknown): HomeContent {
  const parsed = validateHomeContent(raw);
  if (!parsed.ok) {
    throw new AdminValidationError(validationFields(parsed.errors), HOME_INVALID);
  }
  return parsed.value;
}

function summarize(version: number, revision: number, content: HomeContent) {
  return auditBeforeAfter({
    version,
    revision,
    contentHash: contentHash(content),
    sections: content.sections.map((section) => section.type),
  });
}

function summarizeMaybe(version: number, revision: number, raw: unknown) {
  const parsed = validateHomeContent(raw);
  return parsed.ok ? summarize(version, revision, parsed.value) : null;
}

async function lockHome(client: PoolClient): Promise<{ pageId: string }> {
  const pageResult = await client.query<PageRow>(
    `SELECT id::text AS id FROM storefront_pages WHERE slug = 'home' FOR UPDATE`,
  );
  const page = pageResult.rows[0];
  if (!page) throw new BusinessError(HOME_CONFLICT);
  return { pageId: page.id };
}

async function lockDraft(
  client: PoolClient,
  pageId: string,
): Promise<VersionRow | null> {
  const result = await client.query<VersionRow>(
    `SELECT id::text AS id, version, revision, schema_version, content
     FROM page_versions
     WHERE page_id = $1 AND status = 'draft'
     FOR UPDATE`,
    [pageId],
  );
  return result.rows[0] ?? null;
}

async function lockPublished(
  client: PoolClient,
  pageId: string,
): Promise<VersionRow | null> {
  const result = await client.query<VersionRow>(
    `SELECT id::text AS id, version, revision, schema_version, content
     FROM page_versions
     WHERE page_id = $1 AND status = 'published'
     FOR UPDATE`,
    [pageId],
  );
  return result.rows[0] ?? null;
}

async function createInitialDraft(
  client: PoolClient,
  pageId: string,
  actorUserId: string,
): Promise<VersionRow> {
  const published = await lockPublished(client, pageId);
  let content: HomeContent = DEFAULT_HOME_CONTENT;
  let schemaVersion = 1;
  if (published) {
    const parsed = validateHomeContent(published.content);
    if (parsed.ok) content = parsed.value;
    schemaVersion = published.schema_version;
  }
  const inserted = await client.query<VersionRow>(
    `INSERT INTO page_versions
       (page_id, version, status, schema_version, content, created_by, change_kind, revision)
     SELECT $1::uuid, COALESCE(MAX(version), 0) + 1, 'draft', $3, $4::jsonb, $2::uuid, 'save', 1
     FROM page_versions
     WHERE page_id = $1::uuid
     RETURNING id::text AS id, version, revision, schema_version, content`,
    [pageId, actorUserId, schemaVersion, JSON.stringify(content)],
  );
  return inserted.rows[0]!;
}

export async function saveHomeDraftTx(
  client: PoolClient,
  input: SaveHomeDraftInput,
  actor: AdminActor,
): Promise<MutationOutcome<{ revision: number; savedAt: string }>> {
  const { pageId } = await lockHome(client);
  let draft = await lockDraft(client, pageId);
  if (!draft) {
    if (input.revision !== 1) throw new BusinessError(HOME_CONFLICT);
    draft = await createInitialDraft(client, pageId, actor.userId);
  }
  if (draft.revision !== input.revision) {
    throw new BusinessError(HOME_CONFLICT);
  }

  const content = validateContentOrThrow(input.content);
  await validateHomeReferences(client, content);

  const updated = await client.query<{
    version: number;
    revision: number;
    saved_at: string;
  }>(
    `UPDATE page_versions
     SET content = $1::jsonb,
         revision = revision + 1,
         change_kind = 'save'
     WHERE id = $2 AND status = 'draft' AND revision = $3
     RETURNING version, revision, now()::text AS saved_at`,
    [JSON.stringify(content), draft.id, input.revision],
  );
  const row = updated.rows[0];
  if (!row) throw new BusinessError(HOME_CONFLICT);

  await client.query(
    `UPDATE storefront_pages SET updated_at = now() WHERE id = $1`,
    [pageId],
  );

  return {
    entityId: pageId,
    before: summarizeMaybe(draft.version, draft.revision, draft.content),
    after: summarize(row.version, row.revision, content),
    data: { revision: row.revision, savedAt: row.saved_at },
  };
}

export async function publishHomeTx(
  client: PoolClient,
  input: PublishHomeInput,
  actor: AdminActor,
): Promise<
  MutationOutcome<{ publishedVersion: number; newDraftVersion: number }>
> {
  const { pageId } = await lockHome(client);
  let draft = await lockDraft(client, pageId);
  let initialDraft = false;
  if (!draft) {
    if (input.revision !== 1) throw new BusinessError(HOME_CONFLICT);
    draft = await createInitialDraft(client, pageId, actor.userId);
    initialDraft = true;
  }
  if (draft.revision !== input.revision) {
    throw new BusinessError(HOME_CONFLICT);
  }

  const content = validateContentOrThrow(draft.content);
  await validateHomeReferences(client, content);
  const hash = contentHash(content);
  const published = await lockPublished(client, pageId);
  if (!initialDraft && published) {
    const publishedParsed = validateHomeContent(published.content);
    if (publishedParsed.ok && contentHash(publishedParsed.value) === hash) {
      throw new BusinessError(HOME_CONFLICT);
    }
  }

  if (published) {
    await client.query(
      `UPDATE page_versions SET status = 'archived' WHERE id = $1`,
      [published.id],
    );
  }

  const promoted = await client.query<{ version: number }>(
    `UPDATE page_versions
     SET status = 'published',
         published_at = now(),
         change_kind = 'publish'
     WHERE id = $1
     RETURNING version`,
    [draft.id],
  );
  const publishedVersion = promoted.rows[0]!.version;

  const newDraft = await client.query<{ id: string; version: number }>(
    `INSERT INTO page_versions
       (page_id, version, status, schema_version, content, created_by, change_kind, revision)
     SELECT $1::uuid, COALESCE(MAX(version), 0) + 1, 'draft', $3, $4::jsonb, $2::uuid, 'save', 1
     FROM page_versions
     WHERE page_id = $1::uuid
     RETURNING id::text AS id, version`,
    [pageId, actor.userId, draft.schema_version, JSON.stringify(content)],
  );
  const newDraftVersion = newDraft.rows[0]!.version;

  await client.query(
    `UPDATE storefront_pages SET updated_at = now() WHERE id = $1`,
    [pageId],
  );

  return {
    entityId: pageId,
    before: published
      ? summarizeMaybe(published.version, published.revision, published.content)
      : null,
    after: summarize(publishedVersion, draft.revision, content),
    data: { publishedVersion, newDraftVersion },
  };
}

export async function restoreHomeVersionTx(
  client: PoolClient,
  input: RestoreHomeVersionInput,
  actor: AdminActor,
): Promise<MutationOutcome<{ draftVersion: number; restoredFrom: number }>> {
  const { pageId } = await lockHome(client);
  const draft = await lockDraft(client, pageId);
  if (!draft || draft.revision !== input.revision) {
    throw new BusinessError(HOME_CONFLICT);
  }

  const sourceResult = await client.query<VersionRow>(
    `SELECT id::text AS id, version, revision, schema_version, content
     FROM page_versions
     WHERE page_id = $1 AND version = $2
     FOR UPDATE`,
    [pageId, input.version],
  );
  const source = sourceResult.rows[0];
  if (!source) throw new BusinessError(HOME_VERSION_NOT_FOUND);

  const content = validateContentOrThrow(source.content);
  await validateHomeReferences(client, content);

  await client.query(
    `UPDATE page_versions SET status = 'archived' WHERE id = $1`,
    [draft.id],
  );

  const inserted = await client.query<{ version: number }>(
    `INSERT INTO page_versions
       (page_id, version, status, schema_version, content, created_by,
        change_kind, restored_from_version, revision)
     SELECT $1::uuid, COALESCE(MAX(version), 0) + 1, 'draft', $3, $4::jsonb, $2::uuid,
            'restore', $5, 1
     FROM page_versions
     WHERE page_id = $1::uuid
     RETURNING version`,
    [
      pageId,
      actor.userId,
      source.schema_version,
      JSON.stringify(content),
      source.version,
    ],
  );
  const draftVersion = inserted.rows[0]!.version;

  await client.query(
    `UPDATE storefront_pages SET updated_at = now() WHERE id = $1`,
    [pageId],
  );

  const summary = summarize(draftVersion, 1, content);
  return {
    entityId: pageId,
    before: summarizeMaybe(draft.version, draft.revision, draft.content),
    after: {
      restoredFrom: source.version,
      newDraftVersion: draftVersion,
      revision: summary.revision,
      contentHash: summary.contentHash,
      sections: summary.sections,
    },
    data: { draftVersion, restoredFrom: source.version },
  };
}
