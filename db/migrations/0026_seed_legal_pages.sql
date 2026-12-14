-- migrate:up

-- Seed mínimo de las páginas legales (specs/paginas-html): borradores con
-- placeholder explícito, sin inventar contenido legal. Sin snapshots.
INSERT INTO content_pages (slug, title, html, status)
VALUES
  ('terminos', 'Términos y condiciones', '<p>Contenido pendiente de aprobación legal.</p>', 'draft'),
  ('privacidad', 'Política de privacidad', '<p>Contenido pendiente de aprobación legal.</p>', 'draft')
ON CONFLICT (slug) DO NOTHING;

-- migrate:down

-- Atómico: si alguna de las dos filas fue editada (título, HTML, versión,
-- estado, puntero o tiene snapshots), aborta sin borrar la otra.
DO $$
DECLARE
  blocked boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1
    FROM content_pages cp
    WHERE cp.slug IN ('terminos', 'privacidad')
      AND (
        cp.version <> 1
        OR cp.status <> 'draft'
        OR cp.published_version_id IS NOT NULL
        OR cp.title <> CASE cp.slug
             WHEN 'terminos' THEN 'Términos y condiciones'
             ELSE 'Política de privacidad'
           END
        OR cp.html <> '<p>Contenido pendiente de aprobación legal.</p>'
        OR EXISTS (
          SELECT 1 FROM content_page_versions v WHERE v.page_id = cp.id
        )
      )
  ) INTO blocked;
  IF blocked THEN
    RAISE EXCEPTION 'rollback_blocked: dump y OK del dev';
  END IF;
  DELETE FROM content_pages WHERE slug IN ('terminos', 'privacidad');
END $$;
