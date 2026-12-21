-- tabla: conversations

-- generado de db/schema.sql (última migración 0048) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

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

ALTER TABLE ONLY public.conversations
    ADD CONSTRAINT conversations_access_token_hash_key UNIQUE (access_token_hash);

ALTER TABLE ONLY public.conversations
    ADD CONSTRAINT conversations_pkey PRIMARY KEY (id);

CREATE INDEX ix_conversations_admin_keyset ON public.conversations USING btree (created_at DESC, id DESC);

CREATE INDEX ix_conversations_general_open_activity ON public.conversations USING btree (COALESCE(last_message_at, created_at)) WHERE ((status = 'open'::text) AND (topic = 'general'::text));

CREATE INDEX ix_conversations_inbox ON public.conversations USING btree (last_message_at DESC) WHERE (status = 'open'::text);

CREATE INDEX ix_conversations_order ON public.conversations USING btree (order_id) WHERE (order_id IS NOT NULL);

CREATE INDEX ix_conversations_order_item ON public.conversations USING btree (order_item_id) WHERE (order_item_id IS NOT NULL);

CREATE INDEX ix_conversations_user ON public.conversations USING btree (user_id) WHERE (user_id IS NOT NULL);

CREATE UNIQUE INDEX uq_conversations_one_open_general_user ON public.conversations USING btree (user_id) WHERE ((status = 'open'::text) AND (topic = 'general'::text) AND (user_id IS NOT NULL));

CREATE UNIQUE INDEX uq_conversations_one_open_manual_order ON public.conversations USING btree (order_id) WHERE ((status = 'open'::text) AND (topic = 'manual_request'::text) AND (order_id IS NOT NULL));

CREATE UNIQUE INDEX uq_conversations_one_open_order_issue ON public.conversations USING btree (order_id) WHERE ((status = 'open'::text) AND (topic = 'order_issue'::text) AND (order_id IS NOT NULL));

CREATE TRIGGER trg_conversations_updated_at BEFORE UPDATE ON public.conversations FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE ONLY public.conversations
    ADD CONSTRAINT conversations_closed_by_fkey FOREIGN KEY (closed_by) REFERENCES public.users(id);

ALTER TABLE ONLY public.conversations
    ADD CONSTRAINT conversations_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id);

ALTER TABLE ONLY public.conversations
    ADD CONSTRAINT conversations_order_item_id_fkey FOREIGN KEY (order_item_id) REFERENCES public.order_items(id);

ALTER TABLE ONLY public.conversations
    ADD CONSTRAINT conversations_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);

-- funciones que usan sus triggers

CREATE FUNCTION public.set_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END $$;
