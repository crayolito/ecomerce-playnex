-- tabla: refunds

-- generado de db/schema.sql (última migración 0061) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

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

ALTER TABLE public.refunds
    ADD CONSTRAINT ck_refund_item_not_null CHECK ((order_item_id IS NOT NULL)) NOT VALID;

ALTER TABLE ONLY public.refunds
    ADD CONSTRAINT refunds_pkey PRIMARY KEY (id);

CREATE INDEX ix_refunds_item_active ON public.refunds USING btree (order_item_id) WHERE ((order_item_id IS NOT NULL) AND (status = ANY (ARRAY['requested'::text, 'approved'::text, 'done'::text])));

CREATE INDEX ix_refunds_item_created ON public.refunds USING btree (order_item_id, created_at DESC, id DESC);

CREATE INDEX ix_refunds_order ON public.refunds USING btree (order_id);

CREATE INDEX ix_refunds_pending_queue ON public.refunds USING btree (status, created_at, id) WHERE (status = ANY (ARRAY['requested'::text, 'approved'::text]));

CREATE UNIQUE INDEX uq_refunds_one_active_per_item ON public.refunds USING btree (order_item_id) WHERE ((order_item_id IS NOT NULL) AND (status = ANY (ARRAY['requested'::text, 'approved'::text])));

CREATE TRIGGER trg_refunds_updated_at BEFORE UPDATE ON public.refunds FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE ONLY public.refunds
    ADD CONSTRAINT refunds_approved_by_fkey FOREIGN KEY (approved_by) REFERENCES public.users(id);

ALTER TABLE ONLY public.refunds
    ADD CONSTRAINT refunds_conversation_id_fkey FOREIGN KEY (conversation_id) REFERENCES public.conversations(id);

ALTER TABLE ONLY public.refunds
    ADD CONSTRAINT refunds_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id);

ALTER TABLE ONLY public.refunds
    ADD CONSTRAINT refunds_order_item_id_fkey FOREIGN KEY (order_item_id) REFERENCES public.order_items(id);

ALTER TABLE ONLY public.refunds
    ADD CONSTRAINT refunds_payment_id_fkey FOREIGN KEY (payment_id) REFERENCES public.payments(id);

ALTER TABLE ONLY public.refunds
    ADD CONSTRAINT refunds_processed_by_fkey FOREIGN KEY (processed_by) REFERENCES public.users(id);

ALTER TABLE ONLY public.refunds
    ADD CONSTRAINT refunds_requested_by_fkey FOREIGN KEY (requested_by) REFERENCES public.users(id);

-- funciones que usan sus triggers

CREATE FUNCTION public.set_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END $$;
