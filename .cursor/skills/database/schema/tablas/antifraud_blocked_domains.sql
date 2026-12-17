-- tabla: antifraud_blocked_domains

-- generado de db/schema.sql (última migración 0036) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.antifraud_blocked_domains (
    id uuid DEFAULT uuidv7() NOT NULL,
    domain public.citext NOT NULL,
    reason text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.antifraud_blocked_domains
    ADD CONSTRAINT antifraud_blocked_domains_domain_key UNIQUE (domain);

ALTER TABLE ONLY public.antifraud_blocked_domains
    ADD CONSTRAINT antifraud_blocked_domains_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.antifraud_blocked_domains
    ADD CONSTRAINT antifraud_blocked_domains_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);
