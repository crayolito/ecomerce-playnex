\restrict dbmate

-- Dumped from database version 18.7 (Debian 18.7-1.pgdg13+5)
-- Dumped by pg_dump version 18.7 (Ubuntu 18.7-0ubuntu0.26.04.1)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: citext; Type: EXTENSION; Schema: -; Owner: -
--

CREATE EXTENSION IF NOT EXISTS citext WITH SCHEMA public;


--
-- Name: EXTENSION citext; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON EXTENSION citext IS 'data type for case-insensitive character strings';


--
-- Name: enforce_payment_qr_version_immutability(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.enforce_payment_qr_version_immutability() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'payment_qr_versions es append-only: DELETE prohibido';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.method_code IS DISTINCT FROM OLD.method_code
     OR NEW.version IS DISTINCT FROM OLD.version
     OR NEW.public_id IS DISTINCT FROM OLD.public_id
     OR NEW.format IS DISTINCT FROM OLD.format
     OR NEW.width IS DISTINCT FROM OLD.width
     OR NEW.height IS DISTINCT FROM OLD.height
     OR NEW.bytes IS DISTINCT FROM OLD.bytes
     OR NEW.sha256 IS DISTINCT FROM OLD.sha256
     OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'payment_qr_versions: columnas del asset inmutables';
  END IF;
  RETURN NEW;
END;
$$;


--
-- Name: forbid_mutation(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.forbid_mutation() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  RAISE EXCEPTION '% es append-only', TG_TABLE_NAME;
END $$;


--
-- Name: forbid_page_version_mutation(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.forbid_page_version_mutation() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'page_versions es append-only: DELETE no permitido';
  END IF;

  IF OLD.id IS DISTINCT FROM NEW.id
     OR OLD.page_id IS DISTINCT FROM NEW.page_id
     OR OLD.version IS DISTINCT FROM NEW.version
     OR OLD.created_by IS DISTINCT FROM NEW.created_by
     OR OLD.created_at IS DISTINCT FROM NEW.created_at
     OR OLD.schema_version IS DISTINCT FROM NEW.schema_version
     OR OLD.restored_from_version IS DISTINCT FROM NEW.restored_from_version THEN
    RAISE EXCEPTION 'page_versions es append-only: columnas de identidad inmutables';
  END IF;

  IF OLD.status = 'archived' THEN
    RAISE EXCEPTION 'page_versions es append-only: una versión archivada es inmutable';
  END IF;

  IF OLD.status = 'draft' THEN
    IF NEW.status = 'draft' THEN
      RETURN NEW;
    END IF;
    IF NEW.status = 'published' THEN
      IF NEW.published_at IS NULL OR NEW.change_kind <> 'publish' THEN
        RAISE EXCEPTION 'page_versions es append-only: draft->published requiere published_at y change_kind=publish';
      END IF;
      RETURN NEW;
    END IF;
    IF NEW.status = 'archived' THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'page_versions es append-only: transición inválida desde draft';
  END IF;

  IF OLD.status = 'published' THEN
    IF NEW.status <> 'archived'
       OR (to_jsonb(NEW) - 'status') IS DISTINCT FROM (to_jsonb(OLD) - 'status') THEN
      RAISE EXCEPTION 'page_versions es append-only: published solo puede pasar a archived sin otros cambios';
    END IF;
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'page_versions es append-only: estado % no soportado', OLD.status;
END $$;


--
-- Name: purge_expired_auth_attempts(); Type: FUNCTION; Schema: public; Owner: -
--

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


--
-- Name: purge_expired_sessions(); Type: FUNCTION; Schema: public; Owner: -
--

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


--
-- Name: purge_expired_user_tokens(); Type: FUNCTION; Schema: public; Owner: -
--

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


--
-- Name: purge_provider_requests(integer); Type: FUNCTION; Schema: public; Owner: -
--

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


--
-- Name: purge_refund_guest_contact(); Type: FUNCTION; Schema: public; Owner: -
--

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


--
-- Name: purge_webhook_events(integer); Type: FUNCTION; Schema: public; Owner: -
--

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


--
-- Name: round_up_to_step(numeric, numeric); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.round_up_to_step(amount numeric, step numeric) RETURNS numeric
    LANGUAGE sql IMMUTABLE
    AS $$
  SELECT ceil(amount / step) * step
$$;


--
-- Name: set_updated_at(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.set_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END $$;


--
-- Name: touch_conversation(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.touch_conversation() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  UPDATE conversations SET last_message_at = NEW.created_at WHERE id = NEW.conversation_id;
  RETURN NEW;
END $$;


--
-- Name: wallet_apply_entry(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.wallet_apply_entry() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE new_balance numeric;
BEGIN
  IF NEW.amount IS NOT NULL OR NEW.balance_after IS NOT NULL OR NEW.amount_usd IS NULL THEN
    RAISE EXCEPTION 'la billetera opera en USD: los movimientos en Bs ya no se aceptan';
  END IF;
  UPDATE wallets SET balance_usd = balance_usd + NEW.amount_usd
   WHERE user_id = NEW.user_id
   RETURNING balance_usd INTO new_balance;  -- CHECK (balance_usd >= 0) stops overdrafts
  IF NOT FOUND THEN
    RAISE EXCEPTION 'la billetera de % no existe', NEW.user_id;
  END IF;
  NEW.balance_after_usd := new_balance;
  RETURN NEW;
END $$;


--
-- Name: wallet_block_conversion(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.wallet_block_conversion() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  RAISE EXCEPTION 'la conversion de saldos a USD ya se realizo';
END $$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: admin_reauth_proofs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.admin_reauth_proofs (
    id uuid DEFAULT uuidv7() NOT NULL,
    user_id uuid NOT NULL,
    session_id uuid NOT NULL,
    scope text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    consumed_at timestamp with time zone,
    CONSTRAINT ck_admin_reauth_proofs_expiry CHECK ((expires_at > created_at))
);


--
-- Name: antifraud_blocked_domains; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.antifraud_blocked_domains (
    id uuid DEFAULT uuidv7() NOT NULL,
    domain public.citext NOT NULL,
    reason text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: antifraud_blocked_ips; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.antifraud_blocked_ips (
    id uuid DEFAULT uuidv7() NOT NULL,
    ip inet NOT NULL,
    reason text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: antifraud_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.antifraud_events (
    id bigint NOT NULL,
    kind text NOT NULL,
    signal_code text NOT NULL,
    actor_type text NOT NULL,
    actor_user_id uuid,
    meta jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT antifraud_events_actor_type_check CHECK ((actor_type = ANY (ARRAY['system'::text, 'user'::text])))
);


--
-- Name: antifraud_events_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.antifraud_events ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.antifraud_events_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: audit_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.audit_log (
    id bigint NOT NULL,
    actor_type text NOT NULL,
    actor_user_id uuid,
    action text NOT NULL,
    entity_type text NOT NULL,
    entity_id text,
    before jsonb,
    after jsonb,
    ip inet,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    correlation_id text,
    CONSTRAINT audit_log_actor_type_check CHECK ((actor_type = ANY (ARRAY['user'::text, 'system'::text, 'webhook'::text])))
);


--
-- Name: audit_log_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.audit_log ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.audit_log_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: auth_attempt_failures; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.auth_attempt_failures (
    id bigint NOT NULL,
    scope text NOT NULL,
    key_hash bytea NOT NULL,
    failed_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_auth_attempt_failures_key_hash CHECK ((octet_length(key_hash) = 32)),
    CONSTRAINT ck_auth_attempt_failures_scope CHECK (((char_length(scope) >= 1) AND (char_length(scope) <= 64)))
);


--
-- Name: auth_attempt_failures_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.auth_attempt_failures_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: auth_attempt_failures_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.auth_attempt_failures_id_seq OWNED BY public.auth_attempt_failures.id;


--
-- Name: binance_sapi_sync_state; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.binance_sapi_sync_state (
    id boolean DEFAULT true NOT NULL,
    last_success_at timestamp with time zone,
    last_attempt_at timestamp with time zone,
    window_started_at timestamp with time zone,
    calls_in_window integer DEFAULT 0 NOT NULL,
    retry_after_until timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT binance_sapi_sync_state_calls_in_window_check CHECK ((calls_in_window >= 0)),
    CONSTRAINT binance_sapi_sync_state_id_check CHECK (id),
    CONSTRAINT ck_binance_sapi_sync_window CHECK ((((window_started_at IS NULL) AND (calls_in_window = 0)) OR (window_started_at IS NOT NULL)))
);


--
-- Name: categories; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.categories (
    id uuid DEFAULT uuidv7() NOT NULL,
    name text NOT NULL,
    slug text NOT NULL,
    image_public_id text,
    "position" integer DEFAULT 0 NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    description text,
    image_url text,
    icon text DEFAULT 'gift'::text NOT NULL,
    is_home_featured boolean DEFAULT false NOT NULL,
    origin_source text DEFAULT 'unknown'::text NOT NULL,
    origin_provider text,
    CONSTRAINT categories_origin_source_check CHECK ((origin_source = ANY (ARRAY['admin'::text, 'provider'::text, 'unknown'::text]))),
    CONSTRAINT categories_status_check CHECK ((status = ANY (ARRAY['active'::text, 'hidden'::text])))
);


--
-- Name: checkout_device_context; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.checkout_device_context (
    id uuid DEFAULT uuidv7() NOT NULL,
    order_id uuid NOT NULL,
    fingerprint_hash text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT checkout_device_context_fingerprint_hash_check CHECK ((fingerprint_hash ~ '^[0-9a-f]{64}$'::text))
);


--
-- Name: content_page_versions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.content_page_versions (
    id uuid DEFAULT uuidv7() NOT NULL,
    page_id uuid NOT NULL,
    version integer NOT NULL,
    title text NOT NULL,
    html text NOT NULL,
    restored_from_version integer,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT content_page_versions_html_check CHECK ((octet_length(html) <= 131072)),
    CONSTRAINT content_page_versions_restored_from_version_check CHECK (((restored_from_version IS NULL) OR (restored_from_version >= 1))),
    CONSTRAINT content_page_versions_title_check CHECK (((char_length(btrim(title)) >= 1) AND (char_length(btrim(title)) <= 200))),
    CONSTRAINT content_page_versions_version_check CHECK ((version >= 1))
);


--
-- Name: content_pages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.content_pages (
    id uuid DEFAULT uuidv7() NOT NULL,
    slug text NOT NULL,
    title text NOT NULL,
    html text DEFAULT ''::text NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    published_version_id uuid,
    created_by uuid,
    updated_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_content_pages_published_pointer CHECK (((status <> 'published'::text) OR (published_version_id IS NOT NULL))),
    CONSTRAINT content_pages_html_check CHECK ((octet_length(html) <= 131072)),
    CONSTRAINT content_pages_slug_check CHECK (((slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'::text) AND ((char_length(slug) >= 1) AND (char_length(slug) <= 80)))),
    CONSTRAINT content_pages_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'published'::text]))),
    CONSTRAINT content_pages_title_check CHECK (((char_length(btrim(title)) >= 1) AND (char_length(btrim(title)) <= 200))),
    CONSTRAINT content_pages_version_check CHECK ((version >= 1))
);


--
-- Name: conversations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.conversations (
    id uuid DEFAULT uuidv7() NOT NULL,
    user_id uuid,
    guest_email public.citext,
    order_id uuid,
    order_item_id uuid,
    topic text NOT NULL,
    status text DEFAULT 'open'::text NOT NULL,
    access_token_hash bytea,
    last_message_at timestamp with time zone,
    closed_at timestamp with time zone,
    closed_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    note text,
    closed_by_type text,
    CONSTRAINT ck_conv_closed_by_admin CHECK (((closed_by_type IS DISTINCT FROM 'admin'::text) OR (closed_by IS NOT NULL))),
    CONSTRAINT ck_conv_closed_by_type CHECK (((closed_by_type IS NULL) OR (closed_by_type = ANY (ARRAY['customer'::text, 'admin'::text, 'system'::text])))),
    CONSTRAINT ck_conv_issue_needs_order CHECK (((topic <> 'order_issue'::text) OR (order_id IS NOT NULL))),
    CONSTRAINT ck_conv_manual_request_order CHECK (((topic <> 'manual_request'::text) OR (order_id IS NOT NULL))),
    CONSTRAINT ck_conv_note_length CHECK (((note IS NULL) OR ((length(note) >= 1) AND (length(note) <= 280)))),
    CONSTRAINT ck_conv_party CHECK (((user_id IS NOT NULL) OR (guest_email IS NOT NULL))),
    CONSTRAINT conversations_status_check CHECK ((status = ANY (ARRAY['open'::text, 'closed'::text]))),
    CONSTRAINT conversations_topic_check CHECK ((topic = ANY (ARRAY['manual_request'::text, 'order_issue'::text, 'general'::text])))
);


--
-- Name: deliveries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.deliveries (
    id uuid DEFAULT uuidv7() NOT NULL,
    order_item_id uuid NOT NULL,
    source text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    content_enc bytea,
    delivered_by uuid,
    delivered_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_delivery_done CHECK (((status <> 'delivered'::text) OR ((content_enc IS NOT NULL) AND (delivered_at IS NOT NULL)))),
    CONSTRAINT ck_delivery_manual_actor CHECK (((source <> 'admin_manual'::text) OR (status <> 'delivered'::text) OR (delivered_by IS NOT NULL))),
    CONSTRAINT deliveries_source_check CHECK ((source = ANY (ARRAY['own_stock'::text, 'provider'::text, 'admin_manual'::text]))),
    CONSTRAINT deliveries_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'delivered'::text, 'failed'::text])))
);


--
-- Name: email_template_versions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.email_template_versions (
    id uuid DEFAULT uuidv7() NOT NULL,
    template_key text NOT NULL,
    version integer NOT NULL,
    subject text NOT NULL,
    body_text text NOT NULL,
    body_html text NOT NULL,
    variables_schema jsonb NOT NULL,
    change_kind text NOT NULL,
    restored_from_version integer,
    changed_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_email_template_versions_reset_shape CHECK (((change_kind <> 'reset'::text) OR (restored_from_version IS NULL))),
    CONSTRAINT email_template_versions_body_html_check CHECK ((char_length(btrim(body_html)) > 0)),
    CONSTRAINT email_template_versions_body_text_check CHECK (((char_length(btrim(body_text)) >= 1) AND (char_length(btrim(body_text)) <= 20000))),
    CONSTRAINT email_template_versions_change_kind_check CHECK ((change_kind = ANY (ARRAY['publish'::text, 'reset'::text]))),
    CONSTRAINT email_template_versions_restored_from_version_check CHECK (((restored_from_version IS NULL) OR (restored_from_version >= 1))),
    CONSTRAINT email_template_versions_subject_check CHECK ((((char_length(btrim(subject)) >= 1) AND (char_length(btrim(subject)) <= 200)) AND (subject !~ '[\r\n]'::text))),
    CONSTRAINT email_template_versions_version_check CHECK ((version >= 1))
);


--
-- Name: email_templates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.email_templates (
    key text NOT NULL,
    event_type text NOT NULL,
    subject text NOT NULL,
    body_text text NOT NULL,
    body_html text NOT NULL,
    variables_schema jsonb NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_email_templates_key_is_event CHECK ((key = event_type)),
    CONSTRAINT email_templates_body_html_check CHECK ((char_length(btrim(body_html)) > 0)),
    CONSTRAINT email_templates_body_text_check CHECK (((char_length(btrim(body_text)) >= 1) AND (char_length(btrim(body_text)) <= 20000))),
    CONSTRAINT email_templates_event_type_check CHECK ((event_type = ANY (ARRAY['cuenta.email_verify'::text, 'cuenta.password_reset'::text, 'cuenta.google_only'::text, 'cuenta.account_exists'::text, 'pagos.refund_state'::text, 'pedido.manual_pendiente'::text, 'pedido.automatico_listo'::text, 'seguridad.payment_config_changed'::text]))),
    CONSTRAINT email_templates_subject_check CHECK ((((char_length(btrim(subject)) >= 1) AND (char_length(btrim(subject)) <= 200)) AND (subject !~ '[\r\n]'::text))),
    CONSTRAINT email_templates_version_check CHECK ((version >= 1))
);


--
-- Name: exchange_rates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.exchange_rates (
    id uuid DEFAULT uuidv7() NOT NULL,
    base_currency character(3) DEFAULT 'USD'::bpchar NOT NULL,
    quote_currency character(3) DEFAULT 'BOB'::bpchar NOT NULL,
    rate numeric(14,6) NOT NULL,
    note text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT exchange_rates_rate_check CHECK ((rate > (0)::numeric))
);


--
-- Name: fraud_decisions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fraud_decisions (
    id uuid DEFAULT uuidv7() NOT NULL,
    order_id uuid NOT NULL,
    payment_id uuid,
    kind text NOT NULL,
    outcome text,
    score integer,
    signal_codes text[] DEFAULT '{}'::text[] NOT NULL,
    amount_bob numeric(14,2),
    currency character(3),
    amount_original numeric(14,2),
    fx_rate_to_bob numeric(14,6),
    settings_snapshot jsonb DEFAULT '{}'::jsonb NOT NULL,
    actor_type text DEFAULT 'system'::text NOT NULL,
    actor_user_id uuid,
    reason text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_fraud_decisions_actor CHECK ((((actor_type = 'system'::text) AND (actor_user_id IS NULL)) OR ((actor_type = 'user'::text) AND (actor_user_id IS NOT NULL)))),
    CONSTRAINT ck_fraud_decisions_outcome CHECK ((((kind = 'assessment'::text) AND (outcome IS NOT NULL)) OR ((kind = 'skipped'::text) AND (outcome = 'normal'::text)) OR ((kind = 'assessment_failed'::text) AND (outcome = 'retencion'::text)) OR (kind = ANY (ARRAY['delay_released'::text, 'approved'::text, 'rejected'::text])))),
    CONSTRAINT ck_fraud_decisions_reject_reason CHECK (((kind <> 'rejected'::text) OR ((reason IS NOT NULL) AND (length(btrim(reason)) > 0)))),
    CONSTRAINT fraud_decisions_actor_type_check CHECK ((actor_type = ANY (ARRAY['system'::text, 'user'::text]))),
    CONSTRAINT fraud_decisions_amount_bob_check CHECK ((amount_bob >= (0)::numeric)),
    CONSTRAINT fraud_decisions_amount_original_check CHECK ((amount_original >= (0)::numeric)),
    CONSTRAINT fraud_decisions_currency_check CHECK ((currency = ANY (ARRAY['BOB'::bpchar, 'USD'::bpchar]))),
    CONSTRAINT fraud_decisions_fx_rate_to_bob_check CHECK ((fx_rate_to_bob > (0)::numeric)),
    CONSTRAINT fraud_decisions_kind_check CHECK ((kind = ANY (ARRAY['assessment'::text, 'skipped'::text, 'delay_released'::text, 'approved'::text, 'rejected'::text, 'assessment_failed'::text]))),
    CONSTRAINT fraud_decisions_outcome_check CHECK ((outcome = ANY (ARRAY['normal'::text, 'demora'::text, 'retencion'::text]))),
    CONSTRAINT fraud_decisions_score_check CHECK ((score >= 0))
);


--
-- Name: fraud_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fraud_settings (
    id boolean DEFAULT true NOT NULL,
    enabled boolean DEFAULT false NOT NULL,
    high_value_threshold_bob numeric(14,2),
    manual_review_threshold_bob numeric(14,2),
    delay_minutes integer DEFAULT 30 NOT NULL,
    score_delay_at integer DEFAULT 31 NOT NULL,
    score_hold_at integer DEFAULT 51 NOT NULL,
    points_high_value integer DEFAULT 30 NOT NULL,
    points_manual_review integer DEFAULT 20 NOT NULL,
    points_new_account integer DEFAULT 20 NOT NULL,
    points_first_purchase integer DEFAULT 10 NOT NULL,
    points_burst integer DEFAULT 15 NOT NULL,
    points_crypto integer DEFAULT 5 NOT NULL,
    points_ip_blocked integer DEFAULT 0 NOT NULL,
    points_disposable_email integer DEFAULT 0 NOT NULL,
    points_multi_account integer DEFAULT 0 NOT NULL,
    new_account_max_hours integer DEFAULT 24 NOT NULL,
    burst_window_minutes integer DEFAULT 60 NOT NULL,
    burst_count integer DEFAULT 3 NOT NULL,
    block_ip_enabled boolean DEFAULT false NOT NULL,
    block_disposable_email_enabled boolean DEFAULT false NOT NULL,
    multi_account_enabled boolean DEFAULT false NOT NULL,
    fingerprint_enabled boolean DEFAULT false NOT NULL,
    max_accounts_per_ip_24h integer DEFAULT 3 NOT NULL,
    max_accounts_per_fingerprint integer DEFAULT 1 NOT NULL,
    multi_account_window_hours integer DEFAULT 24 NOT NULL,
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    high_value_threshold_usd numeric(14,2),
    manual_review_threshold_usd numeric(14,2),
    CONSTRAINT ck_fraud_bands CHECK ((score_hold_at >= score_delay_at)),
    CONSTRAINT ck_fraud_enable_thresholds CHECK (((enabled = false) OR ((high_value_threshold_usd IS NOT NULL) AND (manual_review_threshold_usd IS NOT NULL) AND (manual_review_threshold_usd >= high_value_threshold_usd)))),
    CONSTRAINT fraud_settings_burst_count_check CHECK ((burst_count > 0)),
    CONSTRAINT fraud_settings_burst_window_minutes_check CHECK ((burst_window_minutes > 0)),
    CONSTRAINT fraud_settings_delay_minutes_check CHECK (((delay_minutes >= 0) AND (delay_minutes <= 1440))),
    CONSTRAINT fraud_settings_high_value_threshold_bob_check CHECK (((high_value_threshold_bob IS NULL) OR (high_value_threshold_bob >= (0)::numeric))),
    CONSTRAINT fraud_settings_high_value_threshold_usd_check CHECK (((high_value_threshold_usd IS NULL) OR (high_value_threshold_usd >= (0)::numeric))),
    CONSTRAINT fraud_settings_id_check CHECK (id),
    CONSTRAINT fraud_settings_manual_review_threshold_bob_check CHECK (((manual_review_threshold_bob IS NULL) OR (manual_review_threshold_bob >= (0)::numeric))),
    CONSTRAINT fraud_settings_manual_review_threshold_usd_check CHECK (((manual_review_threshold_usd IS NULL) OR (manual_review_threshold_usd >= (0)::numeric))),
    CONSTRAINT fraud_settings_max_accounts_per_fingerprint_check CHECK ((max_accounts_per_fingerprint > 0)),
    CONSTRAINT fraud_settings_max_accounts_per_ip_24h_check CHECK ((max_accounts_per_ip_24h > 0)),
    CONSTRAINT fraud_settings_multi_account_window_hours_check CHECK ((multi_account_window_hours > 0)),
    CONSTRAINT fraud_settings_new_account_max_hours_check CHECK ((new_account_max_hours > 0)),
    CONSTRAINT fraud_settings_points_burst_check CHECK ((points_burst >= 0)),
    CONSTRAINT fraud_settings_points_crypto_check CHECK ((points_crypto >= 0)),
    CONSTRAINT fraud_settings_points_disposable_email_check CHECK ((points_disposable_email >= 0)),
    CONSTRAINT fraud_settings_points_first_purchase_check CHECK ((points_first_purchase >= 0)),
    CONSTRAINT fraud_settings_points_high_value_check CHECK ((points_high_value >= 0)),
    CONSTRAINT fraud_settings_points_ip_blocked_check CHECK ((points_ip_blocked >= 0)),
    CONSTRAINT fraud_settings_points_manual_review_check CHECK ((points_manual_review >= 0)),
    CONSTRAINT fraud_settings_points_multi_account_check CHECK ((points_multi_account >= 0)),
    CONSTRAINT fraud_settings_points_new_account_check CHECK ((points_new_account >= 0)),
    CONSTRAINT fraud_settings_score_delay_at_check CHECK ((score_delay_at >= 0)),
    CONSTRAINT fraud_settings_score_hold_at_check CHECK ((score_hold_at >= 0))
);


--
-- Name: idempotency_keys; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.idempotency_keys (
    scope text NOT NULL,
    key text NOT NULL,
    request_hash bytea NOT NULL,
    response jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone NOT NULL
);


--
-- Name: jobs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.jobs (
    id bigint NOT NULL,
    queue text NOT NULL,
    type text NOT NULL,
    payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    run_at timestamp with time zone DEFAULT now() NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    max_attempts integer DEFAULT 8 NOT NULL,
    locked_at timestamp with time zone,
    locked_by text,
    dedup_key text,
    last_error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone,
    CONSTRAINT jobs_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'processing'::text, 'done'::text, 'dead'::text])))
);


--
-- Name: jobs_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.jobs ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.jobs_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.messages (
    id bigint NOT NULL,
    conversation_id uuid NOT NULL,
    sender_type text NOT NULL,
    sender_user_id uuid,
    kind text DEFAULT 'text'::text NOT NULL,
    body text NOT NULL,
    read_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    image_public_id text,
    image_version integer,
    image_width integer,
    image_height integer,
    image_format text,
    image_bytes integer,
    order_item_id uuid,
    delivery_fields jsonb,
    edited_at timestamp with time zone,
    CONSTRAINT ck_messages_shape CHECK ((((kind = 'text'::text) AND ((length(body) >= 1) AND (length(body) <= 4000)) AND (image_public_id IS NULL) AND (image_version IS NULL) AND (image_width IS NULL) AND (image_height IS NULL) AND (image_format IS NULL) AND (image_bytes IS NULL) AND (order_item_id IS NULL) AND (delivery_fields IS NULL)) OR ((kind = 'image'::text) AND ((length(body) >= 0) AND (length(body) <= 4000)) AND (image_public_id IS NOT NULL) AND ((length(image_public_id) >= 1) AND (length(image_public_id) <= 200)) AND (image_version IS NOT NULL) AND (image_version > 0) AND (image_width IS NOT NULL) AND (image_width > 0) AND (image_height IS NOT NULL) AND (image_height > 0) AND (image_format IS NOT NULL) AND (image_format = ANY (ARRAY['jpg'::text, 'jpeg'::text, 'png'::text, 'webp'::text])) AND (image_bytes IS NOT NULL) AND ((image_bytes >= 1) AND (image_bytes <= 5242880)) AND (order_item_id IS NULL) AND (delivery_fields IS NULL)) OR ((kind = 'delivery'::text) AND ((length(body) >= 1) AND (length(body) <= 4000)) AND (order_item_id IS NOT NULL) AND (delivery_fields IS NOT NULL) AND (jsonb_typeof(delivery_fields) = 'object'::text) AND (image_public_id IS NULL) AND (image_version IS NULL) AND (image_width IS NULL) AND (image_height IS NULL) AND (image_format IS NULL) AND (image_bytes IS NULL)))),
    CONSTRAINT ck_msg_admin_sender CHECK (((sender_type <> 'admin'::text) OR (sender_user_id IS NOT NULL))),
    CONSTRAINT messages_kind_check CHECK ((kind = ANY (ARRAY['text'::text, 'image'::text, 'delivery'::text]))),
    CONSTRAINT messages_sender_type_check CHECK ((sender_type = ANY (ARRAY['customer'::text, 'admin'::text, 'system'::text])))
);


--
-- Name: messages_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.messages ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.messages_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: order_access_tokens; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.order_access_tokens (
    id uuid DEFAULT uuidv7() NOT NULL,
    order_id uuid NOT NULL,
    token_hash bytea NOT NULL,
    purpose text DEFAULT 'email_delivery'::text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    revoked_at timestamp with time zone,
    CONSTRAINT ck_order_access_tokens_expiry CHECK ((expires_at > created_at)),
    CONSTRAINT order_access_tokens_purpose_check CHECK ((purpose = 'email_delivery'::text)),
    CONSTRAINT order_access_tokens_token_hash_check CHECK ((octet_length(token_hash) = 32))
);


--
-- Name: order_code_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.order_code_seq
    START WITH 1000
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: order_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.order_items (
    id uuid DEFAULT uuidv7() NOT NULL,
    order_id uuid NOT NULL,
    variant_id uuid NOT NULL,
    product_title text NOT NULL,
    variant_name text NOT NULL,
    fulfillment_type text NOT NULL,
    quantity integer NOT NULL,
    list_price numeric(14,2) NOT NULL,
    promo_discount_pct numeric(5,2) DEFAULT 0 NOT NULL,
    reseller_discount_pct numeric(5,2) DEFAULT 0 NOT NULL,
    unit_price numeric(14,2) NOT NULL,
    line_total numeric(14,2) NOT NULL,
    cost_amount numeric(14,4),
    cost_currency character(3),
    cost_fx_rate numeric(14,6),
    cost_bob numeric(14,2),
    input_data jsonb DEFAULT '{}'::jsonb NOT NULL,
    fulfillment_status text DEFAULT 'pending'::text NOT NULL,
    failure_reason text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_item_line_total CHECK ((line_total = (unit_price * (quantity)::numeric))),
    CONSTRAINT order_items_fulfillment_status_check CHECK ((fulfillment_status = ANY (ARRAY['pending'::text, 'reserved'::text, 'processing'::text, 'awaiting_manual'::text, 'delivered'::text, 'failed'::text, 'cancelled'::text]))),
    CONSTRAINT order_items_fulfillment_type_check CHECK ((fulfillment_type = ANY (ARRAY['own_stock'::text, 'manual_chat'::text, 'provider_code'::text, 'provider_topup'::text]))),
    CONSTRAINT order_items_line_total_check CHECK ((line_total >= (0)::numeric)),
    CONSTRAINT order_items_list_price_check CHECK ((list_price >= (0)::numeric)),
    CONSTRAINT order_items_quantity_check CHECK ((quantity > 0)),
    CONSTRAINT order_items_unit_price_check CHECK ((unit_price >= (0)::numeric))
);


--
-- Name: orders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.orders (
    id uuid DEFAULT uuidv7() NOT NULL,
    public_code text DEFAULT ('PX-'::text || lpad((nextval('public.order_code_seq'::regclass))::text, 6, '0'::text)) NOT NULL,
    user_id uuid,
    guest_email public.citext,
    guest_phone text,
    buyer_type text NOT NULL,
    access_token_hash bytea,
    status text DEFAULT 'pending_payment'::text NOT NULL,
    needs_attention boolean DEFAULT false NOT NULL,
    currency character(3) DEFAULT 'BOB'::bpchar NOT NULL,
    subtotal numeric(14,2) NOT NULL,
    discount_total numeric(14,2) DEFAULT 0 NOT NULL,
    total numeric(14,2) NOT NULL,
    expires_at timestamp with time zone,
    paid_at timestamp with time zone,
    completed_at timestamp with time zone,
    created_ip inet,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    price_audience text NOT NULL,
    fx_rate_to_bob numeric(14,6) NOT NULL,
    origin text DEFAULT 'storefront'::text NOT NULL,
    created_by_admin_id uuid,
    price_region text,
    CONSTRAINT ck_order_buyer CHECK ((((buyer_type = 'guest'::text) AND (user_id IS NULL) AND (guest_email IS NOT NULL)) OR ((buyer_type <> 'guest'::text) AND (user_id IS NOT NULL)))),
    CONSTRAINT ck_order_total CHECK ((total = (subtotal - discount_total))),
    CONSTRAINT ck_orders_currency CHECK ((currency = ANY (ARRAY['BOB'::bpchar, 'USD'::bpchar]))),
    CONSTRAINT ck_orders_fx_rate_to_bob CHECK ((fx_rate_to_bob > (0)::numeric)),
    CONSTRAINT ck_orders_price_audience CHECK ((price_audience = ANY (ARRAY['client'::text, 'reseller'::text]))),
    CONSTRAINT ck_orders_price_region CHECK (((price_region IS NULL) OR (price_region = ANY (ARRAY['bolivia'::text, 'foreign'::text])))),
    CONSTRAINT orders_buyer_type_check CHECK ((buyer_type = ANY (ARRAY['guest'::text, 'customer'::text, 'reseller'::text]))),
    CONSTRAINT orders_discount_total_check CHECK ((discount_total >= (0)::numeric)),
    CONSTRAINT orders_origin_check CHECK ((origin = ANY (ARRAY['storefront'::text, 'admin'::text]))),
    CONSTRAINT orders_status_check CHECK ((status = ANY (ARRAY['pending_payment'::text, 'paid'::text, 'fulfilling'::text, 'completed'::text, 'expired'::text, 'cancelled'::text]))),
    CONSTRAINT orders_subtotal_check CHECK ((subtotal >= (0)::numeric)),
    CONSTRAINT orders_total_check CHECK ((total >= (0)::numeric))
);


--
-- Name: page_versions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.page_versions (
    id uuid DEFAULT uuidv7() NOT NULL,
    page_id uuid NOT NULL,
    version integer NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    schema_version integer DEFAULT 1 NOT NULL,
    content jsonb NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    published_at timestamp with time zone,
    revision integer DEFAULT 1 NOT NULL,
    change_kind text DEFAULT 'save'::text NOT NULL,
    restored_from_version integer,
    CONSTRAINT ck_page_published CHECK (((status <> 'published'::text) OR (published_at IS NOT NULL))),
    CONSTRAINT page_versions_change_kind_check CHECK ((change_kind = ANY (ARRAY['seed'::text, 'save'::text, 'publish'::text, 'restore'::text]))),
    CONSTRAINT page_versions_restored_from_check CHECK (((restored_from_version IS NULL) OR (restored_from_version > 0))),
    CONSTRAINT page_versions_revision_check CHECK ((revision > 0)),
    CONSTRAINT page_versions_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'published'::text, 'archived'::text]))),
    CONSTRAINT page_versions_version_check CHECK ((version > 0))
);


--
-- Name: payment_late_confirmations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.payment_late_confirmations (
    id uuid DEFAULT uuidv7() NOT NULL,
    payment_id uuid NOT NULL,
    order_id uuid NOT NULL,
    reason text NOT NULL,
    source text NOT NULL,
    correlation_id text NOT NULL,
    status text DEFAULT 'open'::text NOT NULL,
    resolved_by uuid,
    resolved_at timestamp with time zone,
    resolution_note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_late_discard_note CHECK (((status <> 'resolved_discarded'::text) OR ((resolution_note IS NOT NULL) AND (btrim(resolution_note) <> ''::text)))),
    CONSTRAINT ck_late_note_len CHECK (((resolution_note IS NULL) OR (char_length(resolution_note) <= 300))),
    CONSTRAINT ck_late_resolution_consistent CHECK ((((status = 'open'::text) AND (resolved_by IS NULL) AND (resolved_at IS NULL) AND (resolution_note IS NULL)) OR ((status <> 'open'::text) AND (resolved_by IS NOT NULL) AND (resolved_at IS NOT NULL)))),
    CONSTRAINT payment_late_confirmations_correlation_id_check CHECK ((btrim(correlation_id) <> ''::text)),
    CONSTRAINT payment_late_confirmations_reason_check CHECK ((reason = ANY (ARRAY['effective_expired'::text, 'order_expired'::text, 'order_cancelled'::text, 'order_not_payable'::text]))),
    CONSTRAINT payment_late_confirmations_source_check CHECK ((source = ANY (ARRAY['webhook'::text, 'poll'::text, 'admin_manual'::text, 'wallet'::text, 'internal'::text]))),
    CONSTRAINT payment_late_confirmations_status_check CHECK ((status = ANY (ARRAY['open'::text, 'resolved_fulfilled_manually'::text, 'resolved_refunded_externally'::text, 'resolved_discarded'::text])))
);


--
-- Name: payment_method_credentials; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.payment_method_credentials (
    id uuid DEFAULT uuidv7() NOT NULL,
    method_code text NOT NULL,
    field_key text NOT NULL,
    value_enc bytea NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT payment_method_credentials_field_key_check CHECK ((field_key ~ '^[a-z][a-z0-9_]{0,63}$'::text)),
    CONSTRAINT payment_method_credentials_version_check CHECK ((version >= 1))
);


--
-- Name: payment_methods; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.payment_methods (
    code text NOT NULL,
    display_name text NOT NULL,
    currency text NOT NULL,
    is_enabled boolean DEFAULT false NOT NULL,
    config jsonb DEFAULT '{}'::jsonb NOT NULL,
    "position" integer DEFAULT 0 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: payment_qr_versions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.payment_qr_versions (
    id uuid DEFAULT uuidv7() NOT NULL,
    method_code text NOT NULL,
    version integer NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    public_id text NOT NULL,
    format text NOT NULL,
    width integer NOT NULL,
    height integer NOT NULL,
    bytes integer NOT NULL,
    sha256 bytea NOT NULL,
    created_by uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    published_by uuid,
    published_at timestamp with time zone,
    archived_at timestamp with time zone,
    CONSTRAINT payment_qr_versions_bytes_check CHECK ((bytes > 0)),
    CONSTRAINT payment_qr_versions_format_check CHECK ((format = ANY (ARRAY['jpg'::text, 'jpeg'::text, 'png'::text]))),
    CONSTRAINT payment_qr_versions_height_check CHECK ((height > 0)),
    CONSTRAINT payment_qr_versions_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'published'::text, 'archived'::text]))),
    CONSTRAINT payment_qr_versions_version_check CHECK ((version >= 1)),
    CONSTRAINT payment_qr_versions_width_check CHECK ((width > 0))
);


--
-- Name: payments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.payments (
    id uuid DEFAULT uuidv7() NOT NULL,
    order_id uuid NOT NULL,
    method_code text NOT NULL,
    status text DEFAULT 'created'::text NOT NULL,
    currency text NOT NULL,
    amount_expected numeric(20,8) NOT NULL,
    amount_received numeric(20,8),
    amount_bob numeric(14,2) NOT NULL,
    rate_to_bob numeric(20,8),
    provider_ref text,
    checkout_url text,
    qr_payload text,
    expires_at timestamp with time zone,
    confirmed_at timestamp with time zone,
    raw_confirmation jsonb,
    failure_reason text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    note_code text,
    CONSTRAINT ck_payment_confirmed CHECK (((status <> 'confirmed'::text) OR ((confirmed_at IS NOT NULL) AND (amount_received IS NOT NULL)))),
    CONSTRAINT ck_payment_late_confirmed CHECK (((status <> 'late_confirmed'::text) OR ((confirmed_at IS NOT NULL) AND (amount_received IS NOT NULL)))),
    CONSTRAINT ck_payments_note_code_format CHECK (((note_code IS NULL) OR (note_code ~ '^[ABCDEFGHJKMNPQRSTVWXYZ23456789]{5}$'::text))),
    CONSTRAINT payments_amount_expected_check CHECK ((amount_expected > (0)::numeric)),
    CONSTRAINT payments_status_check CHECK ((status = ANY (ARRAY['created'::text, 'pending'::text, 'confirmed'::text, 'failed'::text, 'expired'::text, 'mismatch'::text, 'late_confirmed'::text])))
);


--
-- Name: product_categories; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.product_categories (
    product_id uuid NOT NULL,
    category_id uuid NOT NULL,
    "position" integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: product_images; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.product_images (
    id uuid DEFAULT uuidv7() NOT NULL,
    product_id uuid NOT NULL,
    public_id text NOT NULL,
    version integer,
    width integer,
    height integer,
    format text,
    is_cover boolean DEFAULT false NOT NULL,
    "position" integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    provider_product_image_id uuid
);


--
-- Name: product_variants; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.product_variants (
    id uuid DEFAULT uuidv7() NOT NULL,
    product_id uuid NOT NULL,
    name text NOT NULL,
    fulfillment_type text NOT NULL,
    provider_variant_id uuid,
    price_mode text NOT NULL,
    list_price numeric(14,2) NOT NULL,
    commission_pct numeric(7,2),
    cost_amount numeric(14,4),
    cost_currency character(3),
    discount_pct numeric(5,2),
    input_schema jsonb DEFAULT '[]'::jsonb NOT NULL,
    is_enabled boolean DEFAULT false NOT NULL,
    "position" integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    price_client_bob_mode text DEFAULT 'manual'::text NOT NULL,
    price_client_bob_amount numeric(14,2),
    price_client_bob_margin_pct numeric(8,4),
    price_client_usd_mode text DEFAULT 'manual'::text NOT NULL,
    price_client_usd_amount numeric(14,2),
    price_client_usd_margin_pct numeric(8,4),
    price_reseller_bob_mode text DEFAULT 'manual'::text NOT NULL,
    price_reseller_bob_amount numeric(14,2),
    price_reseller_bob_margin_pct numeric(8,4),
    price_reseller_usd_mode text DEFAULT 'manual'::text NOT NULL,
    price_reseller_usd_amount numeric(14,2),
    price_reseller_usd_margin_pct numeric(8,4),
    stock_quantity integer,
    price_base_mode text DEFAULT 'manual'::text NOT NULL,
    price_base_usd numeric(14,2),
    markup_bolivia_client_pct numeric(8,4) DEFAULT 0 NOT NULL,
    markup_bolivia_reseller_pct numeric(8,4) DEFAULT 0 NOT NULL,
    markup_foreign_client_pct numeric(8,4) DEFAULT 0 NOT NULL,
    markup_foreign_reseller_pct numeric(8,4) DEFAULT 0 NOT NULL,
    CONSTRAINT ck_price_base CHECK ((((price_base_mode = 'manual'::text) AND ((price_base_usd IS NULL) OR (price_base_usd >= (0)::numeric))) OR ((price_base_mode = 'derived'::text) AND (price_base_usd IS NULL)))),
    CONSTRAINT ck_price_client_bob_amount CHECK (((price_client_bob_amount IS NULL) OR (price_client_bob_amount >= (0)::numeric))),
    CONSTRAINT ck_price_client_bob_margin CHECK (((price_client_bob_margin_pct IS NULL) OR (price_client_bob_margin_pct >= (0)::numeric))),
    CONSTRAINT ck_price_client_bob_mode CHECK ((price_client_bob_mode = ANY (ARRAY['manual'::text, 'derived'::text]))),
    CONSTRAINT ck_price_client_usd_amount CHECK (((price_client_usd_amount IS NULL) OR (price_client_usd_amount >= (0)::numeric))),
    CONSTRAINT ck_price_client_usd_margin CHECK (((price_client_usd_margin_pct IS NULL) OR (price_client_usd_margin_pct >= (0)::numeric))),
    CONSTRAINT ck_price_client_usd_mode CHECK ((price_client_usd_mode = ANY (ARRAY['manual'::text, 'derived'::text]))),
    CONSTRAINT ck_price_markups CHECK ((((markup_bolivia_client_pct >= (0)::numeric) AND (markup_bolivia_client_pct <= (1000)::numeric)) AND ((markup_bolivia_reseller_pct >= (0)::numeric) AND (markup_bolivia_reseller_pct <= (1000)::numeric)) AND ((markup_foreign_client_pct >= (0)::numeric) AND (markup_foreign_client_pct <= (1000)::numeric)) AND ((markup_foreign_reseller_pct >= (0)::numeric) AND (markup_foreign_reseller_pct <= (1000)::numeric)))),
    CONSTRAINT ck_price_reseller_bob_amount CHECK (((price_reseller_bob_amount IS NULL) OR (price_reseller_bob_amount >= (0)::numeric))),
    CONSTRAINT ck_price_reseller_bob_margin CHECK (((price_reseller_bob_margin_pct IS NULL) OR (price_reseller_bob_margin_pct >= (0)::numeric))),
    CONSTRAINT ck_price_reseller_bob_mode CHECK ((price_reseller_bob_mode = ANY (ARRAY['manual'::text, 'derived'::text]))),
    CONSTRAINT ck_price_reseller_usd_amount CHECK (((price_reseller_usd_amount IS NULL) OR (price_reseller_usd_amount >= (0)::numeric))),
    CONSTRAINT ck_price_reseller_usd_margin CHECK (((price_reseller_usd_margin_pct IS NULL) OR (price_reseller_usd_margin_pct >= (0)::numeric))),
    CONSTRAINT ck_price_reseller_usd_mode CHECK ((price_reseller_usd_mode = ANY (ARRAY['manual'::text, 'derived'::text]))),
    CONSTRAINT ck_variant_cost_pair CHECK (((cost_amount IS NULL) = (cost_currency IS NULL))),
    CONSTRAINT ck_variant_provider_link CHECK ((((fulfillment_type = ANY (ARRAY['provider_code'::text, 'provider_topup'::text])) AND (provider_variant_id IS NOT NULL)) OR ((fulfillment_type = ANY (ARRAY['own_stock'::text, 'manual_chat'::text])) AND (provider_variant_id IS NULL)))),
    CONSTRAINT product_variants_commission_pct_check CHECK ((commission_pct >= (0)::numeric)),
    CONSTRAINT product_variants_cost_amount_check CHECK ((cost_amount >= (0)::numeric)),
    CONSTRAINT product_variants_cost_currency_check CHECK ((cost_currency = ANY (ARRAY['USD'::bpchar, 'BOB'::bpchar]))),
    CONSTRAINT product_variants_discount_pct_check CHECK (((discount_pct > (0)::numeric) AND (discount_pct < (100)::numeric))),
    CONSTRAINT product_variants_fulfillment_type_check CHECK ((fulfillment_type = ANY (ARRAY['own_stock'::text, 'manual_chat'::text, 'provider_code'::text, 'provider_topup'::text]))),
    CONSTRAINT product_variants_list_price_check CHECK ((list_price >= (0)::numeric)),
    CONSTRAINT product_variants_price_mode_check CHECK ((price_mode = ANY (ARRAY['fixed'::text, 'commission'::text]))),
    CONSTRAINT product_variants_stock_quantity_check CHECK (((stock_quantity IS NULL) OR (stock_quantity >= 0)))
);


--
-- Name: products; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.products (
    id uuid DEFAULT uuidv7() NOT NULL,
    category_id uuid,
    title text NOT NULL,
    slug text NOT NULL,
    description text,
    requirements text,
    instructions text,
    is_featured boolean DEFAULT false NOT NULL,
    "position" integer DEFAULT 0 NOT NULL,
    status text DEFAULT 'hidden'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    is_new boolean DEFAULT false NOT NULL,
    description_html text,
    requirements_html text,
    requirements_title text,
    instructions_html text,
    instructions_title text,
    manual_fulfillment_type text,
    cover_category_id uuid,
    input_schema jsonb DEFAULT '[]'::jsonb NOT NULL,
    CONSTRAINT ck_products_input_schema_array CHECK ((jsonb_typeof(input_schema) = 'array'::text)),
    CONSTRAINT ck_products_manual_fulfillment_type CHECK (((manual_fulfillment_type IS NULL) OR (manual_fulfillment_type = ANY (ARRAY['account_pool'::text, 'code_pool'::text, 'manual_topup'::text])))),
    CONSTRAINT products_description_html_check CHECK ((octet_length(description_html) <= 20480)),
    CONSTRAINT products_instructions_html_check CHECK (((instructions_html IS NULL) OR (octet_length(instructions_html) <= 20480))),
    CONSTRAINT products_instructions_title_check CHECK (((instructions_title IS NULL) OR ((char_length(btrim(instructions_title)) >= 1) AND (char_length(btrim(instructions_title)) <= 120)))),
    CONSTRAINT products_requirements_html_check CHECK (((requirements_html IS NULL) OR (octet_length(requirements_html) <= 20480))),
    CONSTRAINT products_requirements_title_check CHECK (((requirements_title IS NULL) OR ((char_length(btrim(requirements_title)) >= 1) AND (char_length(btrim(requirements_title)) <= 120)))),
    CONSTRAINT products_status_check CHECK ((status = ANY (ARRAY['active'::text, 'hidden'::text])))
);


--
-- Name: provider_accounts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.provider_accounts (
    provider text NOT NULL,
    display_name text NOT NULL,
    enabled boolean DEFAULT false NOT NULL,
    cost_currency text DEFAULT 'USD'::text NOT NULL,
    credits_usd_rate numeric(14,6),
    balance_amount numeric(14,4),
    low_balance_threshold numeric(14,4),
    balance_checked_at timestamp with time zone,
    low_balance_alerted_at timestamp with time zone,
    sync_interval_minutes integer DEFAULT 120 NOT NULL,
    stale_after_intervals integer DEFAULT 3 NOT NULL,
    has_webhooks boolean DEFAULT false NOT NULL,
    idempotency_window_seconds integer,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    breaker_failure_threshold integer DEFAULT 5 NOT NULL,
    breaker_consecutive_failures integer DEFAULT 0 NOT NULL,
    breaker_opened_at timestamp with time zone,
    breaker_probe_at timestamp with time zone,
    breaker_probe_ok_at timestamp with time zone,
    max_orders_per_minute integer,
    max_order_age_minutes integer DEFAULT 1440 NOT NULL,
    CONSTRAINT ck_provider_accounts_rate CHECK (((cost_currency <> 'CREDITS'::text) OR (credits_usd_rate IS NOT NULL))),
    CONSTRAINT provider_accounts_breaker_failure_threshold_check CHECK ((breaker_failure_threshold > 0)),
    CONSTRAINT provider_accounts_cost_currency_check CHECK ((cost_currency = ANY (ARRAY['USD'::text, 'CREDITS'::text]))),
    CONSTRAINT provider_accounts_credits_usd_rate_check CHECK (((credits_usd_rate IS NULL) OR (credits_usd_rate > (0)::numeric))),
    CONSTRAINT provider_accounts_idempotency_window_seconds_check CHECK (((idempotency_window_seconds IS NULL) OR (idempotency_window_seconds > 0))),
    CONSTRAINT provider_accounts_max_order_age_minutes_check CHECK ((max_order_age_minutes > 0)),
    CONSTRAINT provider_accounts_max_orders_per_minute_check CHECK (((max_orders_per_minute IS NULL) OR (max_orders_per_minute > 0))),
    CONSTRAINT provider_accounts_provider_check CHECK ((provider ~ '^[a-z][a-z0-9_]{1,31}$'::text)),
    CONSTRAINT provider_accounts_stale_after_intervals_check CHECK (((stale_after_intervals >= 1) AND (stale_after_intervals <= 24))),
    CONSTRAINT provider_accounts_sync_interval_minutes_check CHECK (((sync_interval_minutes >= 30) AND (sync_interval_minutes <= 480)))
);


--
-- Name: provider_categories; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.provider_categories (
    provider text NOT NULL,
    external_id text NOT NULL,
    name text NOT NULL,
    slug text,
    state boolean,
    product_count integer,
    last_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT provider_categories_product_count_check CHECK (((product_count IS NULL) OR (product_count >= 0)))
);


--
-- Name: provider_orders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.provider_orders (
    id uuid DEFAULT uuidv7() NOT NULL,
    order_item_id uuid NOT NULL,
    provider text NOT NULL,
    attempt_no integer DEFAULT 1 NOT NULL,
    idempotency_key text NOT NULL,
    external_order_id text,
    status text DEFAULT 'pending'::text NOT NULL,
    cost_total_usd numeric(14,4),
    request_payload jsonb,
    response_payload jsonb,
    correlation_id text,
    last_error text,
    retry_count integer DEFAULT 0 NOT NULL,
    next_retry_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT provider_orders_attempt_no_check CHECK ((attempt_no > 0)),
    CONSTRAINT provider_orders_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'processing'::text, 'completed'::text, 'failed'::text, 'unknown'::text, 'requires_action'::text])))
);


--
-- Name: provider_product_images; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.provider_product_images (
    id uuid DEFAULT uuidv7() NOT NULL,
    provider text NOT NULL,
    external_product_id text NOT NULL,
    image_key text NOT NULL,
    source_url text NOT NULL,
    image_hash text,
    image_public_id text,
    version integer,
    width integer,
    height integer,
    format text,
    last_attempt_at timestamp with time zone,
    retry_after timestamp with time zone,
    last_error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT provider_product_images_hash_format CHECK (((image_hash IS NULL) OR (image_hash ~ '^[0-9a-f]{64}$'::text))),
    CONSTRAINT provider_product_images_image_key_check CHECK ((image_key = ANY (ARRAY['square'::text, 'rectangular'::text, 'smallSquare'::text]))),
    CONSTRAINT provider_product_images_public_id_requires_hash CHECK (((image_public_id IS NULL) OR (image_hash IS NOT NULL)))
);


--
-- Name: provider_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.provider_requests (
    id bigint NOT NULL,
    provider_order_id uuid,
    provider text NOT NULL,
    method text NOT NULL,
    endpoint text NOT NULL,
    status_code integer,
    duration_ms integer,
    correlation_id text,
    error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: provider_requests_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.provider_requests ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.provider_requests_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: provider_sync_runs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.provider_sync_runs (
    id uuid DEFAULT uuidv7() NOT NULL,
    provider text NOT NULL,
    status text DEFAULT 'running'::text NOT NULL,
    items_seen integer,
    items_changed integer,
    balance numeric(14,2),
    error text,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone,
    trigger text DEFAULT 'cron'::text NOT NULL,
    requested_by uuid,
    CONSTRAINT provider_sync_runs_status_check CHECK ((status = ANY (ARRAY['running'::text, 'ok'::text, 'failed'::text]))),
    CONSTRAINT provider_sync_runs_trigger_check CHECK ((trigger = ANY (ARRAY['cron'::text, 'manual'::text])))
);


--
-- Name: provider_variants; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.provider_variants (
    id uuid DEFAULT uuidv7() NOT NULL,
    provider text NOT NULL,
    external_price_id text NOT NULL,
    external_product_id text,
    external_title text,
    external_name text,
    currency character(3) DEFAULT 'USD'::bpchar NOT NULL,
    cost numeric(14,4) NOT NULL,
    stock integer,
    is_active boolean DEFAULT true NOT NULL,
    additional_fields jsonb,
    raw jsonb,
    last_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    missing_since timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    image_public_id text,
    image_hash text,
    cost_source_amount numeric(14,4),
    cost_source_currency text,
    category_external_ids text[] DEFAULT '{}'::text[] NOT NULL,
    validation_status text DEFAULT 'pending'::text NOT NULL,
    validation_reasons jsonb DEFAULT '[]'::jsonb NOT NULL,
    validated_at timestamp with time zone,
    CONSTRAINT provider_variants_cost_check CHECK ((cost >= (0)::numeric)),
    CONSTRAINT provider_variants_stock_check CHECK ((stock >= 0)),
    CONSTRAINT provider_variants_validation_status_check CHECK ((validation_status = ANY (ARRAY['valid'::text, 'invalid'::text, 'pending'::text])))
);


--
-- Name: refunds; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.refunds (
    id uuid DEFAULT uuidv7() NOT NULL,
    order_id uuid NOT NULL,
    payment_id uuid NOT NULL,
    order_item_id uuid,
    conversation_id uuid,
    amount_bob numeric(14,2) NOT NULL,
    destination text DEFAULT 'wallet'::text NOT NULL,
    status text DEFAULT 'requested'::text NOT NULL,
    reason text,
    external_ref text,
    requested_by uuid,
    processed_by uuid,
    processed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    guest_whatsapp text,
    approved_by uuid,
    approved_at timestamp with time zone,
    amount_usd numeric(14,2),
    CONSTRAINT ck_refund_approved CHECK (((status <> 'approved'::text) OR ((approved_by IS NOT NULL) AND (approved_at IS NOT NULL)))),
    CONSTRAINT ck_refund_done CHECK (((status <> 'done'::text) OR ((processed_by IS NOT NULL) AND (processed_at IS NOT NULL)))),
    CONSTRAINT ck_refund_guest_whatsapp_e164 CHECK (((guest_whatsapp IS NULL) OR (guest_whatsapp ~ '^\+[1-9][0-9]{7,14}$'::text))),
    CONSTRAINT ck_refund_status CHECK ((status = ANY (ARRAY['requested'::text, 'approved'::text, 'done'::text, 'rejected'::text]))),
    CONSTRAINT refunds_amount_bob_check CHECK ((amount_bob > (0)::numeric)),
    CONSTRAINT refunds_amount_usd_check CHECK ((amount_usd > (0)::numeric)),
    CONSTRAINT refunds_destination_check CHECK ((destination = ANY (ARRAY['wallet'::text, 'original_method'::text])))
);


--
-- Name: registration_ip_observations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.registration_ip_observations (
    id uuid DEFAULT uuidv7() NOT NULL,
    user_id uuid NOT NULL,
    ip inet NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: schema_migrations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.schema_migrations (
    version character varying NOT NULL
);


--
-- Name: sessions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sessions (
    id uuid DEFAULT uuidv7() NOT NULL,
    user_id uuid NOT NULL,
    token_hash bytea NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    last_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    revoked_at timestamp with time zone
);


--
-- Name: site_theme; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.site_theme (
    id boolean DEFAULT true NOT NULL,
    color_brand text NOT NULL,
    color_bg text NOT NULL,
    color_surface text NOT NULL,
    color_text text NOT NULL,
    color_muted text NOT NULL,
    color_action text NOT NULL,
    color_success text NOT NULL,
    color_warning text NOT NULL,
    color_danger text NOT NULL,
    font_key text NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT site_theme_color_action_check CHECK ((color_action ~ '^#[0-9a-f]{6}$'::text)),
    CONSTRAINT site_theme_color_bg_check CHECK ((color_bg ~ '^#[0-9a-f]{6}$'::text)),
    CONSTRAINT site_theme_color_brand_check CHECK ((color_brand ~ '^#[0-9a-f]{6}$'::text)),
    CONSTRAINT site_theme_color_danger_check CHECK ((color_danger ~ '^#[0-9a-f]{6}$'::text)),
    CONSTRAINT site_theme_color_muted_check CHECK ((color_muted ~ '^#[0-9a-f]{6}$'::text)),
    CONSTRAINT site_theme_color_success_check CHECK ((color_success ~ '^#[0-9a-f]{6}$'::text)),
    CONSTRAINT site_theme_color_surface_check CHECK ((color_surface ~ '^#[0-9a-f]{6}$'::text)),
    CONSTRAINT site_theme_color_text_check CHECK ((color_text ~ '^#[0-9a-f]{6}$'::text)),
    CONSTRAINT site_theme_color_warning_check CHECK ((color_warning ~ '^#[0-9a-f]{6}$'::text)),
    CONSTRAINT site_theme_font_key_check CHECK ((font_key = ANY (ARRAY['sora'::text, 'inter'::text, 'manrope'::text]))),
    CONSTRAINT site_theme_id_check CHECK (id),
    CONSTRAINT site_theme_version_check CHECK ((version >= 1))
);


--
-- Name: site_theme_versions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.site_theme_versions (
    id uuid DEFAULT uuidv7() NOT NULL,
    version integer NOT NULL,
    color_brand text NOT NULL,
    color_bg text NOT NULL,
    color_surface text NOT NULL,
    color_text text NOT NULL,
    color_muted text NOT NULL,
    color_action text NOT NULL,
    color_success text NOT NULL,
    color_warning text NOT NULL,
    color_danger text NOT NULL,
    font_key text NOT NULL,
    change_kind text NOT NULL,
    restored_from_version integer,
    changed_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_site_theme_versions_restore CHECK (((change_kind = 'restore'::text) = (restored_from_version IS NOT NULL))),
    CONSTRAINT ck_site_theme_versions_restore_prev CHECK (((restored_from_version IS NULL) OR (restored_from_version < version))),
    CONSTRAINT site_theme_versions_change_kind_check CHECK ((change_kind = ANY (ARRAY['publish'::text, 'restore'::text, 'reset'::text]))),
    CONSTRAINT site_theme_versions_color_action_check CHECK ((color_action ~ '^#[0-9a-f]{6}$'::text)),
    CONSTRAINT site_theme_versions_color_bg_check CHECK ((color_bg ~ '^#[0-9a-f]{6}$'::text)),
    CONSTRAINT site_theme_versions_color_brand_check CHECK ((color_brand ~ '^#[0-9a-f]{6}$'::text)),
    CONSTRAINT site_theme_versions_color_danger_check CHECK ((color_danger ~ '^#[0-9a-f]{6}$'::text)),
    CONSTRAINT site_theme_versions_color_muted_check CHECK ((color_muted ~ '^#[0-9a-f]{6}$'::text)),
    CONSTRAINT site_theme_versions_color_success_check CHECK ((color_success ~ '^#[0-9a-f]{6}$'::text)),
    CONSTRAINT site_theme_versions_color_surface_check CHECK ((color_surface ~ '^#[0-9a-f]{6}$'::text)),
    CONSTRAINT site_theme_versions_color_text_check CHECK ((color_text ~ '^#[0-9a-f]{6}$'::text)),
    CONSTRAINT site_theme_versions_color_warning_check CHECK ((color_warning ~ '^#[0-9a-f]{6}$'::text)),
    CONSTRAINT site_theme_versions_font_key_check CHECK ((font_key = ANY (ARRAY['sora'::text, 'inter'::text, 'manrope'::text]))),
    CONSTRAINT site_theme_versions_version_check CHECK ((version >= 1))
);


--
-- Name: stock_import_batches; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.stock_import_batches (
    id uuid DEFAULT uuidv7() NOT NULL,
    variant_id uuid NOT NULL,
    filename text,
    total_rows integer DEFAULT 0 NOT NULL,
    valid_rows integer DEFAULT 0 NOT NULL,
    rejected_rows integer DEFAULT 0 NOT NULL,
    errors jsonb,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: stock_units; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.stock_units (
    id uuid DEFAULT uuidv7() NOT NULL,
    variant_id uuid NOT NULL,
    batch_id uuid,
    payload_enc bytea NOT NULL,
    content_hash bytea NOT NULL,
    status text DEFAULT 'available'::text NOT NULL,
    order_item_id uuid,
    reserved_until timestamp with time zone,
    delivered_at timestamp with time zone,
    void_reason text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_stock_reserved_ttl CHECK (((status <> 'reserved'::text) OR (reserved_until IS NOT NULL))),
    CONSTRAINT ck_stock_status_link CHECK ((((status = ANY (ARRAY['available'::text, 'void'::text])) AND (order_item_id IS NULL)) OR ((status = ANY (ARRAY['reserved'::text, 'delivered'::text])) AND (order_item_id IS NOT NULL)))),
    CONSTRAINT stock_units_status_check CHECK ((status = ANY (ARRAY['available'::text, 'reserved'::text, 'delivered'::text, 'void'::text])))
);


--
-- Name: store_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.store_settings (
    id boolean DEFAULT true NOT NULL,
    reseller_discount_pct numeric(5,2) DEFAULT 0 NOT NULL,
    default_commission_pct numeric(7,2) DEFAULT 0 NOT NULL,
    min_margin_pct numeric(7,2) DEFAULT 0 NOT NULL,
    price_rounding_step numeric(6,2) DEFAULT 0.50 NOT NULL,
    provider_low_balance_usd numeric(14,2),
    low_stock_threshold integer DEFAULT 3 NOT NULL,
    reservation_ttl_minutes integer DEFAULT 15 NOT NULL,
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    manual_fulfillment_alert_minutes integer DEFAULT 20 NOT NULL,
    support_email public.citext,
    support_whatsapp text,
    default_currency character(3) DEFAULT 'BOB'::bpchar NOT NULL,
    CONSTRAINT ck_settings_manual_alert_minutes CHECK (((manual_fulfillment_alert_minutes >= 15) AND (manual_fulfillment_alert_minutes <= 30))),
    CONSTRAINT ck_settings_support_whatsapp_e164 CHECK (((support_whatsapp IS NULL) OR (support_whatsapp ~ '^\+[1-9][0-9]{7,14}$'::text))),
    CONSTRAINT store_settings_default_commission_pct_check CHECK ((default_commission_pct >= (0)::numeric)),
    CONSTRAINT store_settings_default_currency_check CHECK ((default_currency = ANY (ARRAY['BOB'::bpchar, 'USD'::bpchar]))),
    CONSTRAINT store_settings_id_check CHECK (id),
    CONSTRAINT store_settings_low_stock_threshold_check CHECK ((low_stock_threshold >= 0)),
    CONSTRAINT store_settings_min_margin_pct_check CHECK ((min_margin_pct >= (0)::numeric)),
    CONSTRAINT store_settings_price_rounding_step_check CHECK ((price_rounding_step > (0)::numeric)),
    CONSTRAINT store_settings_reseller_discount_pct_check CHECK (((reseller_discount_pct >= (0)::numeric) AND (reseller_discount_pct < (100)::numeric))),
    CONSTRAINT store_settings_reservation_ttl_minutes_check CHECK ((reservation_ttl_minutes > 0))
);


--
-- Name: storefront_pages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.storefront_pages (
    id uuid DEFAULT uuidv7() NOT NULL,
    slug text NOT NULL,
    title text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: user_device_fingerprints; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_device_fingerprints (
    id uuid DEFAULT uuidv7() NOT NULL,
    user_id uuid NOT NULL,
    fingerprint_hash text NOT NULL,
    first_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    last_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT user_device_fingerprints_fingerprint_hash_check CHECK ((fingerprint_hash ~ '^[0-9a-f]{64}$'::text))
);


--
-- Name: user_identities; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_identities (
    id uuid DEFAULT uuidv7() NOT NULL,
    user_id uuid NOT NULL,
    provider text NOT NULL,
    provider_subject text NOT NULL,
    email_at_provider public.citext NOT NULL,
    email_verified boolean NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT user_identities_provider_check CHECK ((provider = 'google'::text))
);


--
-- Name: user_tokens; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_tokens (
    id uuid DEFAULT uuidv7() NOT NULL,
    user_id uuid NOT NULL,
    purpose text NOT NULL,
    token_hash bytea NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    consumed_at timestamp with time zone,
    invalidated_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_user_tokens_consumed_after_created CHECK (((consumed_at IS NULL) OR (consumed_at >= created_at))),
    CONSTRAINT ck_user_tokens_invalidated_after_created CHECK (((invalidated_at IS NULL) OR (invalidated_at >= created_at))),
    CONSTRAINT ck_user_tokens_terminal_exclusive CHECK (((consumed_at IS NULL) OR (invalidated_at IS NULL))),
    CONSTRAINT user_tokens_purpose_check CHECK ((purpose = ANY (ARRAY['email_verify'::text, 'password_reset'::text])))
);


--
-- Name: users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.users (
    id uuid DEFAULT uuidv7() NOT NULL,
    email public.citext NOT NULL,
    password_hash text,
    full_name text,
    phone text,
    role text DEFAULT 'customer'::text NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    reseller_authorized_by uuid,
    reseller_authorized_at timestamp with time zone,
    email_verified_at timestamp with time zone,
    last_login_at timestamp with time zone,
    anonymized_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    avatar text,
    CONSTRAINT ck_reseller_authorized CHECK (((role <> 'reseller'::text) OR ((reseller_authorized_by IS NOT NULL) AND (reseller_authorized_at IS NOT NULL)))),
    CONSTRAINT ck_reseller_not_self CHECK ((reseller_authorized_by IS DISTINCT FROM id)),
    CONSTRAINT users_avatar_check CHECK (((avatar IS NULL) OR (((char_length(avatar) >= 1) AND (char_length(avatar) <= 500)) AND (avatar ~~ '/michis/michi%'::text)))),
    CONSTRAINT users_role_check CHECK ((role = ANY (ARRAY['customer'::text, 'reseller'::text, 'admin'::text]))),
    CONSTRAINT users_status_check CHECK ((status = ANY (ARRAY['active'::text, 'suspended'::text])))
);


--
-- Name: v_variant_availability; Type: VIEW; Schema: public; Owner: -
--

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


--
-- Name: wallet_ledger; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.wallet_ledger (
    id bigint NOT NULL,
    user_id uuid NOT NULL,
    entry_type text NOT NULL,
    amount numeric(14,2),
    balance_after numeric(14,2),
    refund_id uuid,
    order_id uuid,
    payment_id uuid,
    idempotency_key text NOT NULL,
    note text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    topup_id uuid,
    amount_usd numeric(14,2),
    balance_after_usd numeric(14,2),
    conversion_source_bob numeric(14,2),
    conversion_fx_rate numeric(14,6),
    CONSTRAINT ck_ledger_conversion CHECK ((((entry_type = 'currency_conversion'::text) AND (conversion_source_bob IS NOT NULL) AND (conversion_source_bob > (0)::numeric) AND (conversion_fx_rate IS NOT NULL) AND (conversion_fx_rate > (0)::numeric)) OR ((entry_type <> 'currency_conversion'::text) AND (conversion_source_bob IS NULL) AND (conversion_fx_rate IS NULL)))),
    CONSTRAINT ck_ledger_currency CHECK ((((amount IS NOT NULL) AND (balance_after IS NOT NULL) AND (amount_usd IS NULL) AND (balance_after_usd IS NULL) AND (entry_type <> 'currency_conversion'::text)) OR ((amount_usd IS NOT NULL) AND (balance_after_usd IS NOT NULL) AND (balance_after_usd >= (0)::numeric) AND (amount IS NULL) AND (balance_after IS NULL)))),
    CONSTRAINT ck_ledger_refs CHECK ((((entry_type <> 'refund_credit'::text) OR (refund_id IS NOT NULL)) AND ((entry_type <> ALL (ARRAY['purchase_debit'::text, 'purchase_reversal'::text])) OR (payment_id IS NOT NULL)) AND ((entry_type <> 'topup_credit'::text) OR (topup_id IS NOT NULL)) AND ((entry_type <> 'admin_adjustment'::text) OR ((note IS NOT NULL) AND (created_by IS NOT NULL))))),
    CONSTRAINT ck_ledger_sign CHECK ((((entry_type = ANY (ARRAY['refund_credit'::text, 'purchase_reversal'::text, 'topup_credit'::text, 'currency_conversion'::text])) AND (COALESCE(amount_usd, amount) > (0)::numeric)) OR ((entry_type = 'purchase_debit'::text) AND (COALESCE(amount_usd, amount) < (0)::numeric)) OR (entry_type = 'admin_adjustment'::text))),
    CONSTRAINT wallet_ledger_amount_check CHECK ((amount <> (0)::numeric)),
    CONSTRAINT wallet_ledger_amount_usd_check CHECK ((amount_usd <> (0)::numeric)),
    CONSTRAINT wallet_ledger_entry_type_check CHECK ((entry_type = ANY (ARRAY['refund_credit'::text, 'purchase_debit'::text, 'purchase_reversal'::text, 'admin_adjustment'::text, 'topup_credit'::text, 'currency_conversion'::text])))
);


--
-- Name: wallet_ledger_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.wallet_ledger ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.wallet_ledger_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: wallet_topups; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.wallet_topups (
    id uuid DEFAULT uuidv7() NOT NULL,
    user_id uuid NOT NULL,
    amount_bob numeric(14,2) NOT NULL,
    base_usdt numeric(14,2) NOT NULL,
    amount_usdt_expected numeric(20,8) NOT NULL,
    fx_rate_to_bob numeric(20,8) NOT NULL,
    note_code text NOT NULL,
    status text DEFAULT 'created'::text NOT NULL,
    provider_ref text,
    token_hash text NOT NULL,
    raw_confirmation jsonb,
    failure_reason text,
    review_reason text,
    reviewed_by uuid,
    reviewed_at timestamp with time zone,
    created_ip inet,
    expires_at timestamp with time zone NOT NULL,
    confirmed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_wallet_topups_confirmed CHECK (((status <> ALL (ARRAY['confirmed'::text, 'late_confirmed'::text])) OR ((confirmed_at IS NOT NULL) AND (provider_ref IS NOT NULL)))),
    CONSTRAINT ck_wallet_topups_mismatch CHECK (((status <> 'mismatch'::text) OR ((failure_reason IS NOT NULL) AND (btrim(failure_reason) <> ''::text)))),
    CONSTRAINT ck_wallet_topups_note_code_format CHECK ((note_code ~ '^[ABCDEFGHJKMNPQRSTVWXYZ23456789]{5}$'::text)),
    CONSTRAINT ck_wallet_topups_rejected CHECK (((status <> 'rejected'::text) OR ((failure_reason IS NOT NULL) AND (btrim(failure_reason) <> ''::text)))),
    CONSTRAINT ck_wallet_topups_review CHECK (((status <> 'review'::text) OR ((review_reason IS NOT NULL) AND (btrim(review_reason) <> ''::text)))),
    CONSTRAINT ck_wallet_topups_reviewed CHECK (((reviewed_by IS NULL) OR (status = ANY (ARRAY['confirmed'::text, 'late_confirmed'::text, 'rejected'::text])))),
    CONSTRAINT ck_wallet_topups_status CHECK ((status = ANY (ARRAY['created'::text, 'pending'::text, 'confirmed'::text, 'late_confirmed'::text, 'expired'::text, 'mismatch'::text, 'review'::text, 'rejected'::text]))),
    CONSTRAINT wallet_topups_amount_bob_check CHECK ((amount_bob > (0)::numeric)),
    CONSTRAINT wallet_topups_amount_usdt_expected_check CHECK ((amount_usdt_expected > (0)::numeric)),
    CONSTRAINT wallet_topups_base_usdt_check CHECK ((base_usdt > (0)::numeric)),
    CONSTRAINT wallet_topups_fx_rate_to_bob_check CHECK ((fx_rate_to_bob > (0)::numeric))
);


--
-- Name: wallets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.wallets (
    user_id uuid NOT NULL,
    balance numeric(14,2) DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    balance_usd numeric(14,2) DEFAULT 0 NOT NULL,
    CONSTRAINT wallets_balance_check CHECK ((balance >= (0)::numeric)),
    CONSTRAINT wallets_balance_usd_check CHECK ((balance_usd >= (0)::numeric))
);


--
-- Name: webhook_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.webhook_events (
    id bigint NOT NULL,
    source text NOT NULL,
    event_id text NOT NULL,
    event_type text,
    payment_id uuid,
    provider_order_id uuid,
    received_at timestamp with time zone DEFAULT now() NOT NULL,
    processed_at timestamp with time zone,
    processing_error text,
    body_sha256 bytea NOT NULL,
    body_bytes integer,
    body_redacted jsonb
);


--
-- Name: webhook_events_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.webhook_events ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.webhook_events_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: auth_attempt_failures id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.auth_attempt_failures ALTER COLUMN id SET DEFAULT nextval('public.auth_attempt_failures_id_seq'::regclass);


--
-- Name: admin_reauth_proofs admin_reauth_proofs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.admin_reauth_proofs
    ADD CONSTRAINT admin_reauth_proofs_pkey PRIMARY KEY (id);


--
-- Name: antifraud_blocked_domains antifraud_blocked_domains_domain_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.antifraud_blocked_domains
    ADD CONSTRAINT antifraud_blocked_domains_domain_key UNIQUE (domain);


--
-- Name: antifraud_blocked_domains antifraud_blocked_domains_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.antifraud_blocked_domains
    ADD CONSTRAINT antifraud_blocked_domains_pkey PRIMARY KEY (id);


--
-- Name: antifraud_blocked_ips antifraud_blocked_ips_ip_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.antifraud_blocked_ips
    ADD CONSTRAINT antifraud_blocked_ips_ip_key UNIQUE (ip);


--
-- Name: antifraud_blocked_ips antifraud_blocked_ips_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.antifraud_blocked_ips
    ADD CONSTRAINT antifraud_blocked_ips_pkey PRIMARY KEY (id);


--
-- Name: antifraud_events antifraud_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.antifraud_events
    ADD CONSTRAINT antifraud_events_pkey PRIMARY KEY (id);


--
-- Name: audit_log audit_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_log
    ADD CONSTRAINT audit_log_pkey PRIMARY KEY (id);


--
-- Name: auth_attempt_failures auth_attempt_failures_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.auth_attempt_failures
    ADD CONSTRAINT auth_attempt_failures_pkey PRIMARY KEY (id);


--
-- Name: binance_sapi_sync_state binance_sapi_sync_state_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.binance_sapi_sync_state
    ADD CONSTRAINT binance_sapi_sync_state_pkey PRIMARY KEY (id);


--
-- Name: categories categories_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.categories
    ADD CONSTRAINT categories_pkey PRIMARY KEY (id);


--
-- Name: checkout_device_context checkout_device_context_order_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.checkout_device_context
    ADD CONSTRAINT checkout_device_context_order_id_key UNIQUE (order_id);


--
-- Name: checkout_device_context checkout_device_context_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.checkout_device_context
    ADD CONSTRAINT checkout_device_context_pkey PRIMARY KEY (id);


--
-- Name: refunds ck_refund_item_not_null; Type: CHECK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE public.refunds
    ADD CONSTRAINT ck_refund_item_not_null CHECK ((order_item_id IS NOT NULL)) NOT VALID;


--
-- Name: content_page_versions content_page_versions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.content_page_versions
    ADD CONSTRAINT content_page_versions_pkey PRIMARY KEY (id);


--
-- Name: content_pages content_pages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.content_pages
    ADD CONSTRAINT content_pages_pkey PRIMARY KEY (id);


--
-- Name: conversations conversations_access_token_hash_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.conversations
    ADD CONSTRAINT conversations_access_token_hash_key UNIQUE (access_token_hash);


--
-- Name: conversations conversations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.conversations
    ADD CONSTRAINT conversations_pkey PRIMARY KEY (id);


--
-- Name: deliveries deliveries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.deliveries
    ADD CONSTRAINT deliveries_pkey PRIMARY KEY (id);


--
-- Name: email_template_versions email_template_versions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_template_versions
    ADD CONSTRAINT email_template_versions_pkey PRIMARY KEY (id);


--
-- Name: email_templates email_templates_event_type_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_templates
    ADD CONSTRAINT email_templates_event_type_key UNIQUE (event_type);


--
-- Name: email_templates email_templates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_templates
    ADD CONSTRAINT email_templates_pkey PRIMARY KEY (key);


--
-- Name: exchange_rates exchange_rates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exchange_rates
    ADD CONSTRAINT exchange_rates_pkey PRIMARY KEY (id);


--
-- Name: fraud_decisions fraud_decisions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fraud_decisions
    ADD CONSTRAINT fraud_decisions_pkey PRIMARY KEY (id);


--
-- Name: fraud_settings fraud_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fraud_settings
    ADD CONSTRAINT fraud_settings_pkey PRIMARY KEY (id);


--
-- Name: idempotency_keys idempotency_keys_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.idempotency_keys
    ADD CONSTRAINT idempotency_keys_pkey PRIMARY KEY (scope, key);


--
-- Name: jobs jobs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jobs
    ADD CONSTRAINT jobs_pkey PRIMARY KEY (id);


--
-- Name: messages messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_pkey PRIMARY KEY (id);


--
-- Name: order_access_tokens order_access_tokens_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_access_tokens
    ADD CONSTRAINT order_access_tokens_pkey PRIMARY KEY (id);


--
-- Name: order_access_tokens order_access_tokens_token_hash_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_access_tokens
    ADD CONSTRAINT order_access_tokens_token_hash_key UNIQUE (token_hash);


--
-- Name: order_items order_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_items
    ADD CONSTRAINT order_items_pkey PRIMARY KEY (id);


--
-- Name: orders orders_access_token_hash_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_access_token_hash_key UNIQUE (access_token_hash);


--
-- Name: orders orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_pkey PRIMARY KEY (id);


--
-- Name: orders orders_public_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_public_code_key UNIQUE (public_code);


--
-- Name: page_versions page_versions_page_id_version_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.page_versions
    ADD CONSTRAINT page_versions_page_id_version_key UNIQUE (page_id, version);


--
-- Name: page_versions page_versions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.page_versions
    ADD CONSTRAINT page_versions_pkey PRIMARY KEY (id);


--
-- Name: payment_late_confirmations payment_late_confirmations_payment_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_late_confirmations
    ADD CONSTRAINT payment_late_confirmations_payment_id_key UNIQUE (payment_id);


--
-- Name: payment_late_confirmations payment_late_confirmations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_late_confirmations
    ADD CONSTRAINT payment_late_confirmations_pkey PRIMARY KEY (id);


--
-- Name: payment_method_credentials payment_method_credentials_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_method_credentials
    ADD CONSTRAINT payment_method_credentials_pkey PRIMARY KEY (id);


--
-- Name: payment_methods payment_methods_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_methods
    ADD CONSTRAINT payment_methods_pkey PRIMARY KEY (code);


--
-- Name: payment_qr_versions payment_qr_versions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_qr_versions
    ADD CONSTRAINT payment_qr_versions_pkey PRIMARY KEY (id);


--
-- Name: payments payments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_pkey PRIMARY KEY (id);


--
-- Name: product_categories product_categories_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_categories
    ADD CONSTRAINT product_categories_pkey PRIMARY KEY (product_id, category_id);


--
-- Name: product_images product_images_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_images
    ADD CONSTRAINT product_images_pkey PRIMARY KEY (id);


--
-- Name: product_variants product_variants_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_variants
    ADD CONSTRAINT product_variants_pkey PRIMARY KEY (id);


--
-- Name: products products_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.products
    ADD CONSTRAINT products_pkey PRIMARY KEY (id);


--
-- Name: provider_accounts provider_accounts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.provider_accounts
    ADD CONSTRAINT provider_accounts_pkey PRIMARY KEY (provider);


--
-- Name: provider_categories provider_categories_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.provider_categories
    ADD CONSTRAINT provider_categories_pkey PRIMARY KEY (provider, external_id);


--
-- Name: provider_orders provider_orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.provider_orders
    ADD CONSTRAINT provider_orders_pkey PRIMARY KEY (id);


--
-- Name: provider_orders provider_orders_provider_idempotency_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.provider_orders
    ADD CONSTRAINT provider_orders_provider_idempotency_key_key UNIQUE (provider, idempotency_key);


--
-- Name: provider_product_images provider_product_images_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.provider_product_images
    ADD CONSTRAINT provider_product_images_pkey PRIMARY KEY (id);


--
-- Name: provider_product_images provider_product_images_provider_product_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.provider_product_images
    ADD CONSTRAINT provider_product_images_provider_product_key UNIQUE (provider, external_product_id, image_key);


--
-- Name: provider_requests provider_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.provider_requests
    ADD CONSTRAINT provider_requests_pkey PRIMARY KEY (id);


--
-- Name: provider_sync_runs provider_sync_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.provider_sync_runs
    ADD CONSTRAINT provider_sync_runs_pkey PRIMARY KEY (id);


--
-- Name: provider_variants provider_variants_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.provider_variants
    ADD CONSTRAINT provider_variants_pkey PRIMARY KEY (id);


--
-- Name: provider_variants provider_variants_provider_external_price_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.provider_variants
    ADD CONSTRAINT provider_variants_provider_external_price_id_key UNIQUE (provider, external_price_id);


--
-- Name: refunds refunds_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.refunds
    ADD CONSTRAINT refunds_pkey PRIMARY KEY (id);


--
-- Name: registration_ip_observations registration_ip_observations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.registration_ip_observations
    ADD CONSTRAINT registration_ip_observations_pkey PRIMARY KEY (id);


--
-- Name: schema_migrations schema_migrations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schema_migrations
    ADD CONSTRAINT schema_migrations_pkey PRIMARY KEY (version);


--
-- Name: sessions sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sessions
    ADD CONSTRAINT sessions_pkey PRIMARY KEY (id);


--
-- Name: site_theme site_theme_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.site_theme
    ADD CONSTRAINT site_theme_pkey PRIMARY KEY (id);


--
-- Name: site_theme_versions site_theme_versions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.site_theme_versions
    ADD CONSTRAINT site_theme_versions_pkey PRIMARY KEY (id);


--
-- Name: stock_import_batches stock_import_batches_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stock_import_batches
    ADD CONSTRAINT stock_import_batches_pkey PRIMARY KEY (id);


--
-- Name: stock_units stock_units_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stock_units
    ADD CONSTRAINT stock_units_pkey PRIMARY KEY (id);


--
-- Name: stock_units stock_units_variant_id_content_hash_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stock_units
    ADD CONSTRAINT stock_units_variant_id_content_hash_key UNIQUE (variant_id, content_hash);


--
-- Name: store_settings store_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.store_settings
    ADD CONSTRAINT store_settings_pkey PRIMARY KEY (id);


--
-- Name: storefront_pages storefront_pages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.storefront_pages
    ADD CONSTRAINT storefront_pages_pkey PRIMARY KEY (id);


--
-- Name: storefront_pages storefront_pages_slug_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.storefront_pages
    ADD CONSTRAINT storefront_pages_slug_key UNIQUE (slug);


--
-- Name: content_page_versions uq_content_page_versions; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.content_page_versions
    ADD CONSTRAINT uq_content_page_versions UNIQUE (page_id, version);


--
-- Name: content_pages uq_content_pages_slug; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.content_pages
    ADD CONSTRAINT uq_content_pages_slug UNIQUE (slug);


--
-- Name: email_template_versions uq_email_template_versions; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_template_versions
    ADD CONSTRAINT uq_email_template_versions UNIQUE (template_key, version);


--
-- Name: payment_method_credentials uq_payment_method_credentials; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_method_credentials
    ADD CONSTRAINT uq_payment_method_credentials UNIQUE (method_code, field_key);


--
-- Name: payment_qr_versions uq_payment_qr_versions; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_qr_versions
    ADD CONSTRAINT uq_payment_qr_versions UNIQUE (method_code, version);


--
-- Name: site_theme_versions uq_site_theme_versions_version; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.site_theme_versions
    ADD CONSTRAINT uq_site_theme_versions_version UNIQUE (version);


--
-- Name: user_device_fingerprints uq_user_device_fingerprints; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_device_fingerprints
    ADD CONSTRAINT uq_user_device_fingerprints UNIQUE (user_id, fingerprint_hash);


--
-- Name: user_identities uq_user_identities_provider_subject; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_identities
    ADD CONSTRAINT uq_user_identities_provider_subject UNIQUE (provider, provider_subject);


--
-- Name: user_identities uq_user_identities_user_provider; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_identities
    ADD CONSTRAINT uq_user_identities_user_provider UNIQUE (user_id, provider);


--
-- Name: user_device_fingerprints user_device_fingerprints_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_device_fingerprints
    ADD CONSTRAINT user_device_fingerprints_pkey PRIMARY KEY (id);


--
-- Name: user_identities user_identities_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_identities
    ADD CONSTRAINT user_identities_pkey PRIMARY KEY (id);


--
-- Name: user_tokens user_tokens_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_tokens
    ADD CONSTRAINT user_tokens_pkey PRIMARY KEY (id);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);


--
-- Name: wallet_ledger wallet_ledger_idempotency_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wallet_ledger
    ADD CONSTRAINT wallet_ledger_idempotency_key_key UNIQUE (idempotency_key);


--
-- Name: wallet_ledger wallet_ledger_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wallet_ledger
    ADD CONSTRAINT wallet_ledger_pkey PRIMARY KEY (id);


--
-- Name: wallet_topups wallet_topups_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wallet_topups
    ADD CONSTRAINT wallet_topups_pkey PRIMARY KEY (id);


--
-- Name: wallet_topups wallet_topups_token_hash_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wallet_topups
    ADD CONSTRAINT wallet_topups_token_hash_key UNIQUE (token_hash);


--
-- Name: wallets wallets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wallets
    ADD CONSTRAINT wallets_pkey PRIMARY KEY (user_id);


--
-- Name: webhook_events webhook_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.webhook_events
    ADD CONSTRAINT webhook_events_pkey PRIMARY KEY (id);


--
-- Name: webhook_events webhook_events_source_event_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.webhook_events
    ADD CONSTRAINT webhook_events_source_event_id_key UNIQUE (source, event_id);


--
-- Name: idx_admin_reauth_proofs_session; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_admin_reauth_proofs_session ON public.admin_reauth_proofs USING btree (session_id);


--
-- Name: idx_admin_reauth_proofs_user_session; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_admin_reauth_proofs_user_session ON public.admin_reauth_proofs USING btree (user_id, session_id, expires_at);


--
-- Name: ix_audit_correlation; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_audit_correlation ON public.audit_log USING btree (correlation_id) WHERE (correlation_id IS NOT NULL);


--
-- Name: ix_audit_entity; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_audit_entity ON public.audit_log USING btree (entity_type, entity_id, created_at DESC);


--
-- Name: ix_audit_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_audit_time ON public.audit_log USING btree (created_at DESC);


--
-- Name: ix_auth_attempt_failures_failed_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_auth_attempt_failures_failed_at ON public.auth_attempt_failures USING btree (failed_at);


--
-- Name: ix_auth_attempt_failures_scope_key_failed_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_auth_attempt_failures_scope_key_failed_at ON public.auth_attempt_failures USING btree (scope, key_hash, failed_at DESC);


--
-- Name: ix_checkout_device_context_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_checkout_device_context_created ON public.checkout_device_context USING btree (created_at);


--
-- Name: ix_checkout_device_context_hash; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_checkout_device_context_hash ON public.checkout_device_context USING btree (fingerprint_hash);


--
-- Name: ix_content_page_versions_history; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_content_page_versions_history ON public.content_page_versions USING btree (page_id, version DESC, created_at DESC);


--
-- Name: ix_content_pages_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_content_pages_status ON public.content_pages USING btree (status);


--
-- Name: ix_conversations_admin_keyset; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_conversations_admin_keyset ON public.conversations USING btree (created_at DESC, id DESC);


--
-- Name: ix_conversations_general_open_activity; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_conversations_general_open_activity ON public.conversations USING btree (COALESCE(last_message_at, created_at)) WHERE ((status = 'open'::text) AND (topic = 'general'::text));


--
-- Name: ix_conversations_inbox; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_conversations_inbox ON public.conversations USING btree (last_message_at DESC) WHERE (status = 'open'::text);


--
-- Name: ix_conversations_order; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_conversations_order ON public.conversations USING btree (order_id) WHERE (order_id IS NOT NULL);


--
-- Name: ix_conversations_order_item; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_conversations_order_item ON public.conversations USING btree (order_item_id) WHERE (order_item_id IS NOT NULL);


--
-- Name: ix_conversations_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_conversations_user ON public.conversations USING btree (user_id) WHERE (user_id IS NOT NULL);


--
-- Name: ix_deliveries_item; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_deliveries_item ON public.deliveries USING btree (order_item_id);


--
-- Name: ix_exchange_rates_pair_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_exchange_rates_pair_time ON public.exchange_rates USING btree (base_currency, quote_currency, created_at DESC);


--
-- Name: ix_fraud_decisions_open_queue; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_fraud_decisions_open_queue ON public.fraud_decisions USING btree (created_at) WHERE ((kind = ANY (ARRAY['assessment'::text, 'assessment_failed'::text])) AND (outcome = ANY (ARRAY['demora'::text, 'retencion'::text])));


--
-- Name: ix_fraud_decisions_order; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_fraud_decisions_order ON public.fraud_decisions USING btree (order_id, created_at DESC);


--
-- Name: ix_idempotency_keys_expires_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_idempotency_keys_expires_at ON public.idempotency_keys USING btree (expires_at);


--
-- Name: ix_jobs_dedup_key; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_jobs_dedup_key ON public.jobs USING btree (dedup_key) WHERE (dedup_key IS NOT NULL);


--
-- Name: ix_jobs_ready; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_jobs_ready ON public.jobs USING btree (queue, run_at) WHERE (status = 'pending'::text);


--
-- Name: ix_jobs_stuck; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_jobs_stuck ON public.jobs USING btree (locked_at) WHERE (status = 'processing'::text);


--
-- Name: ix_messages_conversation; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_messages_conversation ON public.messages USING btree (conversation_id, created_at);


--
-- Name: ix_messages_unread; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_messages_unread ON public.messages USING btree (conversation_id) WHERE (read_at IS NULL);


--
-- Name: ix_order_access_tokens_expiry; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_order_access_tokens_expiry ON public.order_access_tokens USING btree (expires_at);


--
-- Name: ix_order_access_tokens_order; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_order_access_tokens_order ON public.order_access_tokens USING btree (order_id);


--
-- Name: ix_order_items_awaiting_manual; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_order_items_awaiting_manual ON public.order_items USING btree (updated_at) WHERE (fulfillment_status = 'awaiting_manual'::text);


--
-- Name: ix_order_items_failed; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_order_items_failed ON public.order_items USING btree (updated_at) WHERE (fulfillment_status = 'failed'::text);


--
-- Name: ix_order_items_open; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_order_items_open ON public.order_items USING btree (fulfillment_status) WHERE (fulfillment_status = ANY (ARRAY['processing'::text, 'awaiting_manual'::text, 'failed'::text]));


--
-- Name: ix_order_items_order; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_order_items_order ON public.order_items USING btree (order_id);


--
-- Name: ix_order_items_variant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_order_items_variant ON public.order_items USING btree (variant_id);


--
-- Name: ix_orders_attention; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_orders_attention ON public.orders USING btree (created_at) WHERE needs_attention;


--
-- Name: ix_orders_created_by_admin; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_orders_created_by_admin ON public.orders USING btree (created_by_admin_id) WHERE (created_by_admin_id IS NOT NULL);


--
-- Name: ix_orders_created_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_orders_created_id ON public.orders USING btree (created_at DESC, id DESC);


--
-- Name: ix_orders_guest_email; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_orders_guest_email ON public.orders USING btree (guest_email) WHERE (guest_email IS NOT NULL);


--
-- Name: ix_orders_origin; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_orders_origin ON public.orders USING btree (origin);


--
-- Name: ix_orders_paid_effective_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_orders_paid_effective_time ON public.orders USING btree (COALESCE(paid_at, created_at) DESC) WHERE (status = ANY (ARRAY['paid'::text, 'fulfilling'::text, 'completed'::text]));


--
-- Name: ix_orders_pending_expiry; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_orders_pending_expiry ON public.orders USING btree (expires_at) WHERE (status = 'pending_payment'::text);


--
-- Name: ix_orders_status_created_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_orders_status_created_id ON public.orders USING btree (status, created_at DESC, id DESC);


--
-- Name: ix_orders_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_orders_user ON public.orders USING btree (user_id, created_at DESC);


--
-- Name: ix_payment_late_open; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_payment_late_open ON public.payment_late_confirmations USING btree (created_at, id) WHERE (status = 'open'::text);


--
-- Name: ix_payments_binance_sapi_match; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_payments_binance_sapi_match ON public.payments USING btree (amount_expected) WHERE ((method_code = 'binance_pay'::text) AND (note_code IS NOT NULL));


--
-- Name: ix_payments_confirmed_method_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_payments_confirmed_method_time ON public.payments USING btree (method_code, confirmed_at DESC) WHERE (status = 'confirmed'::text);


--
-- Name: ix_payments_open; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_payments_open ON public.payments USING btree (expires_at) WHERE (status = ANY (ARRAY['created'::text, 'pending'::text]));


--
-- Name: ix_payments_open_method_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_payments_open_method_time ON public.payments USING btree (method_code, created_at, id) WHERE (status = ANY (ARRAY['created'::text, 'pending'::text]));


--
-- Name: ix_payments_order; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_payments_order ON public.payments USING btree (order_id);


--
-- Name: ix_product_categories_category; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_product_categories_category ON public.product_categories USING btree (category_id);


--
-- Name: ix_product_images_product; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_product_images_product ON public.product_images USING btree (product_id, "position");


--
-- Name: ix_products_category; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_products_category ON public.products USING btree (category_id) WHERE (deleted_at IS NULL);


--
-- Name: ix_products_is_new; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_products_is_new ON public.products USING btree (is_new) WHERE is_new;


--
-- Name: ix_provider_categories_provider_name; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_provider_categories_provider_name ON public.provider_categories USING btree (provider, name);


--
-- Name: ix_provider_orders_failures; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_provider_orders_failures ON public.provider_orders USING btree (provider, updated_at DESC) WHERE (status = ANY (ARRAY['failed'::text, 'requires_action'::text]));


--
-- Name: ix_provider_orders_failures_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_provider_orders_failures_time ON public.provider_orders USING btree (updated_at DESC) WHERE (status = ANY (ARRAY['failed'::text, 'requires_action'::text]));


--
-- Name: ix_provider_orders_provider_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_provider_orders_provider_created ON public.provider_orders USING btree (provider, created_at DESC, id DESC);


--
-- Name: ix_provider_orders_provider_item_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_provider_orders_provider_item_created ON public.provider_orders USING btree (provider, order_item_id, created_at DESC);


--
-- Name: ix_provider_orders_work; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_provider_orders_work ON public.provider_orders USING btree (provider, next_retry_at) WHERE (status = ANY (ARRAY['pending'::text, 'processing'::text, 'unknown'::text]));


--
-- Name: ix_provider_product_images_hash; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_provider_product_images_hash ON public.provider_product_images USING btree (provider, image_hash) WHERE ((image_hash IS NOT NULL) AND (image_public_id IS NOT NULL));


--
-- Name: ix_provider_product_images_pending; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_provider_product_images_pending ON public.provider_product_images USING btree (provider, retry_after, last_attempt_at) WHERE (image_public_id IS NULL);


--
-- Name: ix_provider_requests_provider_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_provider_requests_provider_time ON public.provider_requests USING btree (provider, created_at DESC);


--
-- Name: ix_provider_requests_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_provider_requests_time ON public.provider_requests USING btree (created_at);


--
-- Name: ix_provider_sync_runs_failed_started; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_provider_sync_runs_failed_started ON public.provider_sync_runs USING btree (provider, started_at DESC) WHERE (status = 'failed'::text);


--
-- Name: ix_provider_sync_runs_ok_finished; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_provider_sync_runs_ok_finished ON public.provider_sync_runs USING btree (provider, finished_at DESC) WHERE (status = 'ok'::text);


--
-- Name: ix_provider_sync_runs_provider_trigger_started; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_provider_sync_runs_provider_trigger_started ON public.provider_sync_runs USING btree (provider, trigger, started_at DESC);


--
-- Name: ix_provider_sync_runs_running; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_provider_sync_runs_running ON public.provider_sync_runs USING btree (provider) WHERE (status = 'running'::text);


--
-- Name: ix_provider_sync_runs_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_provider_sync_runs_time ON public.provider_sync_runs USING btree (provider, started_at DESC);


--
-- Name: ix_provider_variants_admin; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_provider_variants_admin ON public.provider_variants USING btree (provider, missing_since NULLS FIRST, external_title, external_price_id);


--
-- Name: ix_provider_variants_catalog_order; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_provider_variants_catalog_order ON public.provider_variants USING btree (provider, COALESCE(external_title, ''::text), external_price_id);


--
-- Name: ix_provider_variants_categories; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_provider_variants_categories ON public.provider_variants USING gin (category_external_ids);


--
-- Name: ix_provider_variants_validation; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_provider_variants_validation ON public.provider_variants USING btree (provider, validation_status);


--
-- Name: ix_refunds_item_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_refunds_item_active ON public.refunds USING btree (order_item_id) WHERE ((order_item_id IS NOT NULL) AND (status = ANY (ARRAY['requested'::text, 'approved'::text, 'done'::text])));


--
-- Name: ix_refunds_item_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_refunds_item_created ON public.refunds USING btree (order_item_id, created_at DESC, id DESC);


--
-- Name: ix_refunds_order; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_refunds_order ON public.refunds USING btree (order_id);


--
-- Name: ix_refunds_pending_queue; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_refunds_pending_queue ON public.refunds USING btree (status, created_at, id) WHERE (status = ANY (ARRAY['requested'::text, 'approved'::text]));


--
-- Name: ix_registration_ip_observations_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_registration_ip_observations_created ON public.registration_ip_observations USING btree (created_at);


--
-- Name: ix_registration_ip_observations_ip_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_registration_ip_observations_ip_created ON public.registration_ip_observations USING btree (ip, created_at DESC);


--
-- Name: ix_sessions_expires_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_sessions_expires_at ON public.sessions USING btree (expires_at);


--
-- Name: ix_sessions_user_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_sessions_user_active ON public.sessions USING btree (user_id) WHERE (revoked_at IS NULL);


--
-- Name: ix_stock_available; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_stock_available ON public.stock_units USING btree (variant_id, created_at) WHERE (status = 'available'::text);


--
-- Name: ix_stock_order_item; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_stock_order_item ON public.stock_units USING btree (order_item_id) WHERE (order_item_id IS NOT NULL);


--
-- Name: ix_stock_reserved_expiry; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_stock_reserved_expiry ON public.stock_units USING btree (reserved_until) WHERE (status = 'reserved'::text);


--
-- Name: ix_user_device_fingerprints_hash; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_user_device_fingerprints_hash ON public.user_device_fingerprints USING btree (fingerprint_hash);


--
-- Name: ix_user_identities_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_user_identities_user ON public.user_identities USING btree (user_id);


--
-- Name: ix_user_tokens_expires_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_user_tokens_expires_at ON public.user_tokens USING btree (expires_at) WHERE (consumed_at IS NULL);


--
-- Name: ix_user_tokens_user_purpose; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_user_tokens_user_purpose ON public.user_tokens USING btree (user_id, purpose, created_at DESC);


--
-- Name: ix_users_created_at_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_users_created_at_id ON public.users USING btree (created_at DESC, id);


--
-- Name: ix_variants_product; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_variants_product ON public.product_variants USING btree (product_id) WHERE (deleted_at IS NULL);


--
-- Name: ix_wallet_ledger_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_wallet_ledger_user ON public.wallet_ledger USING btree (user_id, id DESC);


--
-- Name: ix_wallet_topups_binance_match; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_wallet_topups_binance_match ON public.wallet_topups USING btree (amount_usdt_expected) WHERE (status = ANY (ARRAY['created'::text, 'pending'::text, 'expired'::text]));


--
-- Name: ix_wallet_topups_review_queue; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_wallet_topups_review_queue ON public.wallet_topups USING btree (created_at, id) WHERE (status = 'review'::text);


--
-- Name: ix_wallet_topups_user_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_wallet_topups_user_created ON public.wallet_topups USING btree (user_id, created_at DESC);


--
-- Name: ix_webhook_events_pending; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_webhook_events_pending ON public.webhook_events USING btree (received_at) WHERE (processed_at IS NULL);


--
-- Name: ix_webhook_events_purgeable; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_webhook_events_purgeable ON public.webhook_events USING btree (received_at) WHERE ((processed_at IS NOT NULL) OR (processing_error IS NOT NULL));


--
-- Name: ix_webhook_events_source_pending; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_webhook_events_source_pending ON public.webhook_events USING btree (source, received_at) WHERE (processed_at IS NULL);


--
-- Name: uq_categories_name_active; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_categories_name_active ON public.categories USING btree (lower(name)) WHERE (deleted_at IS NULL);


--
-- Name: uq_categories_slug_active; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_categories_slug_active ON public.categories USING btree (slug) WHERE (deleted_at IS NULL);


--
-- Name: uq_conversations_one_open_general_user; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_conversations_one_open_general_user ON public.conversations USING btree (user_id) WHERE ((status = 'open'::text) AND (topic = 'general'::text) AND (user_id IS NOT NULL));


--
-- Name: uq_conversations_one_open_manual_order; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_conversations_one_open_manual_order ON public.conversations USING btree (order_id) WHERE ((status = 'open'::text) AND (topic = 'manual_request'::text) AND (order_id IS NOT NULL));


--
-- Name: uq_conversations_one_open_order_issue; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_conversations_one_open_order_issue ON public.conversations USING btree (order_id) WHERE ((status = 'open'::text) AND (topic = 'order_issue'::text) AND (order_id IS NOT NULL));


--
-- Name: uq_deliveries_one_delivered; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_deliveries_one_delivered ON public.deliveries USING btree (order_item_id) WHERE (status = 'delivered'::text);


--
-- Name: uq_fraud_decisions_assessment_per_order; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_fraud_decisions_assessment_per_order ON public.fraud_decisions USING btree (order_id) WHERE (kind = ANY (ARRAY['assessment'::text, 'skipped'::text, 'assessment_failed'::text]));


--
-- Name: uq_fraud_decisions_resolution_per_order; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_fraud_decisions_resolution_per_order ON public.fraud_decisions USING btree (order_id) WHERE (kind = ANY (ARRAY['approved'::text, 'rejected'::text, 'delay_released'::text]));


--
-- Name: uq_jobs_dedup; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_jobs_dedup ON public.jobs USING btree (dedup_key) WHERE ((dedup_key IS NOT NULL) AND (status = ANY (ARRAY['pending'::text, 'processing'::text])));


--
-- Name: uq_ledger_one_conversion_per_wallet; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_ledger_one_conversion_per_wallet ON public.wallet_ledger USING btree (user_id) WHERE (entry_type = 'currency_conversion'::text);


--
-- Name: uq_ledger_one_credit_per_refund; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_ledger_one_credit_per_refund ON public.wallet_ledger USING btree (refund_id) WHERE (entry_type = 'refund_credit'::text);


--
-- Name: uq_ledger_one_credit_per_topup; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_ledger_one_credit_per_topup ON public.wallet_ledger USING btree (topup_id) WHERE (entry_type = 'topup_credit'::text);


--
-- Name: uq_ledger_one_debit_per_payment; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_ledger_one_debit_per_payment ON public.wallet_ledger USING btree (payment_id) WHERE (entry_type = 'purchase_debit'::text);


--
-- Name: uq_ledger_one_reversal_per_payment; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_ledger_one_reversal_per_payment ON public.wallet_ledger USING btree (payment_id) WHERE (entry_type = 'purchase_reversal'::text);


--
-- Name: uq_messages_delivery_item; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_messages_delivery_item ON public.messages USING btree (order_item_id) WHERE (kind = 'delivery'::text);


--
-- Name: uq_page_one_draft; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_page_one_draft ON public.page_versions USING btree (page_id) WHERE (status = 'draft'::text);


--
-- Name: uq_page_one_published; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_page_one_published ON public.page_versions USING btree (page_id) WHERE (status = 'published'::text);


--
-- Name: uq_payment_qr_one_published; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_payment_qr_one_published ON public.payment_qr_versions USING btree (method_code) WHERE (status = 'published'::text);


--
-- Name: uq_payments_one_confirmed; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_payments_one_confirmed ON public.payments USING btree (order_id) WHERE (status = 'confirmed'::text);


--
-- Name: uq_payments_one_open; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_payments_one_open ON public.payments USING btree (order_id) WHERE (status = ANY (ARRAY['created'::text, 'pending'::text]));


--
-- Name: uq_payments_provider_ref; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_payments_provider_ref ON public.payments USING btree (method_code, provider_ref) WHERE (provider_ref IS NOT NULL);


--
-- Name: uq_product_images_one_cover; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_product_images_one_cover ON public.product_images USING btree (product_id) WHERE is_cover;


--
-- Name: uq_product_images_provider_source; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_product_images_provider_source ON public.product_images USING btree (product_id, provider_product_image_id) WHERE (provider_product_image_id IS NOT NULL);


--
-- Name: uq_products_slug_active; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_products_slug_active ON public.products USING btree (slug) WHERE (deleted_at IS NULL);


--
-- Name: uq_products_title_active; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_products_title_active ON public.products USING btree (lower(title)) WHERE (deleted_at IS NULL);


--
-- Name: uq_provider_orders_external; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_provider_orders_external ON public.provider_orders USING btree (provider, external_order_id) WHERE (external_order_id IS NOT NULL);


--
-- Name: uq_provider_orders_one_live; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_provider_orders_one_live ON public.provider_orders USING btree (order_item_id) WHERE (status = ANY (ARRAY['pending'::text, 'processing'::text, 'completed'::text, 'unknown'::text]));


--
-- Name: uq_refunds_one_active_per_item; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_refunds_one_active_per_item ON public.refunds USING btree (order_item_id) WHERE ((order_item_id IS NOT NULL) AND (status = ANY (ARRAY['requested'::text, 'approved'::text])));


--
-- Name: uq_sessions_token_hash; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_sessions_token_hash ON public.sessions USING btree (token_hash);


--
-- Name: uq_user_tokens_one_pending; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_user_tokens_one_pending ON public.user_tokens USING btree (user_id, purpose) WHERE ((consumed_at IS NULL) AND (invalidated_at IS NULL));


--
-- Name: uq_user_tokens_token_hash; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_user_tokens_token_hash ON public.user_tokens USING btree (token_hash);


--
-- Name: uq_users_email_active; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_users_email_active ON public.users USING btree (email) WHERE (deleted_at IS NULL);


--
-- Name: uq_variants_name_active; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_variants_name_active ON public.product_variants USING btree (product_id, lower(name)) WHERE (deleted_at IS NULL);


--
-- Name: uq_variants_provider_active; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_variants_provider_active ON public.product_variants USING btree (provider_variant_id) WHERE ((deleted_at IS NULL) AND (provider_variant_id IS NOT NULL));


--
-- Name: uq_wallet_topups_one_open; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_wallet_topups_one_open ON public.wallet_topups USING btree (user_id) WHERE (status = ANY (ARRAY['created'::text, 'pending'::text, 'review'::text]));


--
-- Name: uq_wallet_topups_provider_ref; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_wallet_topups_provider_ref ON public.wallet_topups USING btree (provider_ref) WHERE (provider_ref IS NOT NULL);


--
-- Name: antifraud_events trg_antifraud_events_append_only; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_antifraud_events_append_only BEFORE DELETE OR UPDATE ON public.antifraud_events FOR EACH ROW EXECUTE FUNCTION public.forbid_mutation();


--
-- Name: audit_log trg_audit_log_append_only; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_log_append_only BEFORE DELETE OR UPDATE ON public.audit_log FOR EACH ROW EXECUTE FUNCTION public.forbid_mutation();


--
-- Name: binance_sapi_sync_state trg_binance_sapi_sync_state_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_binance_sapi_sync_state_updated_at BEFORE UPDATE ON public.binance_sapi_sync_state FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: categories trg_categories_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_categories_updated_at BEFORE UPDATE ON public.categories FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: content_page_versions trg_content_page_versions_append_only; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_content_page_versions_append_only BEFORE DELETE OR UPDATE ON public.content_page_versions FOR EACH ROW EXECUTE FUNCTION public.forbid_mutation();


--
-- Name: content_pages trg_content_pages_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_content_pages_updated_at BEFORE UPDATE ON public.content_pages FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: conversations trg_conversations_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_conversations_updated_at BEFORE UPDATE ON public.conversations FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: deliveries trg_deliveries_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_deliveries_updated_at BEFORE UPDATE ON public.deliveries FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: email_template_versions trg_email_template_versions_append_only; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_email_template_versions_append_only BEFORE DELETE OR UPDATE ON public.email_template_versions FOR EACH ROW EXECUTE FUNCTION public.forbid_mutation();


--
-- Name: exchange_rates trg_exchange_rates_append_only; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_exchange_rates_append_only BEFORE DELETE OR UPDATE ON public.exchange_rates FOR EACH ROW EXECUTE FUNCTION public.forbid_mutation();


--
-- Name: fraud_decisions trg_fraud_decisions_append_only; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_fraud_decisions_append_only BEFORE DELETE OR UPDATE ON public.fraud_decisions FOR EACH ROW EXECUTE FUNCTION public.forbid_mutation();


--
-- Name: fraud_settings trg_fraud_settings_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_fraud_settings_updated_at BEFORE UPDATE ON public.fraud_settings FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: messages trg_messages_touch_conversation; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_messages_touch_conversation AFTER INSERT ON public.messages FOR EACH ROW EXECUTE FUNCTION public.touch_conversation();


--
-- Name: order_items trg_order_items_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_order_items_updated_at BEFORE UPDATE ON public.order_items FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: orders trg_orders_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_orders_updated_at BEFORE UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: page_versions trg_page_versions_append_only; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_page_versions_append_only BEFORE DELETE OR UPDATE ON public.page_versions FOR EACH ROW EXECUTE FUNCTION public.forbid_page_version_mutation();


--
-- Name: payment_methods trg_payment_methods_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_payment_methods_updated_at BEFORE UPDATE ON public.payment_methods FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: payment_qr_versions trg_payment_qr_versions_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_payment_qr_versions_immutable BEFORE DELETE OR UPDATE ON public.payment_qr_versions FOR EACH ROW EXECUTE FUNCTION public.enforce_payment_qr_version_immutability();


--
-- Name: payments trg_payments_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_payments_updated_at BEFORE UPDATE ON public.payments FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: product_variants trg_product_variants_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_product_variants_updated_at BEFORE UPDATE ON public.product_variants FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: products trg_products_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_products_updated_at BEFORE UPDATE ON public.products FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: provider_orders trg_provider_orders_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_provider_orders_updated_at BEFORE UPDATE ON public.provider_orders FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: provider_variants trg_provider_variants_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_provider_variants_updated_at BEFORE UPDATE ON public.provider_variants FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: refunds trg_refunds_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_refunds_updated_at BEFORE UPDATE ON public.refunds FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: site_theme_versions trg_site_theme_versions_append_only; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_site_theme_versions_append_only BEFORE DELETE OR UPDATE ON public.site_theme_versions FOR EACH ROW EXECUTE FUNCTION public.forbid_mutation();


--
-- Name: stock_units trg_stock_units_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_stock_units_updated_at BEFORE UPDATE ON public.stock_units FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: store_settings trg_store_settings_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_store_settings_updated_at BEFORE UPDATE ON public.store_settings FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: storefront_pages trg_storefront_pages_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_storefront_pages_updated_at BEFORE UPDATE ON public.storefront_pages FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: users trg_users_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_users_updated_at BEFORE UPDATE ON public.users FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: wallet_ledger trg_wallet_ledger_append_only; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_wallet_ledger_append_only BEFORE DELETE OR UPDATE ON public.wallet_ledger FOR EACH ROW EXECUTE FUNCTION public.forbid_mutation();


--
-- Name: wallet_ledger trg_wallet_ledger_apply; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_wallet_ledger_apply BEFORE INSERT ON public.wallet_ledger FOR EACH ROW EXECUTE FUNCTION public.wallet_apply_entry();


--
-- Name: wallet_ledger trg_wallet_ledger_block_conversion; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_wallet_ledger_block_conversion BEFORE INSERT ON public.wallet_ledger FOR EACH ROW WHEN ((new.entry_type = 'currency_conversion'::text)) EXECUTE FUNCTION public.wallet_block_conversion();


--
-- Name: wallet_topups trg_wallet_topups_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_wallet_topups_updated_at BEFORE UPDATE ON public.wallet_topups FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: wallets trg_wallets_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_wallets_updated_at BEFORE UPDATE ON public.wallets FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: admin_reauth_proofs admin_reauth_proofs_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.admin_reauth_proofs
    ADD CONSTRAINT admin_reauth_proofs_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.sessions(id) ON DELETE CASCADE;


--
-- Name: admin_reauth_proofs admin_reauth_proofs_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.admin_reauth_proofs
    ADD CONSTRAINT admin_reauth_proofs_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);


--
-- Name: antifraud_blocked_domains antifraud_blocked_domains_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.antifraud_blocked_domains
    ADD CONSTRAINT antifraud_blocked_domains_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);


--
-- Name: antifraud_blocked_ips antifraud_blocked_ips_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.antifraud_blocked_ips
    ADD CONSTRAINT antifraud_blocked_ips_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);


--
-- Name: antifraud_events antifraud_events_actor_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.antifraud_events
    ADD CONSTRAINT antifraud_events_actor_user_id_fkey FOREIGN KEY (actor_user_id) REFERENCES public.users(id);


--
-- Name: audit_log audit_log_actor_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_log
    ADD CONSTRAINT audit_log_actor_user_id_fkey FOREIGN KEY (actor_user_id) REFERENCES public.users(id);


--
-- Name: checkout_device_context checkout_device_context_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.checkout_device_context
    ADD CONSTRAINT checkout_device_context_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id);


--
-- Name: content_page_versions content_page_versions_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.content_page_versions
    ADD CONSTRAINT content_page_versions_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: content_page_versions content_page_versions_page_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.content_page_versions
    ADD CONSTRAINT content_page_versions_page_id_fkey FOREIGN KEY (page_id) REFERENCES public.content_pages(id) ON DELETE RESTRICT;


--
-- Name: content_pages content_pages_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.content_pages
    ADD CONSTRAINT content_pages_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: content_pages content_pages_updated_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.content_pages
    ADD CONSTRAINT content_pages_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: conversations conversations_closed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.conversations
    ADD CONSTRAINT conversations_closed_by_fkey FOREIGN KEY (closed_by) REFERENCES public.users(id);


--
-- Name: conversations conversations_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.conversations
    ADD CONSTRAINT conversations_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id);


--
-- Name: conversations conversations_order_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.conversations
    ADD CONSTRAINT conversations_order_item_id_fkey FOREIGN KEY (order_item_id) REFERENCES public.order_items(id);


--
-- Name: conversations conversations_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.conversations
    ADD CONSTRAINT conversations_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);


--
-- Name: deliveries deliveries_delivered_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.deliveries
    ADD CONSTRAINT deliveries_delivered_by_fkey FOREIGN KEY (delivered_by) REFERENCES public.users(id);


--
-- Name: deliveries deliveries_order_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.deliveries
    ADD CONSTRAINT deliveries_order_item_id_fkey FOREIGN KEY (order_item_id) REFERENCES public.order_items(id);


--
-- Name: email_template_versions email_template_versions_changed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_template_versions
    ADD CONSTRAINT email_template_versions_changed_by_fkey FOREIGN KEY (changed_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: email_template_versions email_template_versions_template_key_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_template_versions
    ADD CONSTRAINT email_template_versions_template_key_fkey FOREIGN KEY (template_key) REFERENCES public.email_templates(key) ON DELETE RESTRICT;


--
-- Name: email_templates email_templates_updated_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_templates
    ADD CONSTRAINT email_templates_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: exchange_rates exchange_rates_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exchange_rates
    ADD CONSTRAINT exchange_rates_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);


--
-- Name: content_pages fk_content_pages_published_version; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.content_pages
    ADD CONSTRAINT fk_content_pages_published_version FOREIGN KEY (published_version_id) REFERENCES public.content_page_versions(id) ON DELETE RESTRICT;


--
-- Name: fraud_decisions fraud_decisions_actor_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fraud_decisions
    ADD CONSTRAINT fraud_decisions_actor_user_id_fkey FOREIGN KEY (actor_user_id) REFERENCES public.users(id);


--
-- Name: fraud_decisions fraud_decisions_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fraud_decisions
    ADD CONSTRAINT fraud_decisions_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id);


--
-- Name: fraud_decisions fraud_decisions_payment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fraud_decisions
    ADD CONSTRAINT fraud_decisions_payment_id_fkey FOREIGN KEY (payment_id) REFERENCES public.payments(id);


--
-- Name: fraud_settings fraud_settings_updated_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fraud_settings
    ADD CONSTRAINT fraud_settings_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.users(id);


--
-- Name: messages messages_conversation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_conversation_id_fkey FOREIGN KEY (conversation_id) REFERENCES public.conversations(id);


--
-- Name: messages messages_order_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_order_item_id_fkey FOREIGN KEY (order_item_id) REFERENCES public.order_items(id);


--
-- Name: messages messages_sender_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_sender_user_id_fkey FOREIGN KEY (sender_user_id) REFERENCES public.users(id);


--
-- Name: order_access_tokens order_access_tokens_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_access_tokens
    ADD CONSTRAINT order_access_tokens_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE CASCADE;


--
-- Name: order_items order_items_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_items
    ADD CONSTRAINT order_items_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id);


--
-- Name: order_items order_items_variant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_items
    ADD CONSTRAINT order_items_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES public.product_variants(id);


--
-- Name: orders orders_created_by_admin_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_created_by_admin_id_fkey FOREIGN KEY (created_by_admin_id) REFERENCES public.users(id);


--
-- Name: orders orders_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);


--
-- Name: page_versions page_versions_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.page_versions
    ADD CONSTRAINT page_versions_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);


--
-- Name: page_versions page_versions_page_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.page_versions
    ADD CONSTRAINT page_versions_page_id_fkey FOREIGN KEY (page_id) REFERENCES public.storefront_pages(id);


--
-- Name: payment_late_confirmations payment_late_confirmations_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_late_confirmations
    ADD CONSTRAINT payment_late_confirmations_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id);


--
-- Name: payment_late_confirmations payment_late_confirmations_payment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_late_confirmations
    ADD CONSTRAINT payment_late_confirmations_payment_id_fkey FOREIGN KEY (payment_id) REFERENCES public.payments(id);


--
-- Name: payment_late_confirmations payment_late_confirmations_resolved_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_late_confirmations
    ADD CONSTRAINT payment_late_confirmations_resolved_by_fkey FOREIGN KEY (resolved_by) REFERENCES public.users(id);


--
-- Name: payment_method_credentials payment_method_credentials_method_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_method_credentials
    ADD CONSTRAINT payment_method_credentials_method_code_fkey FOREIGN KEY (method_code) REFERENCES public.payment_methods(code);


--
-- Name: payment_method_credentials payment_method_credentials_updated_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_method_credentials
    ADD CONSTRAINT payment_method_credentials_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: payment_qr_versions payment_qr_versions_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_qr_versions
    ADD CONSTRAINT payment_qr_versions_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);


--
-- Name: payment_qr_versions payment_qr_versions_method_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_qr_versions
    ADD CONSTRAINT payment_qr_versions_method_code_fkey FOREIGN KEY (method_code) REFERENCES public.payment_methods(code);


--
-- Name: payment_qr_versions payment_qr_versions_published_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_qr_versions
    ADD CONSTRAINT payment_qr_versions_published_by_fkey FOREIGN KEY (published_by) REFERENCES public.users(id);


--
-- Name: payments payments_method_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_method_code_fkey FOREIGN KEY (method_code) REFERENCES public.payment_methods(code);


--
-- Name: payments payments_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id);


--
-- Name: product_categories product_categories_category_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_categories
    ADD CONSTRAINT product_categories_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.categories(id);


--
-- Name: product_categories product_categories_product_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_categories
    ADD CONSTRAINT product_categories_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products(id);


--
-- Name: product_images product_images_product_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_images
    ADD CONSTRAINT product_images_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products(id);


--
-- Name: product_images product_images_provider_product_image_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_images
    ADD CONSTRAINT product_images_provider_product_image_fkey FOREIGN KEY (provider_product_image_id) REFERENCES public.provider_product_images(id);


--
-- Name: product_variants product_variants_product_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_variants
    ADD CONSTRAINT product_variants_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products(id);


--
-- Name: product_variants product_variants_provider_variant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_variants
    ADD CONSTRAINT product_variants_provider_variant_id_fkey FOREIGN KEY (provider_variant_id) REFERENCES public.provider_variants(id);


--
-- Name: products products_category_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.products
    ADD CONSTRAINT products_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.categories(id);


--
-- Name: products products_cover_category_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.products
    ADD CONSTRAINT products_cover_category_id_fkey FOREIGN KEY (cover_category_id) REFERENCES public.categories(id);


--
-- Name: provider_orders provider_orders_order_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.provider_orders
    ADD CONSTRAINT provider_orders_order_item_id_fkey FOREIGN KEY (order_item_id) REFERENCES public.order_items(id);


--
-- Name: provider_requests provider_requests_provider_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.provider_requests
    ADD CONSTRAINT provider_requests_provider_order_id_fkey FOREIGN KEY (provider_order_id) REFERENCES public.provider_orders(id);


--
-- Name: provider_sync_runs provider_sync_runs_requested_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.provider_sync_runs
    ADD CONSTRAINT provider_sync_runs_requested_by_fkey FOREIGN KEY (requested_by) REFERENCES public.users(id);


--
-- Name: refunds refunds_approved_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.refunds
    ADD CONSTRAINT refunds_approved_by_fkey FOREIGN KEY (approved_by) REFERENCES public.users(id);


--
-- Name: refunds refunds_conversation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.refunds
    ADD CONSTRAINT refunds_conversation_id_fkey FOREIGN KEY (conversation_id) REFERENCES public.conversations(id);


--
-- Name: refunds refunds_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.refunds
    ADD CONSTRAINT refunds_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id);


--
-- Name: refunds refunds_order_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.refunds
    ADD CONSTRAINT refunds_order_item_id_fkey FOREIGN KEY (order_item_id) REFERENCES public.order_items(id);


--
-- Name: refunds refunds_payment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.refunds
    ADD CONSTRAINT refunds_payment_id_fkey FOREIGN KEY (payment_id) REFERENCES public.payments(id);


--
-- Name: refunds refunds_processed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.refunds
    ADD CONSTRAINT refunds_processed_by_fkey FOREIGN KEY (processed_by) REFERENCES public.users(id);


--
-- Name: refunds refunds_requested_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.refunds
    ADD CONSTRAINT refunds_requested_by_fkey FOREIGN KEY (requested_by) REFERENCES public.users(id);


--
-- Name: registration_ip_observations registration_ip_observations_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.registration_ip_observations
    ADD CONSTRAINT registration_ip_observations_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);


--
-- Name: sessions sessions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sessions
    ADD CONSTRAINT sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);


--
-- Name: site_theme site_theme_updated_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.site_theme
    ADD CONSTRAINT site_theme_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: site_theme_versions site_theme_versions_changed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.site_theme_versions
    ADD CONSTRAINT site_theme_versions_changed_by_fkey FOREIGN KEY (changed_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: stock_import_batches stock_import_batches_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stock_import_batches
    ADD CONSTRAINT stock_import_batches_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);


--
-- Name: stock_import_batches stock_import_batches_variant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stock_import_batches
    ADD CONSTRAINT stock_import_batches_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES public.product_variants(id);


--
-- Name: stock_units stock_units_batch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stock_units
    ADD CONSTRAINT stock_units_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES public.stock_import_batches(id);


--
-- Name: stock_units stock_units_order_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stock_units
    ADD CONSTRAINT stock_units_order_item_id_fkey FOREIGN KEY (order_item_id) REFERENCES public.order_items(id);


--
-- Name: stock_units stock_units_variant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stock_units
    ADD CONSTRAINT stock_units_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES public.product_variants(id);


--
-- Name: store_settings store_settings_updated_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.store_settings
    ADD CONSTRAINT store_settings_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.users(id);


--
-- Name: user_device_fingerprints user_device_fingerprints_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_device_fingerprints
    ADD CONSTRAINT user_device_fingerprints_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);


--
-- Name: user_identities user_identities_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_identities
    ADD CONSTRAINT user_identities_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);


--
-- Name: user_tokens user_tokens_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_tokens
    ADD CONSTRAINT user_tokens_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);


--
-- Name: users users_reseller_authorized_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_reseller_authorized_by_fkey FOREIGN KEY (reseller_authorized_by) REFERENCES public.users(id);


--
-- Name: wallet_ledger wallet_ledger_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wallet_ledger
    ADD CONSTRAINT wallet_ledger_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);


--
-- Name: wallet_ledger wallet_ledger_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wallet_ledger
    ADD CONSTRAINT wallet_ledger_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id);


--
-- Name: wallet_ledger wallet_ledger_payment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wallet_ledger
    ADD CONSTRAINT wallet_ledger_payment_id_fkey FOREIGN KEY (payment_id) REFERENCES public.payments(id);


--
-- Name: wallet_ledger wallet_ledger_refund_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wallet_ledger
    ADD CONSTRAINT wallet_ledger_refund_id_fkey FOREIGN KEY (refund_id) REFERENCES public.refunds(id);


--
-- Name: wallet_ledger wallet_ledger_topup_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wallet_ledger
    ADD CONSTRAINT wallet_ledger_topup_id_fkey FOREIGN KEY (topup_id) REFERENCES public.wallet_topups(id);


--
-- Name: wallet_ledger wallet_ledger_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wallet_ledger
    ADD CONSTRAINT wallet_ledger_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.wallets(user_id);


--
-- Name: wallet_topups wallet_topups_reviewed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wallet_topups
    ADD CONSTRAINT wallet_topups_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES public.users(id);


--
-- Name: wallet_topups wallet_topups_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wallet_topups
    ADD CONSTRAINT wallet_topups_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);


--
-- Name: wallets wallets_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wallets
    ADD CONSTRAINT wallets_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);


--
-- Name: webhook_events webhook_events_payment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.webhook_events
    ADD CONSTRAINT webhook_events_payment_id_fkey FOREIGN KEY (payment_id) REFERENCES public.payments(id);


--
-- Name: webhook_events webhook_events_provider_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.webhook_events
    ADD CONSTRAINT webhook_events_provider_order_id_fkey FOREIGN KEY (provider_order_id) REFERENCES public.provider_orders(id);


--
-- PostgreSQL database dump complete
--

\unrestrict dbmate


--
-- Dbmate schema migrations
--

INSERT INTO public.schema_migrations (version) VALUES
    ('0001'),
    ('0002'),
    ('0003'),
    ('0004'),
    ('0005'),
    ('0006'),
    ('0007'),
    ('0008'),
    ('0009'),
    ('0010'),
    ('0011'),
    ('0013'),
    ('0014'),
    ('0015'),
    ('0016'),
    ('0017'),
    ('0018'),
    ('0019'),
    ('0020'),
    ('0021'),
    ('0022'),
    ('0023'),
    ('0024'),
    ('0025'),
    ('0026'),
    ('0027'),
    ('0028'),
    ('0029'),
    ('0031'),
    ('0032'),
    ('0033'),
    ('0034'),
    ('0035'),
    ('0036'),
    ('0037'),
    ('0038'),
    ('0039'),
    ('0040'),
    ('0041'),
    ('0042'),
    ('0043'),
    ('0044'),
    ('0045'),
    ('0046'),
    ('0047'),
    ('0048'),
    ('0049'),
    ('0050'),
    ('0051'),
    ('0052'),
    ('0053'),
    ('0054'),
    ('0055'),
    ('0056'),
    ('0057'),
    ('0058'),
    ('0059'),
    ('0060'),
    ('0061');
