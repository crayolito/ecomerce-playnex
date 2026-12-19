-- global: extensiones, funciones sin trigger, settings

-- generado de db/schema.sql (última migración 0039) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE EXTENSION IF NOT EXISTS citext WITH SCHEMA public;

COMMENT ON EXTENSION citext IS 'data type for case-insensitive character strings';

ALTER TABLE public.antifraud_events ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.antifraud_events_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

ALTER TABLE public.audit_log ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.audit_log_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE SEQUENCE public.auth_attempt_failures_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE public.auth_attempt_failures_id_seq OWNED BY public.auth_attempt_failures.id;

ALTER TABLE public.jobs ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.jobs_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

ALTER TABLE public.messages ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.messages_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE SEQUENCE public.order_code_seq
    START WITH 1000
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER TABLE public.provider_requests ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.provider_requests_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

ALTER TABLE public.wallet_ledger ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.wallet_ledger_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

ALTER TABLE public.webhook_events ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.webhook_events_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE FUNCTION public.list_price_from_cost(cost_usd numeric, usd_to_bob numeric, commission_pct numeric, step numeric) RETURNS numeric
    LANGUAGE sql IMMUTABLE
    AS $$
  SELECT round_up_to_step(cost_usd * usd_to_bob * (1 + commission_pct / 100), step)
$$;

CREATE FUNCTION public.purge_expired_auth_attempts() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  deleted_count integer;
BEGIN
  DELETE FROM auth_attempt_failures
  WHERE failed_at < now() - interval '24 hours';
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$;

CREATE FUNCTION public.purge_expired_sessions() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  deleted_count integer;
BEGIN
  DELETE FROM sessions
  WHERE (
      (revoked_at IS NOT NULL AND revoked_at < now() - interval '30 days')
      OR (expires_at < now() - interval '30 days')
    );
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$;

CREATE FUNCTION public.purge_expired_user_tokens() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  deleted_count integer;
BEGIN
  DELETE FROM user_tokens
  WHERE (consumed_at IS NOT NULL AND consumed_at < now() - interval '90 days')
     OR (invalidated_at IS NOT NULL AND invalidated_at < now() - interval '30 days')
     OR (consumed_at IS NULL AND invalidated_at IS NULL AND expires_at < now() - interval '30 days');
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$;

CREATE FUNCTION public.purge_provider_requests(max_rows integer DEFAULT 5000) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  deleted_count integer;
BEGIN
  WITH victims AS (
    SELECT id FROM provider_requests
    WHERE created_at < now() - interval '90 days'
    ORDER BY created_at
    LIMIT max_rows
  )
  DELETE FROM provider_requests pr
  USING victims v
  WHERE pr.id = v.id;
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$;

CREATE FUNCTION public.purge_refund_guest_contact() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  purged integer;
BEGIN
  UPDATE refunds
     SET guest_whatsapp = NULL, updated_at = now()
   WHERE guest_whatsapp IS NOT NULL
     AND status IN ('done', 'rejected')
     AND COALESCE(processed_at, updated_at) <= now() - interval '30 days';
  GET DIAGNOSTICS purged = ROW_COUNT;
  RETURN purged;
END;
$$;

CREATE FUNCTION public.purge_webhook_events(max_rows integer DEFAULT 5000) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  n integer;
BEGIN
  WITH victims AS (
    SELECT id FROM webhook_events
    WHERE (processed_at IS NOT NULL OR processing_error IS NOT NULL)
      AND received_at < now() - interval '90 days'
    ORDER BY received_at
    LIMIT max_rows
  )
  DELETE FROM webhook_events w
    USING victims v
  WHERE w.id = v.id;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END;
$$;

CREATE FUNCTION public.round_up_to_step(amount numeric, step numeric) RETURNS numeric
    LANGUAGE sql IMMUTABLE
    AS $$
  SELECT ceil(amount / step) * step
$$;

CREATE FUNCTION public.unit_price(list_price numeric, promo_pct numeric, reseller_pct numeric, cost_bob numeric, min_margin_pct numeric, step numeric) RETURNS numeric
    LANGUAGE sql IMMUTABLE
    AS $$
  SELECT greatest(
    round_up_to_step(list_price * (1 - coalesce(promo_pct, 0) / 100)
                               * (1 - coalesce(reseller_pct, 0) / 100), step),
    CASE WHEN cost_bob IS NULL THEN 0
         ELSE round_up_to_step(cost_bob * (1 + min_margin_pct / 100), step) END
  )
$$;

-- migraciones aplicadas (37): 0001 … 0039
