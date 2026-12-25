-- The shared database for the resort app. Paste all of it into Supabase, SQL Editor, and press Run.
-- Running it again after an update is safe: records stay.
--
-- How it works:
--   * The tables are in a schema the internet cannot reach. The app can only call the functions in this file.
--   * Every function first checks that the person is signed in and on the resort's list of people.
--   * Records keep the shapes in src/types.ts. A change there needs no change here, unless a rule below reads it.

create extension if not exists btree_gist with schema extensions;
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- ---------- Tables ----------

create table if not exists private.people (
  user_id uuid primary key references auth.users (id) on delete cascade,
  name text not null check (btrim(name) <> ''),
  role text not null check (role in ('Owner', 'Receptionist')),
  active boolean not null default true
);

create sequence if not exists private.revision;
create sequence if not exists private.position;

/* 'YYYY-MM-DD' to a date. The built-in way depends on a setting, so it cannot be used in the room rule below. */
create or replace function private.day(p text) returns date language sql immutable strict set search_path = '' as
$$ select make_date(split_part(p, '-', 1)::int, split_part(p, '-', 2)::int, split_part(p, '-', 3)::int) $$;

create table if not exists private.records (
  kind text not null check (kind in ('settings', 'roomTypes', 'roomSpecs', 'units', 'repairBlocks', 'guests', 'bookings', 'guestIds',
    'idDocuments', 'charges', 'payments', 'stockItems', 'stockMovements', 'staff', 'attendance')),
  id text not null,
  /* Empty once deleted. The row stays, so other computers learn that it went. */
  body jsonb,
  /* What it belongs to: a payment belongs to its booking. Two people cannot change the same one at the same time. */
  parent text not null generated always as (coalesce(body ->> 'bookingId', body ->> 'itemId', id)) stored,
  /* The save that last changed it. Later saves have higher numbers. */
  revision bigint not null,
  /* Keeps lists in the order things were added. */
  position bigint not null default nextval('private.position'),
  primary key (kind, id),
  /* The same room can never be promised twice for one night, whatever any computer sends. */
  constraint one_booking_per_room exclude using gist (
    (body ->> 'unitId') with =,
    daterange(private.day(body ->> 'checkIn'), private.day(body ->> 'checkOut')) with &&
  ) where (kind = 'bookings' and body is not null and body ->> 'status' in ('Confirmed', 'Checked-in')) deferrable initially deferred
);
create index if not exists records_revision on private.records (revision);
create index if not exists records_parent on private.records (parent);

/* What was done, by whom. Nothing in this file changes or deletes an entry. */
create table if not exists private.activity (
  id bigint generated always as identity primary key,
  revision bigint not null,
  at timestamptz not null default now(),
  user_id uuid,
  name text not null,
  role text not null,
  text text not null
);
create index if not exists activity_revision on private.activity (revision);

alter table private.people enable row level security;
alter table private.records enable row level security;
alter table private.activity enable row level security;

-- ---------- Who is asking ----------

create or replace function private.me() returns private.people language plpgsql stable security definer set search_path = '' as $$
declare me private.people;
begin
  select * into me from private.people where user_id = auth.uid() and active;
  if me.user_id is null then
    raise exception 'This login has no access to the resort’s records. Ask the owner to add you.' using hint = 'no-access';
  end if;
  return me;
end $$;

-- ---------- Reading ----------

/* Everything changed after p_since. 0 gives all of it. */
create or replace function public.load_changes(p_since bigint) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me private.people := private.me();
  since bigint := p_since;
  latest bigint;
begin
  select coalesce(max(revision), 0) into latest from private.records;
  -- The database was set up again: start over
  if since > latest then since := 0; end if;
  return jsonb_build_object(
    'revision', latest,
    'all', since = 0,
    'name', me.name,
    'role', me.role,
    'records', (
      select coalesce(jsonb_agg(jsonb_build_array(r.kind, r.id, r.body) order by r.position), '[]')
      from private.records r
      where r.revision > since and r.revision <= latest and (since > 0 or r.body is not null)
        and (me.role = 'Owner' or r.kind not in ('staff', 'attendance'))
    ),
    'log', case when me.role = 'Owner' then (
      select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'at', a.at, 'role', a.role, 'name', a.name, 'text', a.text) order by a.id), '[]')
      from (select * from private.activity where revision > since and revision <= latest order by id desc limit 2000) a
    ) else '[]' end
  );
end $$;

-- ---------- Saving ----------

create or replace function private.stop(reason text, hint text default 'refused') returns void language plpgsql set search_path = '' as $$
begin raise exception '%', reason using hint = hint; end $$;

/* What a receptionist may do. The owner may also do the rest. Some things nobody may do, such as changing a payment. */
create or replace function private.check_change(me private.people, p_kind text, old jsonb, new jsonb) returns void
language plpgsql set search_path = '' as $$
declare owner boolean := me.role = 'Owner';
begin
  if not owner and p_kind in ('settings', 'roomTypes', 'roomSpecs', 'staff', 'attendance', 'stockItems') then
    perform private.stop('Only the owner can change this');
  end if;
  if new is null then
    if p_kind in ('repairBlocks', 'charges') then return; end if; -- charges are checked again in save_changes
    if not owner then perform private.stop('Only the owner can delete this'); end if;
    if p_kind not in ('units', 'roomTypes', 'roomSpecs', 'idDocuments') then perform private.stop('This record cannot be deleted'); end if;
    return;
  end if;
  if p_kind = 'units' and not owner and (old is null or (old - 'clean' - 'cleaning') <> (new - 'clean' - 'cleaning')) then
    perform private.stop('Only the owner can change a room');
  end if;
  if p_kind in ('charges', 'guestIds', 'idDocuments', 'stockMovements') and old is not null then
    perform private.stop('This record cannot be changed once saved');
  end if;
  if p_kind = 'stockMovements' and not owner and (new ->> 'reason' <> 'Used' or (new ->> 'quantity')::numeric >= 0) then
    perform private.stop('Only the owner can record stock in or damaged stock');
  end if;
  if p_kind = 'payments' then
    if coalesce((new ->> 'amount')::numeric, 0) <= 0 or coalesce(new ->> 'kind', '') not in ('Received', 'Refunded') then
      perform private.stop('This payment is not complete');
    end if;
    if old is null then
      if not owner and new ->> 'kind' = 'Refunded' and coalesce(new ->> 'approval', '') <> 'Requested' then
        perform private.stop('Only the owner can approve a refund');
      end if;
    elsif not owner or old ->> 'approval' is distinct from 'Requested' or (old - 'approval') <> (new - 'approval') then
      perform private.stop('A saved payment cannot be changed. Only the owner can decide a refund');
    end if;
  end if;
  if p_kind = 'bookings' and old ? 'closed' then
    perform private.stop('This stay is finished, so it cannot be changed');
  end if;
end $$;

/*
 * Saves everything in p_changes, or nothing. Each change is [kind, id, record], with null for a deleted record.
 * p_seen is the last save this computer knew about. If someone has changed the same thing since, nothing is saved.
 * p_replace throws every record away first. Only the owner can, for Start fresh and for putting a backup back.
 * Gives back what load_changes gives.
 */
create or replace function public.save_changes(p_seen bigint, p_changes jsonb, p_log text[], p_replace boolean default false)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  me private.people := private.me();
  this bigint;
  change jsonb;
  k text;
  i text;
  was jsonb;
  given jsonb;
  closing text[] := '{}';
  taken_off text[] := '{}';
  someone constant text := 'Someone else changed this a moment ago, so nothing was saved. The latest is now on the screen. Check it and try again.';
begin
  -- One save at a time. They are quick, and it means the checks below see every earlier save.
  perform pg_advisory_xact_lock(7261001);
  this := nextval('private.revision');

  if p_replace then
    if me.role <> 'Owner' then perform private.stop('Only the owner can replace the records'); end if;
    update private.records r set body = null, revision = this where r.body is not null;
  end if;

  for change in select value from jsonb_array_elements(p_changes) loop
    k := change ->> 0;
    i := change ->> 1;
    given := nullif(change -> 2, 'null'::jsonb);
    if k is null or i is null or (given is not null and jsonb_typeof(given) <> 'object') then perform private.stop('This change is not complete'); end if;
    was := null;
    select r.body into was from private.records r where r.kind = k and r.id = i;

    if not p_replace then
      if exists (
        select 1 from private.records r
        where r.revision > p_seen and r.revision < this
          and ((r.kind = k and r.id = i) or r.parent = coalesce(given ->> 'bookingId', given ->> 'itemId', was ->> 'bookingId', was ->> 'itemId', i))
      ) then
        perform private.stop(someone, 'changed');
      end if;
      if was is not distinct from given then continue; end if;
      perform private.check_change(me, k, was, given);
      if k = 'bookings' and not coalesce(was ? 'closed', false) and given #>> '{closed,invoiceNo}' is not null then
        closing := closing || (given #>> '{closed,invoiceNo}');
      end if;
      if k = 'charges' and given is null then taken_off := taken_off || (was ->> 'bookingId'); end if;
    end if;

    insert into private.records as r (kind, id, body, revision) values (k, i, given, this)
    on conflict (kind, id) do update set
      body = excluded.body,
      revision = excluded.revision,
      -- Back after being deleted: it goes to the end, like anything new
      position = case when r.body is null then excluded.position else r.position end;
  end loop;

  begin
    set constraints private.one_booking_per_room immediate;
  exception when exclusion_violation then
    perform private.stop('That room was booked for one of these nights a moment ago, so nothing was saved. Choose another room.', 'changed');
  end;

  if not p_replace then
    if exists (
      select 1 from private.records b
      join private.records r on r.kind = 'repairBlocks' and r.body ->> 'unitId' = b.body ->> 'unitId'
        and r.body ->> 'from' < b.body ->> 'checkOut' and r.body ->> 'to' > b.body ->> 'checkIn'
      where b.kind = 'bookings' and b.body ->> 'status' in ('Confirmed', 'Checked-in') and (b.revision = this or r.revision = this)
    ) then
      perform private.stop('That room has a repair and a booking on the same night, so nothing was saved.', 'changed');
    end if;
    if exists (
      select 1 from private.records b
      where b.kind = 'bookings' and b.body ->> 'status' in ('Confirmed', 'Checked-in')
        and not exists (select 1 from private.records u where u.kind = 'units' and u.id = b.body ->> 'unitId' and u.body is not null)
    ) then
      perform private.stop('That room was removed or booked a moment ago, so nothing was saved.', 'changed');
    end if;
    -- Rooms that leave together share a number. Nothing saved earlier may have it.
    if exists (select 1 from private.records b where b.kind = 'bookings' and b.revision < this and b.body #>> '{closed,invoiceNo}' = any (closing)) then
      perform private.stop(someone, 'changed');
    end if;
    -- Extras leave a bill only when the booking is cancelled
    if exists (
      select 1 from unnest(taken_off) as t (booking) where not exists (
        select 1 from private.records b
        where b.kind = 'bookings' and b.id = t.booking and b.revision = this and b.body ->> 'status' in ('Cancelled', 'No-show')
      )
    ) then
      perform private.stop('A charge cannot be taken off a bill');
    end if;
  end if;

  insert into private.activity (revision, user_id, name, role, text)
  select this, me.user_id, me.name, me.role, left(line, 500) from unnest(p_log[1:200]) with ordinality as l (line, n) order by n;

  return public.load_changes(p_seen);
end $$;

-- ---------- People ----------

/* Everyone with a login, for the owner. Someone with no role yet cannot see anything. */
create or replace function public.list_people() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if (private.me()).role <> 'Owner' then perform private.stop('Only the owner can see this list'); end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'email', u.email, 'name', p.name, 'role', p.role, 'active', coalesce(p.active, false))
      order by u.created_at), '[]')
    from auth.users u left join private.people p on p.user_id = u.id
  );
end $$;

create or replace function public.save_person(p_id uuid, p_name text, p_role text, p_active boolean) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  if (private.me()).role <> 'Owner' then perform private.stop('Only the owner can change who has access'); end if;
  if btrim(coalesce(p_name, '')) = '' then perform private.stop('Enter a name'); end if;
  if p_role is null or p_role not in ('Owner', 'Receptionist') then perform private.stop('Choose Owner or Receptionist'); end if;
  perform pg_advisory_xact_lock(7261002);
  insert into private.people (user_id, name, role, active) values (p_id, btrim(p_name), p_role, p_active)
  on conflict (user_id) do update set name = excluded.name, role = excluded.role, active = excluded.active;
  if not exists (select 1 from private.people where role = 'Owner' and active) then
    perform private.stop('There must always be one owner with access');
  end if;
  return public.list_people();
end $$;

/* Only for the SQL Editor, for the first owner. The app cannot call it. */
create or replace function private.make_owner(p_email text, p_name text) returns text language plpgsql set search_path = '' as $$
begin
  insert into private.people (user_id, name, role) select id, p_name, 'Owner' from auth.users where lower(email) = lower(btrim(p_email))
  on conflict (user_id) do update set name = excluded.name, role = 'Owner', active = true;
  if not found then raise exception 'No login has this email. Add it first in Authentication, Users.'; end if;
  return p_name || ' is now the owner';
end $$;

-- ---------- Scanned IDs ----------

create or replace function public.can_see_scans() returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from private.people where user_id = auth.uid() and active) $$;

/* The owner, or the person who has just added a picture that no record uses, when the save did not go through. */
create or replace function public.can_delete_scan(p_name text, p_added_by text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from private.people p where p.user_id = auth.uid() and p.active and (
      p.role = 'Owner' or (
        p_added_by = auth.uid()::text and not exists (
          select 1 from private.records r
          where r.kind = 'idDocuments' and r.body -> 'pages' @> jsonb_build_array(jsonb_build_object('imageKey', p_name))
        )
      )
    )
  )
$$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('id-scans', 'id-scans', false, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Staff see ID scans" on storage.objects;
create policy "Staff see ID scans" on storage.objects for select to authenticated using (bucket_id = 'id-scans' and (select public.can_see_scans()));
drop policy if exists "Staff add ID scans" on storage.objects;
create policy "Staff add ID scans" on storage.objects for insert to authenticated with check (bucket_id = 'id-scans' and (select public.can_see_scans()));
drop policy if exists "Owner deletes ID scans" on storage.objects;
create policy "Owner deletes ID scans" on storage.objects for delete to authenticated using (bucket_id = 'id-scans' and public.can_delete_scan(name, owner_id));

-- ---------- Who may call what ----------

revoke all on all functions in schema private from public, anon, authenticated;
revoke all on function public.load_changes(bigint), public.save_changes(bigint, jsonb, text[], boolean), public.list_people(),
  public.save_person(uuid, text, text, boolean), public.can_see_scans(), public.can_delete_scan(text, text) from public, anon;
grant execute on function public.load_changes(bigint), public.save_changes(bigint, jsonb, text[], boolean), public.list_people(),
  public.save_person(uuid, text, text, boolean), public.can_see_scans(), public.can_delete_scan(text, text) to authenticated;
