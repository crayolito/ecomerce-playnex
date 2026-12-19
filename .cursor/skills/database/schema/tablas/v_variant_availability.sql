-- vista: v_variant_availability

-- generado de db/schema.sql (última migración 0040) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE VIEW public.v_variant_availability AS
 SELECT v.id AS variant_id,
    v.product_id,
    (v.is_enabled AND (v.deleted_at IS NULL) AND (p.deleted_at IS NULL) AND (p.status = 'active'::text) AND
        CASE v.fulfillment_type
            WHEN 'own_stock'::text THEN (EXISTS ( SELECT 1
               FROM public.stock_units su
              WHERE ((su.variant_id = v.id) AND (su.status = 'available'::text))))
            WHEN 'manual_chat'::text THEN ((v.stock_quantity IS NULL) OR (v.stock_quantity > 0))
            WHEN 'provider_code'::text THEN COALESCE((pv.is_active AND (pv.missing_since IS NULL) AND ((pv.stock IS NULL) OR (pv.stock > 0)) AND (pv.validation_status = 'valid'::text) AND pa.enabled AND (pa.balance_amount IS NOT NULL) AND (pa.low_balance_threshold IS NOT NULL) AND (pa.balance_amount >= pa.low_balance_threshold) AND ((pv.additional_fields ->> 'is_trial'::text) IS DISTINCT FROM 'true'::text) AND (EXISTS ( SELECT 1
               FROM public.provider_sync_runs r
              WHERE ((r.provider = pv.provider) AND (r.status = 'ok'::text) AND (r.finished_at >= (now() - make_interval(mins => (pa.sync_interval_minutes * pa.stale_after_intervals)))))))), false)
            WHEN 'provider_topup'::text THEN COALESCE((pv.is_active AND (pv.missing_since IS NULL) AND ((pv.stock IS NULL) OR (pv.stock > 0)) AND (pv.validation_status = 'valid'::text) AND pa.enabled AND (pa.balance_amount IS NOT NULL) AND (pa.low_balance_threshold IS NOT NULL) AND (pa.balance_amount >= pa.low_balance_threshold) AND ((pv.additional_fields ->> 'is_trial'::text) IS DISTINCT FROM 'true'::text) AND (EXISTS ( SELECT 1
               FROM public.provider_sync_runs r
              WHERE ((r.provider = pv.provider) AND (r.status = 'ok'::text) AND (r.finished_at >= (now() - make_interval(mins => (pa.sync_interval_minutes * pa.stale_after_intervals)))))))), false)
            ELSE false
        END) AS is_available
   FROM (((public.product_variants v
     JOIN public.products p ON ((p.id = v.product_id)))
     LEFT JOIN public.provider_variants pv ON ((pv.id = v.provider_variant_id)))
     LEFT JOIN public.provider_accounts pa ON ((pa.provider = pv.provider)));
