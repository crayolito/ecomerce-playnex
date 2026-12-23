-- tabla: messages

-- generado de db/schema.sql (última migración 0052) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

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

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_pkey PRIMARY KEY (id);

CREATE INDEX ix_messages_conversation ON public.messages USING btree (conversation_id, created_at);

CREATE INDEX ix_messages_unread ON public.messages USING btree (conversation_id) WHERE (read_at IS NULL);

CREATE UNIQUE INDEX uq_messages_delivery_item ON public.messages USING btree (order_item_id) WHERE (kind = 'delivery'::text);

CREATE TRIGGER trg_messages_touch_conversation AFTER INSERT ON public.messages FOR EACH ROW EXECUTE FUNCTION public.touch_conversation();

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_conversation_id_fkey FOREIGN KEY (conversation_id) REFERENCES public.conversations(id);

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_order_item_id_fkey FOREIGN KEY (order_item_id) REFERENCES public.order_items(id);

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
