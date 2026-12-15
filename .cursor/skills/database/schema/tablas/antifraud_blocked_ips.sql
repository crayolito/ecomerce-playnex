-- tabla: antifraud_blocked_ips

-- generado de db/schema.sql (última migración 0031) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.antifraud_blocked_ips (
    id uuid DEFAULT uuidv7() NOT NULL,
    ip inet NOT NULL,
    reason text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.antifraud_blocked_ips
    ADD CONSTRAINT antifraud_blocked_ips_ip_key UNIQUE (ip);

ALTER TABLE ONLY public.antifraud_blocked_ips
    ADD CONSTRAINT antifraud_blocked_ips_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.antifraud_blocked_ips
    ADD CONSTRAINT antifraud_blocked_ips_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);
