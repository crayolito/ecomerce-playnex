-- migrate:up
-- S6: marca visible PlayNex -> Playnex en datos persistidos.
-- Home (`page_versions` append-only): el publicado con `PlayNex` se archiva y se
-- crea una nueva versión publicada con el contenido reemplazado (mismo schema
-- y versiones preservadas); el borrador existente se actualiza si corresponde.
-- Plantillas activas: se actualiza la fila y se inserta snapshot versionado.

DROP TABLE IF EXISTS _brand_home_published;

CREATE TEMP TABLE _brand_home_published AS
SELECT v.id,
       v.page_id,
       v.version,
       v.schema_version,
       v.content,
       v.created_by,
       v.revision
FROM page_versions v
JOIN storefront_pages p ON p.id = v.page_id
WHERE p.slug = 'home'
  AND v.status = 'published'
  AND v.content::text LIKE '%PlayNex%';

UPDATE page_versions v
SET status = 'archived'
FROM _brand_home_published hp
WHERE v.id = hp.id
  AND v.status = 'published';

INSERT INTO page_versions
  (page_id, version, status, schema_version, content, created_by,
   change_kind, revision, published_at)
SELECT hp.page_id,
       (SELECT COALESCE(MAX(pv.version), hp.version)
        FROM page_versions pv
        WHERE pv.page_id = hp.page_id) + 1,
       'published',
       hp.schema_version,
       replace(hp.content::text, 'PlayNex', 'Playnex')::jsonb,
       hp.created_by,
       'publish',
       hp.revision + 1,
       now()
FROM _brand_home_published hp;

UPDATE page_versions v
SET content = replace(v.content::text, 'PlayNex', 'Playnex')::jsonb,
    revision = v.revision + 1,
    change_kind = 'save'
FROM storefront_pages p
WHERE p.id = v.page_id
  AND p.slug = 'home'
  AND v.status = 'draft'
  AND v.content::text LIKE '%PlayNex%';

DROP TABLE IF EXISTS _brand_home_published;

DROP TABLE IF EXISTS _brand_email_templates;

CREATE TEMP TABLE _brand_email_templates AS
SELECT key,
       version,
       subject,
       body_text,
       body_html,
       variables_schema
FROM email_templates
WHERE is_active = true
  AND (
    subject LIKE '%PlayNex%'
    OR body_text LIKE '%PlayNex%'
    OR body_html LIKE '%PlayNex%'
  );

INSERT INTO email_template_versions
  (template_key, version, subject, body_text, body_html, variables_schema,
   change_kind, restored_from_version, changed_by)
SELECT t.key,
       t.version + 1,
       replace(t.subject, 'PlayNex', 'Playnex'),
       replace(t.body_text, 'PlayNex', 'Playnex'),
       replace(t.body_html, 'PlayNex', 'Playnex'),
       t.variables_schema,
       'publish',
       NULL,
       NULL
FROM _brand_email_templates t;

UPDATE email_templates et
SET subject = replace(et.subject, 'PlayNex', 'Playnex'),
    body_text = replace(et.body_text, 'PlayNex', 'Playnex'),
    body_html = replace(et.body_html, 'PlayNex', 'Playnex'),
    version = et.version + 1,
    updated_at = now()
FROM _brand_email_templates t
WHERE et.key = t.key;

DROP TABLE IF EXISTS _brand_email_templates;

-- migrate:down
-- Migración de datos irreversible sin backup: revertir el reemplazo de marca
-- requeriría distinguir qué apariciones eran originales; no se ejecuta en down.
-- El esquema queda intacto (0059 no altera columnas, constraints ni triggers).
