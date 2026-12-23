-- tabla: wallet_ledger

-- generado de db/schema.sql (última migración 0052) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.wallet_ledger (
    id bigint NOT NULL,
    user_id uuid NOT NULL,
    entry_type text NOT NULL,
    amount numeric(14,2) NOT NULL,
    balance_after numeric(14,2) NOT NULL,
    refund_id uuid,
    order_id uuid,
    payment_id uuid,
    idempotency_key text NOT NULL,
    note text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    topup_id uuid,
    CONSTRAINT ck_ledger_refs CHECK ((((entry_type <> 'refund_credit'::text) OR (refund_id IS NOT NULL)) AND ((entry_type <> ALL (ARRAY['purchase_debit'::text, 'purchase_reversal'::text])) OR (payment_id IS NOT NULL)) AND ((entry_type <> 'topup_credit'::text) OR (topup_id IS NOT NULL)) AND ((entry_type <> 'admin_adjustment'::text) OR ((note IS NOT NULL) AND (created_by IS NOT NULL))))),
    CONSTRAINT ck_ledger_sign CHECK ((((entry_type = ANY (ARRAY['refund_credit'::text, 'purchase_reversal'::text, 'topup_credit'::text])) AND (amount > (0)::numeric)) OR ((entry_type = 'purchase_debit'::text) AND (amount < (0)::numeric)) OR (entry_type = 'admin_adjustment'::text))),
    CONSTRAINT wallet_ledger_amount_check CHECK ((amount <> (0)::numeric)),
    CONSTRAINT wallet_ledger_entry_type_check CHECK ((entry_type = ANY (ARRAY['refund_credit'::text, 'purchase_debit'::text, 'purchase_reversal'::text, 'admin_adjustment'::text, 'topup_credit'::text])))
);

ALTER TABLE ONLY public.wallet_ledger
    ADD CONSTRAINT wallet_ledger_idempotency_key_key UNIQUE (idempotency_key);

ALTER TABLE ONLY public.wallet_ledger
    ADD CONSTRAINT wallet_ledger_pkey PRIMARY KEY (id);

CREATE INDEX ix_wallet_ledger_user ON public.wallet_ledger USING btree (user_id, id DESC);

CREATE UNIQUE INDEX uq_ledger_one_credit_per_refund ON public.wallet_ledger USING btree (refund_id) WHERE (entry_type = 'refund_credit'::text);

CREATE UNIQUE INDEX uq_ledger_one_credit_per_topup ON public.wallet_ledger USING btree (topup_id) WHERE (entry_type = 'topup_credit'::text);

CREATE UNIQUE INDEX uq_ledger_one_debit_per_payment ON public.wallet_ledger USING btree (payment_id) WHERE (entry_type = 'purchase_debit'::text);

CREATE UNIQUE INDEX uq_ledger_one_reversal_per_payment ON public.wallet_ledger USING btree (payment_id) WHERE (entry_type = 'purchase_reversal'::text);

CREATE TRIGGER trg_wallet_ledger_append_only BEFORE DELETE OR UPDATE ON public.wallet_ledger FOR EACH ROW EXECUTE FUNCTION public.forbid_mutation();

CREATE TRIGGER trg_wallet_ledger_apply BEFORE INSERT ON public.wallet_ledger FOR EACH ROW EXECUTE FUNCTION public.wallet_apply_entry();

ALTER TABLE ONLY public.wallet_ledger
    ADD CONSTRAINT wallet_ledger_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);

ALTER TABLE ONLY public.wallet_ledger
    ADD CONSTRAINT wallet_ledger_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id);

ALTER TABLE ONLY public.wallet_ledger
    ADD CONSTRAINT wallet_ledger_payment_id_fkey FOREIGN KEY (payment_id) REFERENCES public.payments(id);

ALTER TABLE ONLY public.wallet_ledger
    ADD CONSTRAINT wallet_ledger_refund_id_fkey FOREIGN KEY (refund_id) REFERENCES public.refunds(id);

ALTER TABLE ONLY public.wallet_ledger
    ADD CONSTRAINT wallet_ledger_topup_id_fkey FOREIGN KEY (topup_id) REFERENCES public.wallet_topups(id);

ALTER TABLE ONLY public.wallet_ledger
    ADD CONSTRAINT wallet_ledger_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.wallets(user_id);

-- funciones que usan sus triggers

CREATE FUNCTION public.forbid_mutation() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  RAISE EXCEPTION '% es append-only', TG_TABLE_NAME;
END $$;

CREATE FUNCTION public.wallet_apply_entry() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE new_balance numeric;
BEGIN
  UPDATE wallets SET balance = balance + NEW.amount
   WHERE user_id = NEW.user_id
   RETURNING balance INTO new_balance;      -- el CHECK (balance >= 0) frena el sobregiro
  IF NOT FOUND THEN
    RAISE EXCEPTION 'la billetera de % no existe', NEW.user_id;
  END IF;
  NEW.balance_after := new_balance;
  RETURN NEW;
END $$;

SET default_tablespace = '';

SET default_table_access_method = heap;
