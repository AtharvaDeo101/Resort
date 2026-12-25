// The database rules on a real Postgres inside Node, for tests. It stands in for the parts Supabase brings itself.

import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist'

const supabaseItself = `
  create role anon; create role authenticated;
  create schema extensions; create schema auth; create schema storage;
  grant usage on schema public, auth, storage, extensions to anon, authenticated;
  alter default privileges in schema public grant execute on functions to anon, authenticated;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text unique, created_at timestamptz not null default clock_timestamp());
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.user', true), '')::uuid $$;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (bucket_id text, name text, owner_id text, body text, type text, primary key (bucket_id, name));
  alter table storage.objects enable row level security;
  grant select, insert, update, delete on storage.objects to anon, authenticated;
`

export async function localDatabase() {
  const db = new PGlite({ extensions: { btree_gist } })
  await db.exec(supabaseItself)
  const setup = readFileSync(new URL('./setup.sql', import.meta.url), 'utf8')
  await db.exec(setup)

  const addLogin = async (email: string): Promise<string> =>
    (await db.query<{ id: string }>('insert into auth.users (email) values ($1) returning id', [email])).rows[0].id
  /** Runs as this person, the way Supabase does. No person means not signed in. */
  const as = <T>(user: string | null, sql: string, values: unknown[] = []): Promise<T[]> =>
    db.transaction(async (tx) => {
      await tx.query(`select set_config('request.user', $1, true)`, [user ?? ''])
      await tx.exec(`set local role ${user ? 'authenticated' : 'anon'}`)
      return (await tx.query<T>(sql, values)).rows
    })
  const call = async <T>(user: string | null, name: string, args: Record<string, unknown> = {}): Promise<T> => {
    const names = Object.keys(args)
    const list = names.map((n, i) => `${n} => $${i + 1}${n === 'p_changes' ? '::jsonb' : ''}`).join(', ')
    const values = names.map((n) => (n === 'p_changes' ? JSON.stringify(args[n]) : args[n]))
    return (await as<{ out: T }>(user, `select public.${name}(${list}) as out`, values))[0].out
  }
  return { db, setup, addLogin, as, call }
}
