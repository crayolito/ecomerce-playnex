// schema-index: parte un dump de pg_dump en índice + un archivo por tabla, sin perder nada.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, cpSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(here, '..', 'db', 'schema-index.mjs');
const blk = (name, type, body) => `--\n-- Name: ${name}; Type: ${type}; Schema: public; Owner: -\n--\n\n${body}\n\n\n`;
const DUMP = '--\n-- PostgreSQL database dump\n--\n\nSET statement_timeout = 0;\n\n' +
  blk('set_updated_at()', 'FUNCTION', "CREATE FUNCTION public.set_updated_at() RETURNS trigger\n    LANGUAGE plpgsql\n    AS $$ BEGIN NEW.updated_at = now(); RETURN NEW; END $$;") +
  blk('suelta()', 'FUNCTION', 'CREATE FUNCTION public.suelta() RETURNS int LANGUAGE sql AS $$ SELECT 1 $$;') +
  blk('users', 'TABLE', 'CREATE TABLE public.users (\n    id uuid NOT NULL,\n    email text NOT NULL\n);') +
  blk('wallets', 'TABLE', 'CREATE TABLE public.wallets (\n    user_id uuid NOT NULL,\n    balance numeric DEFAULT 0 NOT NULL,\n    updated_at timestamp with time zone,\n    CONSTRAINT wallets_balance_check CHECK ((balance >= (0)::numeric))\n);') +
  blk('users users_pkey', 'CONSTRAINT', 'ALTER TABLE ONLY public.users\n    ADD CONSTRAINT users_pkey PRIMARY KEY (id);') +
  blk('wallets wallets_pkey', 'CONSTRAINT', 'ALTER TABLE ONLY public.wallets\n    ADD CONSTRAINT wallets_pkey PRIMARY KEY (user_id);') +
  blk('ix_users_email', 'INDEX', 'CREATE UNIQUE INDEX ix_users_email ON public.users USING btree (email);') +
  blk('wallets trg_wallets_updated_at', 'TRIGGER', 'CREATE TRIGGER trg_wallets_updated_at BEFORE UPDATE ON public.wallets FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();') +
  blk('wallets wallets_user_id_fkey', 'FK CONSTRAINT', 'ALTER TABLE ONLY public.wallets\n    ADD CONSTRAINT wallets_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);') +
  "--\n-- PostgreSQL database dump complete\n--\n\n--\n-- Dbmate schema migrations\n--\n\nINSERT INTO public.schema_migrations (version) VALUES\n    ('0001'),\n    ('0002');\n";

function repo() {
  const dir = mkdtempSync(join(tmpdir(), 'schema-idx-'));
  execFileSync('git', ['init', '-q'], { cwd: dir });
  mkdirSync(join(dir, '.cursor', 'scripts', 'db'), { recursive: true });
  mkdirSync(join(dir, '.cursor', 'skills', 'database', 'schema'), { recursive: true });
  mkdirSync(join(dir, 'db'));
  cpSync(SCRIPT, join(dir, '.cursor', 'scripts', 'db', 'schema-index.mjs'));
  writeFileSync(join(dir, 'db', 'schema.sql'), DUMP);
  writeFileSync(join(dir, '.cursor', 'skills', 'database', 'schema', 'notes.md'), '- Fuente: `db/schema.sql`\n');
  const run = (...a) => spawnSync('node', [join(dir, '.cursor', 'scripts', 'db', 'schema-index.mjs'), ...a], { cwd: dir, encoding: 'utf8' });
  const S = join(dir, '.cursor', 'skills', 'database', 'schema');
  return { dir, run, S, done: () => rmSync(dir, { recursive: true, force: true }) };
}

test('cada tabla trae TODO lo suyo: constraints, FKs, índices, triggers y la función del trigger', () => {
  const r = repo();
  assert.equal(r.run().status, 0);
  const w = readFileSync(join(r.S, 'tablas', 'wallets.sql'), 'utf8');
  for (const s of ['CREATE TABLE public.wallets', 'wallets_balance_check', 'wallets_pkey', 'wallets_user_id_fkey', 'trg_wallets_updated_at', 'CREATE FUNCTION public.set_updated_at']) assert.ok(w.includes(s), s);
  assert.ok(readFileSync(join(r.S, 'tablas', 'users.sql'), 'utf8').includes('ix_users_email'));
  assert.ok(readFileSync(join(r.S, '_global.sql'), 'utf8').includes('public.suelta'));
  r.done();
});

test('el índice muestra columnas, PK y relaciones en ambos sentidos', () => {
  const r = repo(); r.run();
  const i = readFileSync(join(r.S, 'INDICE.md'), 'utf8');
  assert.match(i, /`users` — 2 col: id, email \| PK id \| ← wallets \| 1 idx/);
  assert.match(i, /`wallets` — 3 col: user_id, balance, updated_at \| PK user_id \| → users \| 1 trg/);
  assert.match(i, /última migración 0002/);
  r.done();
});

test('no se pierde ningún bloque del dump', () => {
  const r = repo(); r.run();
  const all = readFileSync(join(r.S, '_global.sql'), 'utf8') + readdirSync(join(r.S, 'tablas')).map((f) => readFileSync(join(r.S, 'tablas', f), 'utf8')).join('');
  for (const m of DUMP.matchAll(/^(CREATE|ALTER)[^\n]*/gm)) assert.ok(all.includes(m[0]), m[0]);
  r.done();
});

test('determinista y --check: al día pasa; si el dump cambia sin regenerar, falla', () => {
  const r = repo(); r.run();
  assert.equal(r.run('--check').status, 0);
  writeFileSync(join(r.dir, 'db', 'schema.sql'), DUMP.replace('email text NOT NULL', 'email text NOT NULL,\n    phone text'));
  const c = r.run('--check');
  assert.equal(c.status, 1);
  assert.match(c.stderr, /desactualizado/);
  r.run();
  assert.equal(r.run('--check').status, 0);
  r.done();
});

test('proyecto sin esquema declarado: --check no da rojo', () => {
  const r = repo();
  writeFileSync(join(r.S, 'notes.md'), '# sin fuente todavía\n');
  rmSync(join(r.dir, 'db'), { recursive: true });
  assert.equal(r.run('--check').status, 0);
  r.done();
});
