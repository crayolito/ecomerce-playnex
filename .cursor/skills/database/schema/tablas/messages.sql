-- tabla: messages

-- generado de db/schema.sql (última migración 0038) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.messages (
    id bigint NOT NULL,
    conversation_id uuid NOT NULL,
    sender_type text NOT NULL,
    sender_user_id uuid,
    kind text DEFAULT 'text'::text NOT NULL,
    body text NOT NULL,
    read_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_msg_admin_sender CHECK (((sender_type <> 'admin'::text) OR (sender_user_id IS NOT NULL))),
    CONSTRAINT messages_body_check CHECK (((length(body) >= 1) AND (length(body) <= 4000))),
    CONSTRAINT messages_kind_check CHECK ((kind = 'text'::text)),
    CONSTRAINT messages_sender_type_check CHECK ((sender_type = ANY (ARRAY['customer'::text, 'admin'::text, 'system'::text])))
);

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_pkey PRIMARY KEY (id);

CREATE INDEX ix_messages_conversation ON public.messages USING btree (conversation_id, created_at);

CREATE INDEX ix_messages_unread ON public.messages USING btree (conversation_id) WHERE (read_at IS NULL);

CREATE TRIGGER trg_messages_touch_conversation AFTER INSERT ON public.messages FOR EACH ROW EXECUTE FUNCTION public.touch_conversation();

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_conversation_id_fkey FOREIGN KEY (conversation_id) REFERENCES public.conversations(id);

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_sender_user_id_fkey FOREIGN KEY (sender_user_id) REFERENCES public.users(id);

-- funciones que usan sus triggers

CREATE FUNCTION public.touch_conversation() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  UPDATE conversations SET last_message_at = NEW.created_at WHERE id = NEW.conversation_id;
  RETURN NEW;
END $$;
