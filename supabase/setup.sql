-- The shared database for the resort app. Paste all of it into Supabase, SQL Editor, and press Run.
-- Running it again after an update is safe: records stay.
--
-- How it works:
--   * The tables are in a schema the internet cannot reach. The app can only call the functions in this file.
--   * Every function first checks that the person is signed in and on the resort's list of people.
--   * Records keep the shapes in src/types.ts. A change there needs no change here, unless a rule below reads it.
--   * Prices, bills, payments and check-outs are worked out again here, the same way as in src/rules.ts, so a computer
--     that sends something else is refused. A change to those rules has to be made in both files.
--   * What goes in the activity list is written here, from the change itself.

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
  kind text not null check (kind in ('settings', 'roomTypes', 'roomSpecs', 'units', 'repairBlocks', 'jobs', 'guests', 'bookings', 'guestIds',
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
/* A database set up before a kind was added gets it here. */
alter table private.records drop constraint if exists records_kind_check;
alter table private.records add constraint records_kind_check check (kind in ('settings', 'roomTypes', 'roomSpecs', 'units', 'repairBlocks', 'jobs', 'guests',
  'bookings', 'guestIds', 'idDocuments', 'charges', 'payments', 'stockItems', 'stockMovements', 'staff', 'attendance'));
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
      -- A receptionist gives out cleaning and repairs, so sees who works here, but not their mobile numbers
      select coalesce(jsonb_agg(jsonb_build_array(r.kind, r.id,
        case when r.kind = 'staff' and me.role <> 'Owner' and r.body is not null then r.body || '{"mobile": ""}' else r.body end) order by r.position), '[]')
      from private.records r
      where r.revision > since and r.revision <= latest and (since > 0 or r.body is not null)
        and (me.role = 'Owner' or r.kind <> 'attendance')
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

/* Today at the resort. */
create or replace function private.today() returns date language sql stable set search_path = '' as
$$ select (now() at time zone 'Asia/Kolkata')::date $$;

/* A computer's clock may be a little off around midnight. */
create or replace function private.is_today(p_day text) returns boolean language sql stable set search_path = '' as
$$ select coalesce(p_day ~ '^\d{4}-\d{2}-\d{2}$' and abs(private.day(p_day) - private.today()) <= 1, false) $$;

create or replace function private.settings() returns jsonb language sql stable set search_path = '' as
$$ select body from private.records where kind = 'settings' and id = 'resort' $$;

create or replace function private.body_of(p_kind text, p_id text) returns jsonb language sql stable set search_path = '' as
$$ select body from private.records where kind = p_kind and id = p_id $$;

/* '26-27' for any day from April 2026 to March 2027. */
create or replace function private.financial_year(p_day date) returns text language sql immutable set search_path = '' as
$$ select to_char(p_day - interval '3 months', 'YY') || '-' || to_char(p_day + interval '9 months', 'YY') $$;

/* calculateBill in src/rules.ts. Amounts are in paise. */
create or replace function private.bill(b jsonb, out total numeric, out balance numeric, out waiting numeric)
language plpgsql stable set search_path = '' as $$
declare
  s jsonb := private.settings() || coalesce(b #> '{closed,gst}', '{}');
  nights int := case when b ->> 'status' in ('Cancelled', 'No-show') then 0 else private.day(b ->> 'checkOut') - private.day(b ->> 'checkIn') end;
  room numeric := ((b ->> 'pricePerNight')::numeric - (b ->> 'discountPerNight')::numeric + (b ->> 'extraBedPerNight')::numeric) * nights
    - case when nights = 0 then 0 else coalesce((b ->> 'discountInAll')::numeric, 0) end;
  rate numeric := (case when room <= (s ->> 'roomGstLimit')::numeric * nights then s ->> 'roomGstLow' else s ->> 'roomGstHigh' end)::numeric;
  extras numeric;
  half numeric;
begin
  select coalesce(sum((r.body ->> 'amount')::numeric), 0),
    coalesce(sum(floor((r.body ->> 'amount')::numeric * (r.body ->> 'gstRate')::numeric / 200 + 0.5)), 0)
  into extras, half from private.records r
  where r.kind = 'charges' and r.parent = b ->> 'id' and r.body is not null and r.body #>> '{correction,state}' is distinct from 'Approved';
  half := half + floor(room * rate / 200 + 0.5);
  total := floor((room + extras + half * 2) / 100 + 0.5) * 100;
  select total
      - coalesce(sum((r.body ->> 'amount')::numeric) filter (where r.body ->> 'kind' = 'Received'), 0)
      + coalesce(sum((r.body ->> 'amount')::numeric) filter (where r.body ->> 'kind' = 'Refunded' and r.body ->> 'approval' = 'Approved'), 0),
    coalesce(sum((r.body ->> 'amount')::numeric) filter (where r.body ->> 'kind' = 'Refunded' and r.body ->> 'approval' = 'Requested'), 0)
  into balance, waiting from private.records r
  where r.kind = 'payments' and r.parent = b ->> 'id' and r.body is not null and r.body #>> '{correction,state}' is distinct from 'Approved';
end $$;

/* A whole number of paise above zero. */
create or replace function private.is_amount(p jsonb) returns boolean language sql immutable set search_path = '' as
$$ select coalesce(jsonb_typeof(p) = 'number' and (p #>> '{}')::numeric > 0 and (p #>> '{}')::numeric % 1 = 0, false) $$;

/* The only change a saved charge or payment ever gets: staff say it is wrong, and the owner decides. */
create or replace function private.check_correction(owner boolean, old jsonb, new jsonb) returns void language plpgsql stable set search_path = '' as $$
declare
  was text := old #>> '{correction,state}';
  now_is text := new #>> '{correction,state}';
  waiting boolean := was is not distinct from 'Requested';
begin
  if (old - 'correction') <> (new - 'correction') then perform private.stop('This record cannot be changed once saved'); end if;
  if coalesce(private.body_of('bookings', new ->> 'bookingId') ->> 'status', '') not in ('Confirmed', 'Checked-in') then
    perform private.stop('This stay is finished, so its bill cannot be changed');
  end if;
  if new ->> 'kind' = 'Refunded' and new ->> 'approval' <> 'Approved' then perform private.stop('This refund was not paid out'); end if;
  if was = 'Approved' or btrim(coalesce(new #>> '{correction,reason}', '')) = ''
    or not coalesce((now_is = 'Requested' and not waiting) or now_is = 'Approved' or (now_is = 'Rejected' and waiting), false)
    or (waiting and old #> '{correction,reason}' <> new #> '{correction,reason}') then
    perform private.stop('This correction is not complete');
  end if;
  if now_is <> 'Requested' and not owner then perform private.stop('Only the owner can approve a correction'); end if;
end $$;

/* What createStay, editBooking, changeStay, checkIn, checkOut and cancelBooking in src/rules.ts allow. */
create or replace function private.check_booking(old jsonb, new jsonb) returns void language plpgsql stable set search_path = '' as $$
declare
  s jsonb := private.settings();
  room jsonb := private.body_of('roomTypes', private.body_of('units', new ->> 'unitId') ->> 'roomTypeId');
  breakfast boolean := new ->> 'mealPlan' = 'With breakfast';
  meal_cost numeric := (room ->> 'withBreakfastPrice')::numeric - (room ->> 'roomOnlyPrice')::numeric;
  price numeric := (new ->> 'pricePerNight')::numeric;
  discount numeric := (new ->> 'discountPerNight')::numeric;
  in_all numeric := coalesce((new ->> 'discountInAll')::numeric, 0);
  nights int := private.day(new ->> 'checkOut') - private.day(new ->> 'checkIn');
  bed numeric := (new ->> 'extraBedPerNight')::numeric;
  old_price numeric := (old ->> 'pricePerNight')::numeric;
  status text := new ->> 'status';
  ended boolean := status in ('Checked-out', 'Cancelled', 'No-show');
begin
  if price is null or discount is null or bed is null or status is null or ended <> (new ? 'closed')
    or new ->> 'mealPlan' is null or new ->> 'mealPlan' not in ('Room only', 'With breakfast')
    or not coalesce(private.day(new ->> 'checkOut') > private.day(new ->> 'checkIn'), false)
    or not private.is_amount(new -> 'adults') or not coalesce((new ->> 'children')::numeric >= 0, false)
    or private.body_of('guests', new ->> 'guestId') is null then
    perform private.stop('This booking is not complete');
  end if;

  if old is null then
    if status <> 'Confirmed' or new ? 'waived' then perform private.stop('A new booking starts as Confirmed'); end if;
    if private.day(new ->> 'checkIn') < private.today() - 1 then perform private.stop('Check-in cannot be in the past'); end if;
    if price is distinct from (case when breakfast then room ->> 'withBreakfastPrice' else room ->> 'roomOnlyPrice' end)::numeric
      or bed not in (0, (s ->> 'extraBedPrice')::numeric) then
      perform private.stop('The price of this room has changed, so nothing was saved. Check the price and try again.', 'changed');
    end if;
  else
    if status <> old ->> 'status' then
      if not ((old ->> 'status' = 'Confirmed' and status in ('Checked-in', 'Cancelled', 'No-show')) or (old ->> 'status' = 'Checked-in' and status = 'Checked-out')) then
        perform private.stop('A ' || (old ->> 'status') || ' booking cannot become ' || status);
      end if;
      -- Nothing else moves at the same moment, so the bill that is closed is the one everybody saw
      if (old - 'status') <> (new - 'status' - 'closed') then perform private.stop('This booking cannot be changed while it is being closed'); end if;
      if status = 'Checked-in' and private.day(new ->> 'checkIn') > private.today() + 1 then perform private.stop('This booking has not started yet'); end if;
    end if;
    if old ->> 'guestId' <> new ->> 'guestId' or old -> 'groupId' is distinct from new -> 'groupId' then
      perform private.stop('The guest of a booking cannot be changed');
    end if;
    if price <> old_price + (case when old ->> 'mealPlan' = new ->> 'mealPlan' then 0 when breakfast then meal_cost else -meal_cost end) then
      perform private.stop('The agreed price of a booking cannot be changed');
    end if;
    if bed <> (old ->> 'extraBedPerNight')::numeric and bed <> 0
      and not ((old ->> 'extraBedPerNight')::numeric = 0 and bed = (s ->> 'extraBedPrice')::numeric) then
      perform private.stop('The price of the extra bed is not right');
    end if;
    if old ->> 'checkIn' <> new ->> 'checkIn' and (old ->> 'status' <> 'Confirmed' or private.day(new ->> 'checkIn') < private.today() - 1) then
      perform private.stop('This check-in date cannot be used');
    end if;
    if old ->> 'checkOut' <> new ->> 'checkOut' and private.day(new ->> 'checkOut') < private.today() - 1 then
      perform private.stop('Check-out cannot be in the past');
    end if;
    if old -> 'waived' is distinct from new -> 'waived' and (
      old ->> 'status' <> 'Checked-in' or btrim(coalesce(new #>> '{waived,reason}', '')) = '' or not private.is_today(new #>> '{waived,until}')
    ) then
      perform private.stop('Extra nights can be left off only with a reason, while the guest is here');
    end if;
  end if;

  if (old is null or price <> old_price or discount <> (old ->> 'discountPerNight')::numeric or in_all <> coalesce((old ->> 'discountInAll')::numeric, 0)
    -- An amount agreed for more nights is not kept whole for fewer
    or in_all > 0 and nights < private.day(old ->> 'checkOut') - private.day(old ->> 'checkIn')) and (
    price <= 0 or discount < 0 or discount % 1 <> 0 or in_all < 0 or in_all % 1 <> 0
    or (discount * nights + in_all) * 100 > price * nights * (s ->> 'discountLimit')::numeric
  ) then
    perform private.stop('The discount is above ' || (s ->> 'discountLimit') || '% of the price');
  end if;
end $$;

/* What a receptionist may do. The owner may also do the rest. Some things nobody may do, such as changing an amount. */
create or replace function private.check_change(me private.people, p_kind text, p_id text, old jsonb, new jsonb, this bigint) returns void
language plpgsql stable set search_path = '' as $$
declare
  owner boolean := me.role = 'Owner';
  booking jsonb;
  extra text := regexp_replace(coalesce(new ->> 'description', ''), ' × \d+$', '');
begin
  if not owner and p_kind in ('settings', 'roomTypes', 'roomSpecs', 'staff', 'attendance', 'stockItems') then
    perform private.stop('Only the owner can change this');
  end if;
  if p_kind = 'jobs' then
    if old ? 'finished' then perform private.stop('This work is finished, so it cannot be changed'); end if;
    if new is null then return; end if;
    if coalesce(new ->> 'kind', '') not in ('Cleaning', 'Repair') or private.body_of('units', new ->> 'unitId') is null
      or not private.is_today(left(new ->> 'given', 10)) and old is null or new ->> 'given' is null
      or new ? 'finished' and not private.is_today(left(new ->> 'finished', 10))
      or old is not null and (old ->> 'unitId' <> new ->> 'unitId' or old ->> 'kind' <> new ->> 'kind') then
      perform private.stop('This work is not complete');
    end if;
    if private.body_of('staff', new ->> 'staffId') is null then perform private.stop('This person is not on the staff list'); end if;
    if exists (select 1 from private.records r where r.kind = 'jobs' and r.id <> p_id and r.body ->> 'unitId' = new ->> 'unitId'
      and r.body ->> 'kind' = new ->> 'kind' and not r.body ? 'finished') then
      perform private.stop('Somebody else gave out this work a moment ago, so nothing was saved.', 'changed');
    end if;
  end if;
  if new is null then
    if p_kind in ('repairBlocks', 'charges') then return; end if; -- charges are checked again in save_changes
    if not owner then perform private.stop('Only the owner can delete this'); end if;
    if p_kind not in ('units', 'roomTypes', 'roomSpecs', 'idDocuments') then perform private.stop('This record cannot be deleted'); end if;
    return;
  end if;
  if p_kind not in ('settings', 'attendance') and new ->> 'id' is distinct from p_id then perform private.stop('This record is not complete'); end if;
  if p_kind = 'units' and not owner and (old is null or (old - 'clean' - 'cleaning') <> (new - 'clean' - 'cleaning')) then
    perform private.stop('Only the owner can change a room');
  end if;
  if p_kind in ('guestIds', 'idDocuments', 'stockMovements') and old is not null then
    perform private.stop('This record cannot be changed once saved');
  end if;
  if p_kind = 'stockMovements' and not owner and (new ->> 'reason' <> 'Used' or (new ->> 'quantity')::numeric >= 0) then
    perform private.stop('Only the owner can record stock in or damaged stock');
  end if;
  if p_kind = 'guests' and (btrim(coalesce(new ->> 'name', '')) = '' or btrim(coalesce(new ->> 'mobile', '')) = '') then
    perform private.stop('A guest needs a name and a mobile number');
  end if;

  if p_kind = 'bookings' then
    if old ? 'closed' then perform private.stop('This stay is finished, so it cannot be changed'); end if;
    perform private.check_booking(old, new);
  end if;

  if p_kind in ('charges', 'payments', 'guestIds', 'idDocuments') and old is null then
    booking := private.body_of('bookings', new ->> 'bookingId');
    if booking is null then perform private.stop('This booking is no longer there'); end if;
    if new ? 'correction' then perform private.stop('This record is not complete'); end if;
  end if;
  if p_kind = 'guestIds' and length(coalesce(new ->> 'last4', '')) <> 4 then perform private.stop('Only the last 4 of an ID can be saved'); end if;

  if p_kind = 'charges' then
    if old is not null then perform private.check_correction(owner, old, new); return; end if;
    if not private.is_amount(new -> 'amount') or btrim(extra) = '' then perform private.stop('This charge is not complete'); end if;
    if not private.is_today(new ->> 'date') then perform private.stop('The date on this computer is wrong. Correct it and try again.'); end if;
    if booking ->> 'status' in ('Confirmed', 'Checked-in') then
      -- The GST rate comes from the list of services. Anything not on it takes 18%.
      if (new ->> 'gstRate')::numeric is distinct from coalesce(
        (select (e ->> 'gstRate')::numeric from jsonb_array_elements(private.settings() -> 'extras') e where e ->> 'name' in (extra, new ->> 'description') limit 1), 18) then
        perform private.stop('The GST rate of this service has changed, so nothing was saved. Try again.', 'changed');
      end if;
    elsif new ->> 'description' <> 'Cancellation charge' or booking ->> 'status' = 'Checked-out'
      or not exists (select 1 from private.records r where r.kind = 'bookings' and r.id = new ->> 'bookingId' and r.revision = this) then
      perform private.stop('This stay is finished, so charges cannot be added');
    end if;
  end if;

  if p_kind = 'payments' then
    if not private.is_amount(new -> 'amount') or coalesce(new ->> 'kind', '') not in ('Received', 'Refunded')
      or coalesce(new ->> 'mode', '') not in ('Cash', 'UPI', 'Card', 'Bank') then
      perform private.stop('This payment is not complete');
    end if;
    if old is null then
      if not private.is_today(new ->> 'date') then perform private.stop('The date on this computer is wrong. Correct it and try again.'); end if;
      if new ->> 'kind' = 'Received' and (new ? 'approval' or booking ->> 'status' not in ('Confirmed', 'Checked-in')) then
        perform private.stop('This stay is finished, so payments cannot be added');
      end if;
      if new ->> 'kind' = 'Refunded' and coalesce(new ->> 'approval', '') not in ('Requested', 'Approved') then perform private.stop('This payment is not complete'); end if;
      if not owner and new ->> 'kind' = 'Refunded' and new ->> 'approval' <> 'Requested' then
        perform private.stop('Only the owner can approve a refund');
      end if;
    elsif old -> 'correction' is distinct from new -> 'correction' then
      perform private.check_correction(owner, old, new);
    -- Money leaves the desk on the day the refund is approved, so its date moves to then
    elsif not owner or old ->> 'approval' is distinct from 'Requested' or coalesce(new ->> 'approval', '') not in ('Approved', 'Rejected')
      or (old - 'approval' - 'date') <> (new - 'approval' - 'date')
      or (old ->> 'date' <> new ->> 'date' and not private.is_today(new ->> 'date')) then
      perform private.stop('A saved payment cannot be changed. Only the owner can decide a refund');
    end if;
  end if;
end $$;

/* The bills this save touched, once all of it is in: p_received and p_refunded got money in or out, p_closed ended. */
create or replace function private.check_bills(this bigint, p_received text[], p_refunded text[], p_decided text[], p_closed text[]) returns void
language plpgsql stable set search_path = '' as $$
declare
  s jsonb := private.settings();
  touched text;
  b jsonb;
  sums record;
  year text;
  last bigint;
  given text;
  someone constant text := 'Someone else changed this a moment ago, so nothing was saved. The latest is now on the screen. Check it and try again.';
begin
  for touched in select distinct t from unnest(p_received || p_refunded || p_decided || p_closed) t loop
    b := private.body_of('bookings', touched);
    sums := private.bill(b);
    if touched = any (p_received) and sums.balance < 0 then perform private.stop('The payment is more than what is due'); end if;
    -- A kept advance is rounded to a whole rupee, so a few paise may be left over
    if (touched = any (p_refunded) and sums.balance + sums.waiting > 50) or (touched = any (p_decided) and sums.balance > 50) then
      perform private.stop('The guest is not owed this much');
    end if;

    if touched = any (p_closed) then
      if not private.is_today(b #>> '{closed,date}') then perform private.stop('The date on this computer is wrong. Correct it and try again.'); end if;
      if b #> '{closed,gst}' is distinct from
        jsonb_build_object('roomGstLow', s -> 'roomGstLow', 'roomGstHigh', s -> 'roomGstHigh', 'roomGstLimit', s -> 'roomGstLimit') then
        perform private.stop('The GST rates have changed, so nothing was saved. Check the bill and try again.', 'changed');
      end if;
      if exists (
        select 1 from private.records r where r.kind in ('charges', 'payments') and r.parent = touched and r.body #>> '{correction,state}' = 'Requested'
      ) then
        perform private.stop('A correction is waiting for the owner');
      end if;
      if b ->> 'status' = 'Checked-out' then
        if sums.balance <> 0 then perform private.stop('The bill must be settled before check-out'); end if;
        if private.day(b ->> 'checkOut') > greatest(private.today() + 1, private.day(b ->> 'checkIn') + 1) then
          perform private.stop('This stay has not ended yet');
        end if;
        if greatest(b ->> 'checkOut', b #>> '{waived,until}') < b #>> '{closed,date}' then
          perform private.stop('The guest stayed longer than booked. Charge or waive the extra nights first');
        end if;
      else
        if abs(sums.balance + sums.waiting) > 50 then perform private.stop('The advance must be returned or kept as a cancellation charge'); end if;
        if b ->> 'status' = 'No-show' and private.day(b ->> 'checkIn') > private.today() + 1 then perform private.stop('The guest is not due yet'); end if;
      end if;

      -- Rooms that leave together share the next number of the year. Nothing to charge, no number.
      given := b #>> '{closed,invoiceNo}';
      if (sums.total > 0) <> (given is not null) then perform private.stop('This invoice is not complete'); end if;
      if given is not null then
        year := private.financial_year(private.day(b #>> '{closed,date}'));
        select greatest(coalesce((s #>> array['invoicesUsed', year])::bigint, 0), coalesce(max(split_part(r.body #>> '{closed,invoiceNo}', '/', 3)::bigint), 0)) into last
        from private.records r
        where r.kind = 'bookings' and r.revision < this and r.body #>> '{closed,invoiceNo}' ~ ('^[^/]*/' || year || '/\d+$');
        if given <> (s #>> '{resort,prefix}') || '/' || year || '/' || lpad((last + 1)::text, greatest(4, length((last + 1)::text)), '0') then
          perform private.stop(someone, 'changed');
        end if;
      end if;
    end if;
  end loop;

  if exists (
    select 1 from private.records r where r.kind = 'bookings' and r.revision = this and r.body ->> 'status' = 'Checked-in'
      and (r.body ->> 'adults')::int <> (select count(*) from private.records g where g.kind = 'guestIds' and g.parent = r.id and g.body is not null)
  ) then
    perform private.stop('Record an ID for each adult first');
  end if;
end $$;

-- ---------- The activity list ----------

create or replace function private.rupees(p jsonb) returns text language sql immutable set search_path = '' as $$
  select '₹' || btrim(to_char(abs((p #>> '{}')::numeric) / 100, case when (p #>> '{}')::numeric % 100 = 0 then 'FM99,99,99,99,990' else 'FM99,99,99,99,990.00' end))
$$;
create or replace function private.short_date(p text) returns text language sql immutable set search_path = '' as
$$ select to_char(private.day(p), 'FMDD Mon') $$;

/* One change in a plain sentence, like src/log.ts, which does this when there is no shared database. */
create or replace function private.describe(p_kind text, p_id text, old jsonb, new jsonb) returns text language plpgsql stable set search_path = '' as $$
declare
  r jsonb := coalesce(new, old);
  who text;
  what text;
begin
  case p_kind
  when 'bookings' then
    who := p_id || ', ' || coalesce(private.body_of('guests', r ->> 'guestId') ->> 'name', 'Unknown guest') || ': ';
    if old is null then
      return who || 'booked ' || (r ->> 'unitId') || ', ' || private.short_date(r ->> 'checkIn') || ' to ' || private.short_date(r ->> 'checkOut')
        || ', ' || private.rupees(r -> 'pricePerNight') || ' a night'
        || case when (r ->> 'discountPerNight')::numeric > 0 then ', discount ' || private.rupees(r -> 'discountPerNight') || ' a night' else '' end
        || case when (r ->> 'discountInAll')::numeric > 0 then ', discount ' || private.rupees(r -> 'discountInAll') || ' in all' else '' end;
    end if;
    if old ->> 'status' <> new ->> 'status' then
      return who || lower(new ->> 'status') || coalesce(', invoice ' || (new #>> '{closed,invoiceNo}'), '');
    end if;
    if old -> 'waived' is distinct from new -> 'waived' then
      return who || 'extra nights to ' || private.short_date(new #>> '{waived,until}') || ' not charged, ' || (new #>> '{waived,reason}');
    end if;
    what := concat_ws(', ',
      case when old -> 'unitId' <> new -> 'unitId' then 'room ' || (new ->> 'unitId') || ', was ' || (old ->> 'unitId') end,
      case when old -> 'checkIn' <> new -> 'checkIn' or old -> 'checkOut' <> new -> 'checkOut' then
        private.short_date(new ->> 'checkIn') || ' to ' || private.short_date(new ->> 'checkOut') || ', was '
        || private.short_date(old ->> 'checkIn') || ' to ' || private.short_date(old ->> 'checkOut') end,
      case when old -> 'pricePerNight' <> new -> 'pricePerNight' then
        'price ' || private.rupees(new -> 'pricePerNight') || ', was ' || private.rupees(old -> 'pricePerNight') end,
      case when old -> 'discountPerNight' <> new -> 'discountPerNight' then
        'discount ' || private.rupees(new -> 'discountPerNight') || ', was ' || private.rupees(old -> 'discountPerNight') end,
      case when old -> 'discountInAll' is distinct from new -> 'discountInAll' then
        'discount in all ' || private.rupees(coalesce(new -> 'discountInAll', '0')) || ', was ' || private.rupees(coalesce(old -> 'discountInAll', '0')) end,
      case when old -> 'extraBedPerNight' <> new -> 'extraBedPerNight' then
        case when (new ->> 'extraBedPerNight')::numeric > 0 then 'extra bed added' else 'extra bed removed' end end);
    return who || coalesce(nullif(what, ''), 'booking details changed');
  when 'payments', 'charges' then
    what := (r ->> 'bookingId') || ': ' || case
      when p_kind = 'charges' then (r ->> 'description') || ', ' || private.rupees(r -> 'amount')
      when r ->> 'kind' = 'Received' then private.rupees(r -> 'amount') || ' received by ' || (r ->> 'mode')
      else 'refund of ' || private.rupees(r -> 'amount') || ' ' || lower(r ->> 'approval') end;
    if new is null then return what || ' taken off, booking cancelled'; end if;
    if old is not null and old -> 'correction' is distinct from new -> 'correction' then
      return what || case new #>> '{correction,state}' when 'Requested' then ' reported wrong' when 'Approved' then ' cancelled' else ' kept, correction rejected' end
        || ': ' || (new #>> '{correction,reason}');
    end if;
    return what || case when p_kind = 'charges' then ' added to the bill' else '' end;
  when 'guests' then return case when old is null then 'Guest ' || (r ->> 'name') || ' added' else 'Guest details of ' || (r ->> 'name') || ' changed' end;
  -- Names only. The numbers on an ID never go in here.
  when 'guestIds' then return (r ->> 'bookingId') || ': ' || coalesce(r ->> 'idType', 'ID') || ' of ' || coalesce(r ->> 'name', '') || ' recorded';
  when 'idDocuments' then
    return (r ->> 'bookingId') || ': ' || case when new is null then 'scanned ' else '' end || coalesce(r ->> 'idType', 'ID') || ' of ' || coalesce(r ->> 'name', '')
      || case when new is null then ' deleted' else ' scanned' end;
  when 'units' then
    return 'Room ' || p_id || case
      when old is null then ' added'
      when new is null then ' removed'
      when (old - 'clean' - 'cleaning') <> (new - 'clean' - 'cleaning') then ' changed in Settings'
      when coalesce((new ->> 'clean')::boolean, false) then ' marked clean'
      when coalesce((new ->> 'cleaning')::boolean, false) then ' being cleaned'
      else ' marked dirty' end;
  when 'repairBlocks' then
    return case when old is null then (r ->> 'unitId') || ' blocked for repair: ' || coalesce(r ->> 'reason', '')
      when new is null or new ? 'done' then 'Repair of ' || (r ->> 'unitId') || ' ended'
      else 'Repair of ' || (r ->> 'unitId') || ' now ready on ' || (r ->> 'to') end;
  when 'jobs' then
    return (r ->> 'kind') || ' of ' || (r ->> 'unitId') || case when new is null then ' taken back'
      else case when new ? 'finished' then ' finished by ' when new ? 'started' then ' started by ' else ' given to ' end
        || coalesce(private.body_of('staff', r ->> 'staffId') ->> 'name', 'staff') end;
  when 'stockMovements' then
    return coalesce(private.body_of('stockItems', r ->> 'itemId') ->> 'name', 'Stock') || ': ' || lower(r ->> 'reason') || ', ' || abs((r ->> 'quantity')::numeric);
  when 'stockItems' then return 'Stock item ' || coalesce(r ->> 'name', '') || ' saved';
  when 'staff' then return 'Staff record of ' || coalesce(r ->> 'name', '') || ' saved';
  when 'attendance' then return 'Attendance marked';
  when 'roomSpecs' then return 'Room specifications changed';
  else return case when old -> 'scannerOff' is distinct from new -> 'scannerOff' and p_kind = 'settings'
    then 'ID scanning switched ' || case when new ? 'scannerOff' then 'off' else 'on' end
    else 'Prices, GST or resort settings changed' end;
  end case;
end $$;

/*
 * Saves everything in p_changes, or nothing. Each change is [kind, id, record], with null for a deleted record.
 * p_seen is the last save this computer knew about. If someone has changed the same thing since, nothing is saved.
 * p_replace throws every record away first. Only the owner can, for Start fresh and for putting a backup back.
 * p_note says why, and is used only then: every other save is described in the activity list by the server itself.
 * Gives back what load_changes gives.
 */
drop function if exists public.save_changes(bigint, jsonb, text[], boolean);
drop function if exists private.check_change(private.people, text, jsonb, jsonb);
create or replace function public.save_changes(p_seen bigint, p_changes jsonb, p_replace boolean default false, p_note text default '')
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  me private.people := private.me();
  this bigint;
  change jsonb;
  k text;
  i text;
  was jsonb;
  given jsonb;
  received text[] := '{}';
  refunded text[] := '{}';
  decided text[] := '{}';
  closed text[] := '{}';
  taken_off text[] := '{}';
  done text[] := '{}';
  line text;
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
      perform private.check_change(me, k, i, was, given, this);
      if k = 'bookings' and given ? 'closed' then closed := closed || i; end if;
      if k = 'payments' and was is null then
        if given ->> 'kind' = 'Received' then received := received || (given ->> 'bookingId'); else refunded := refunded || (given ->> 'bookingId'); end if;
      elsif k = 'payments' and was ->> 'approval' = 'Requested' and given ->> 'approval' = 'Approved' then
        decided := decided || (given ->> 'bookingId');
      end if;
      -- Many of these can come at once, such as a specification for 40 rooms, and one line says it
      line := private.describe(k, i, was, given);
      if k = 'units' and line like '% changed in Settings' then line := 'Rooms changed in Settings'; end if;
      if not (line = any (done)) then done := done || line; end if;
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
    -- Extras leave a bill only when the booking is cancelled
    if exists (
      select 1 from unnest(taken_off) as t (booking) where not exists (
        select 1 from private.records b
        where b.kind = 'bookings' and b.id = t.booking and b.revision = this and b.body ->> 'status' in ('Cancelled', 'No-show')
      )
    ) then
      perform private.stop('A charge cannot be taken off a bill');
    end if;
    perform private.check_bills(this, received, refunded, decided, closed);
  else
    done := array[coalesce(nullif(btrim(p_note), ''), 'All records replaced')];
  end if;

  insert into private.activity (revision, user_id, name, role, text)
  select this, me.user_id, me.name, me.role, left(l.text, 500) from unnest(done) with ordinality as l (text, n) order by n;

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
revoke all on function public.load_changes(bigint), public.save_changes(bigint, jsonb, boolean, text), public.list_people(),
  public.save_person(uuid, text, text, boolean), public.can_see_scans(), public.can_delete_scan(text, text) from public, anon;
grant execute on function public.load_changes(bigint), public.save_changes(bigint, jsonb, boolean, text), public.list_people(),
  public.save_person(uuid, text, text, boolean), public.can_see_scans(), public.can_delete_scan(text, text) to authenticated;
