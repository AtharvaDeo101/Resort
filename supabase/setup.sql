-- The shared database for the resort app. Paste all of it into Supabase, SQL Editor, and press Run.
-- Running it again after an update is safe: records stay.
--
-- How it works:
--   * The tables are in a schema the internet cannot reach. The app can only call the functions in this file.
--   * Every function first checks that the person is signed in and on the resort's list of people.
--   * Records keep the shapes in src/types.ts. A change there needs no change here, unless a rule below reads it.
--   * Prices, bills, payments and check-outs are worked out again here, the same way as in src/rules.ts, so a computer
--     that sends something else is refused. A change to those rules has to be made in both files.
--   * What the app's own rules refuse is refused here too, for a computer that does not run the app: numbers have to be
--     numbers, dates days of the calendar, rooms have to hold their guests, and one save or one record can only be so big.
--     The sizes are at the top of save_changes.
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
  since bigint;
  latest bigint;
begin
  select coalesce(max(revision), 0) into latest from private.records;
  -- The database was set up again, or the number makes no sense: start over
  since := case when p_since between 1 and latest then p_since else 0 end;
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

/* A date as the app writes it, to compare with the dates in the records. */
create or replace function private.iso(p_day date) returns text language sql stable set search_path = '' as
$$ select to_char(p_day, 'YYYY-MM-DD') $$;

/* Exactly 'YYYY-MM-DD' and a day of the calendar: not '2027-1-5', not 30 February. The app compares dates as text. */
create or replace function private.is_day(p text) returns boolean language plpgsql immutable set search_path = '' as $$
declare
  y int;
  m int;
  d int;
begin
  if p is null or p !~ '^\d{4}-\d{2}-\d{2}$' then return false; end if;
  y := left(p, 4)::int;
  m := substr(p, 6, 2)::int;
  d := right(p, 2)::int;
  return y > 0 and m between 1 and 12 and d between 1 and
    case when m in (4, 6, 9, 11) then 30 when m <> 2 then 31 when (y % 4 = 0 and y % 100 <> 0) or y % 400 = 0 then 29 else 28 end;
end $$;

/* A computer's clock may be a little off around midnight. */
create or replace function private.is_today(p_day text) returns boolean language sql stable set search_path = '' as
$$ select case when private.is_day(p_day) then abs(private.day(p_day) - private.today()) <= 1 else false end $$;

/* A full time as the app writes it, such as '2026-12-28T05:30:00.000Z'. */
create or replace function private.is_time(p jsonb) returns boolean language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p) = 'string' and p #>> '{}' ~ '^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d{1,3})?Z$'
    then private.is_day(left(p #>> '{}', 10)) else false end
$$;

/* Text with something in it. */
create or replace function private.has_text(p jsonb) returns boolean language sql immutable set search_path = '' as
$$ select case when jsonb_typeof(p) = 'string' then btrim(p #>> '{}') <> '' else false end $$;

create or replace function private.settings() returns jsonb language sql stable set search_path = '' as
$$ select body from private.records where kind = 'settings' and id = 'resort' $$;

create or replace function private.body_of(p_kind text, p_id text) returns jsonb language sql stable set search_path = '' as
$$ select body from private.records where kind = p_kind and id = p_id $$;

/* '26-27' for any day from April 2026 to March 2027. */
create or replace function private.financial_year(p_day date) returns text language sql immutable set search_path = '' as
$$ select to_char(p_day - interval '3 months', 'YY') || '-' || to_char(p_day + interval '9 months', 'YY') $$;

/*
 * chargedNights in src/rules.ts: the nights of the stay that are paid for. Extra nights the guest stayed and was let off
 * lie inside the stay's dates and are counted in waived.nights. At least one night is always charged.
 */
create or replace function private.charged_nights(b jsonb) returns numeric language sql immutable set search_path = '' as $$
  select n.nights - greatest(0, least(coalesce((b #>> '{waived,nights}')::numeric, 0), n.nights - 1))
  from (select private.day(b ->> 'checkOut') - private.day(b ->> 'checkIn') as nights) n
$$;

/* calculateBill in src/rules.ts. Amounts are in paise. */
create or replace function private.bill(b jsonb, out total numeric, out balance numeric, out waiting numeric)
language plpgsql stable set search_path = '' as $$
declare
  s jsonb := private.settings() || coalesce(b #> '{closed,gst}', '{}');
  -- A stay that never happened has no room charge, only a cancellation charge if one was kept
  stayed boolean := coalesce(b ->> 'status' not in ('Cancelled', 'No-show'), true);
  nights numeric := case when stayed then private.charged_nights(b) else 0 end;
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
  -- A stay is rounded to a whole rupee. A cancellation charge is exactly what was kept of the advance, paise and all
  total := room + extras + half * 2;
  if stayed then total := floor(total / 100 + 0.5) * 100; end if;
  select total
      - coalesce(sum((r.body ->> 'amount')::numeric) filter (where r.body ->> 'kind' = 'Received'), 0)
      + coalesce(sum((r.body ->> 'amount')::numeric) filter (where r.body ->> 'kind' = 'Refunded' and r.body ->> 'approval' = 'Approved'), 0),
    coalesce(sum((r.body ->> 'amount')::numeric) filter (where r.body ->> 'kind' = 'Refunded' and r.body ->> 'approval' = 'Requested'), 0)
  into balance, waiting from private.records r
  where r.kind = 'payments' and r.parent = b ->> 'id' and r.body is not null and r.body #>> '{correction,state}' is distinct from 'Approved';
end $$;

/*
 * A whole number in this range, sent as a number: the text "100" is not one, and neither is 1.5.
 * The app reads at most ₹99,99,99,999.99 from what is typed, which is 99,999,999,999 paise, so nothing is above that.
 */
create or replace function private.is_whole(p jsonb, p_from numeric default 0, p_to numeric default 99999999999) returns boolean
language sql immutable set search_path = '' as
$$ select case when jsonb_typeof(p) = 'number' then (p #>> '{}')::numeric % 1 = 0 and (p #>> '{}')::numeric between p_from and p_to else false end $$;

/* A whole number of paise above zero. */
create or replace function private.is_amount(p jsonb) returns boolean language sql immutable set search_path = '' as
$$ select private.is_whole(p, 1) $$;

/* takesExtraBed in src/rules.ts: only the rooms the owner marked. Until any room is marked, every room can. */
create or replace function private.takes_extra_bed(p_unit text) returns boolean language sql stable set search_path = '' as $$
  with beds as (select array_agg(r.id) as ids from private.records r where r.kind = 'roomSpecs' and r.body -> 'extraBed' = 'true'::jsonb)
  select not exists (select 1 from private.records u, beds where u.kind = 'units' and u.body -> 'specIds' ?| beds.ids)
    or exists (select 1 from private.records u, beds where u.kind = 'units' and u.id = p_unit and u.body -> 'specIds' ?| beds.ids)
$$;

/*
 * True when a record brings in a text of more than 1,000 letters. Nothing typed in the app is that long.
 * A long text the record already had may stay, so an old record can still be changed.
 * Pictures are kept as text too, so they are left out here; the size of the whole record is checked in save_changes.
 */
create or replace function private.long_text(p_kind text, old jsonb, new jsonb) returns boolean language sql immutable set search_path = '' as $$
  with now_is as (select case p_kind when 'stockItems' then new - 'photo' when 'settings' then new #- '{resort,logo}' #- '{resort,paperLogo}' else new end as body)
  select case when length(now_is.body::text) <= 1000 then false else exists (
    select 1 from jsonb_path_query(now_is.body, 'strict $.** ? (@.type() == "string")') t
    where length(t #>> '{}') > 1000
      and not exists (select 1 from jsonb_path_query(coalesce(old, '{}'), 'strict $.** ? (@.type() == "string")') o where o = t)
  ) end from now_is
$$;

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
  if was = 'Approved' or not coalesce(private.has_text(new #> '{correction,reason}'), false)
    or not coalesce((now_is = 'Requested' and not waiting) or now_is = 'Approved' or (now_is = 'Rejected' and waiting), false)
    or (waiting and old #> '{correction,reason}' <> new #> '{correction,reason}') then
    perform private.stop('This correction is not complete');
  end if;
  if now_is <> 'Requested' and not owner then perform private.stop('Only the owner can approve a correction'); end if;
end $$;

/* What createStay, editBooking, changeStay, waiveOverstay, checkIn, checkOut and cancelBooking in src/rules.ts allow. */
drop function if exists private.check_booking(jsonb, jsonb);
create or replace function private.check_booking(owner boolean, old jsonb, new jsonb) returns void language plpgsql stable set search_path = '' as $$
declare
  s jsonb := private.settings();
  today date := private.today();
  unit_id text := new ->> 'unitId';
  room jsonb := private.body_of('roomTypes', private.body_of('units', new ->> 'unitId') ->> 'roomTypeId');
  old_room jsonb := private.body_of('roomTypes', private.body_of('units', old ->> 'unitId') ->> 'roomTypeId');
  breakfast boolean := new ->> 'mealPlan' = 'With breakfast';
  status text := new ->> 'status';
  ended boolean := status in ('Checked-out', 'Cancelled', 'No-show');
  new_dates boolean := old is null or old ->> 'checkIn' <> new ->> 'checkIn' or old ->> 'checkOut' <> new ->> 'checkOut';
  moved boolean := old is not null and old ->> 'unitId' <> new ->> 'unitId';
  meal_cost numeric;
  price numeric;
  agreed numeric;
  dearer numeric := 0;
  discount numeric;
  in_all numeric;
  nights int;
  charged numeric;
  bed numeric;
  old_bed numeric;
  old_price numeric;
  guests numeric;
  holds numeric;
  last numeric;
begin
  -- Numbers come as numbers and dates as days of the calendar. Text that only looks like one is read differently by the app.
  if not private.is_amount(new -> 'pricePerNight') or jsonb_typeof(new -> 'discountPerNight') is distinct from 'number'
    or jsonb_typeof(new -> 'extraBedPerNight') is distinct from 'number' or (new ? 'discountInAll' and jsonb_typeof(new -> 'discountInAll') <> 'number')
    or not private.is_whole(new -> 'adults', 1) or not private.is_whole(new -> 'children')
    or status is null or ended <> (new ? 'closed') or coalesce(new ->> 'mealPlan', '') not in ('Room only', 'With breakfast')
    or not private.is_day(new ->> 'checkIn') or not private.is_day(new ->> 'checkOut') or new ->> 'checkOut' <= new ->> 'checkIn'
    or jsonb_typeof(new -> 'guestId') is distinct from 'string' or jsonb_typeof(new -> 'unitId') is distinct from 'string'
    or (new ? 'groupId' and jsonb_typeof(new -> 'groupId') <> 'string') or (new ? 'requests' and jsonb_typeof(new -> 'requests') <> 'string')
    or (new ? 'closed' and jsonb_typeof(new -> 'closed') <> 'object') or (new ? 'waived' and jsonb_typeof(new -> 'waived') <> 'object')
    or (new -> 'waived' ? 'nights' and not private.is_whole(new #> '{waived,nights}', 1))
    or private.body_of('guests', new ->> 'guestId') is null then
    perform private.stop('This booking is not complete');
  end if;
  price := (new ->> 'pricePerNight')::numeric;
  discount := (new ->> 'discountPerNight')::numeric;
  in_all := coalesce((new ->> 'discountInAll')::numeric, 0);
  bed := (new ->> 'extraBedPerNight')::numeric;
  nights := private.day(new ->> 'checkOut') - private.day(new ->> 'checkIn');
  charged := private.charged_nights(new);
  old_price := (old ->> 'pricePerNight')::numeric;
  old_bed := (old ->> 'extraBedPerNight')::numeric;
  meal_cost := (room ->> 'withBreakfastPrice')::numeric - (room ->> 'roomOnlyPrice')::numeric;

  if old is null then
    if status <> 'Confirmed' or new ? 'waived' then perform private.stop('A new booking starts as Confirmed'); end if;
    -- nextBookingId in src/newBooking.ts: the resort's letters, then the number after the highest so far
    select coalesce(max(substring(r.id from '(?:^|-)(\d+)$')::numeric), 0) into last from private.records r where r.kind = 'bookings' and r.body is not null;
    if new ->> 'id' is distinct from (s #>> '{resort,prefix}') || '-' || (greatest(last, 1000) + 1)::text then
      perform private.stop('This booking number is not the next one, so nothing was saved. Try again.', 'changed');
    end if;
    if private.day(new ->> 'checkIn') < today - 1 then perform private.stop('Check-in cannot be in the past'); end if;
    if room is null then perform private.stop('There is no room ' || unit_id || '. Choose another room.'); end if;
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
      if status = 'Checked-in' and private.day(new ->> 'checkIn') > today + 1 then perform private.stop('This booking has not started yet'); end if;
      if status = 'Checked-in' and private.day(new ->> 'checkOut') < today then perform private.stop('This booking has already ended'); end if;
    end if;
    if old ->> 'guestId' <> new ->> 'guestId' or old -> 'groupId' is distinct from new -> 'groupId' then
      perform private.stop('The guest of a booking cannot be changed');
    end if;

    -- The price stays as agreed, plus or minus what breakfast costs now
    agreed := old_price + (case when old ->> 'mealPlan' = new ->> 'mealPlan' then 0 when breakfast then meal_cost else -meal_cost end);
    -- priceAfterMove in src/rules.ts: a move to a dearer kind of room raises it by the difference between the two list prices.
    -- Only the owner can give the dearer room at the old price, because that is a discount, and discounts have a limit.
    if moved then
      dearer := greatest(0, coalesce(
        (case when old ->> 'mealPlan' = 'With breakfast' then room ->> 'withBreakfastPrice' else room ->> 'roomOnlyPrice' end)::numeric
        - (case when old ->> 'mealPlan' = 'With breakfast' then old_room ->> 'withBreakfastPrice' else old_room ->> 'roomOnlyPrice' end)::numeric, 0));
    end if;
    if dearer > 0 and price <> agreed + dearer and not (owner and price = agreed) then
      perform private.stop(unit_id || ' costs more, so the price becomes ' || private.rupees(to_jsonb(agreed + dearer))
        || ' a night. Only the owner can keep the old price. Nothing was saved.', 'changed');
    end if;
    if dearer = 0 and price <> agreed then perform private.stop('The agreed price of a booking cannot be changed'); end if;

    if bed <> old_bed and bed <> 0 and not (old_bed = 0 and bed = (s ->> 'extraBedPrice')::numeric) then
      perform private.stop('The price of the extra bed is not right');
    end if;
    if old ->> 'checkIn' <> new ->> 'checkIn' and (old ->> 'status' <> 'Confirmed' or private.day(new ->> 'checkIn') < today - 1) then
      perform private.stop('This check-in date cannot be used');
    end if;
    if old ->> 'checkOut' <> new ->> 'checkOut' and private.day(new ->> 'checkOut') < today - 1 then
      perform private.stop('Check-out cannot be in the past');
    end if;

    -- Extra nights that were let off lie inside the stay, so it cannot be cut short of them
    if old ->> 'checkOut' <> new ->> 'checkOut' and new ->> 'checkOut' < old #>> '{waived,until}' then
      perform private.stop('Extra nights to ' || private.short_date(old #>> '{waived,until}') || ' were left off this bill, so check-out cannot be before then');
    end if;
    if old -> 'waived' is distinct from new -> 'waived' and not coalesce(
      -- waiveOverstay in src/rules.ts: the guest stayed on, and the nights from the booked check-out to today are let off.
      -- The stay now runs to today, the nights are counted on the booking, and nothing else about it changes.
      (old ->> 'status' = 'Checked-in' and status = 'Checked-in' and (old - 'checkOut' - 'waived') = (new - 'checkOut' - 'waived')
        -- Up to today and not a day more: a clock that is a little fast must not give tonight away
        and new ->> 'checkOut' between private.iso(today - 1) and private.iso(today)
        and old ->> 'checkOut' < new ->> 'checkOut' and new #>> '{waived,until}' = new ->> 'checkOut'
        and private.has_text(new #> '{waived,reason}')
        and (new #>> '{waived,nights}')::numeric = coalesce((old #>> '{waived,nights}')::numeric, 0) + (private.day(new ->> 'checkOut') - private.day(old ->> 'checkOut'))
        -- Nights let off before they were counted, up to today or later, are not let off twice
        and not coalesce(not old -> 'waived' ? 'nights' and old #>> '{waived,until}' >= new ->> 'checkOut', false))
      -- changeStay: nights let off before they were counted on the booking are counted when the stay is made longer
      or (old ? 'waived' and not old -> 'waived' ? 'nights' and old ->> 'checkOut' < new ->> 'checkOut' and old ->> 'checkOut' < old #>> '{waived,until}'
        and new -> 'waived' = old -> 'waived' || jsonb_build_object('nights', private.day(old #>> '{waived,until}') - private.day(old ->> 'checkOut'))),
      false) then
      perform private.stop('Extra nights can be left off only for a guest who has stayed on, up to today and with a reason');
    end if;
  end if;

  -- farRefusal in src/rules.ts: one wrong digit in a year is stopped here
  if new_dates and new ->> 'checkIn' > private.iso(today + 731) then
    perform private.stop('A stay can start two years from today at most. Check the year');
  end if;
  -- Letting extra nights off only writes down a stay as long as it already was
  if new_dates and nights > 365 and old -> 'waived' is not distinct from new -> 'waived' then
    perform private.stop('A stay can be 365 nights at most. Check the dates');
  end if;
  if (old is null or old -> 'source' is distinct from new -> 'source') and coalesce(new ->> 'source', '') not in ('Walk-in', 'Phone', 'Travel site', 'Agent') then
    perform private.stop('Choose how the booking came: Walk-in, Phone, Travel site or Agent');
  end if;

  -- roomHolds and takesExtraBed in src/rules.ts: the guests fit the room, with one more for an extra bed
  holds := (room ->> 'maxGuests')::numeric + case when bed > 0 then 1 else 0 end;
  guests := (new ->> 'adults')::numeric + (new ->> 'children')::numeric;
  -- A booking made before the room's limit was lowered already holds more. It can change, but not grow.
  if old is not null and not moved and (bed > 0) = (old_bed > 0) then
    holds := greatest(holds, (old ->> 'adults')::numeric + (old ->> 'children')::numeric);
  end if;
  if guests > holds then
    perform private.stop(unit_id || ' holds ' || holds || case when holds = 1 then ' guest' else ' guests' end || ' at most');
  end if;
  if bed > 0 and (old is null or moved or old_bed = 0) and not private.takes_extra_bed(unit_id) then
    perform private.stop('An extra bed does not fit in ' || unit_id);
  end if;

  -- The discount limit, on the nights that are paid for. An amount agreed for more nights is not kept whole for fewer.
  -- A price that went up with a move to a dearer room is not a new discount.
  if old is null or (price <> old_price and not (moved and old ->> 'mealPlan' = new ->> 'mealPlan'))
    or discount <> (old ->> 'discountPerNight')::numeric or in_all <> coalesce((old ->> 'discountInAll')::numeric, 0)
    or in_all > 0 and charged < private.charged_nights(old) then
    if discount < 0 or discount % 1 <> 0 or in_all < 0 or in_all % 1 <> 0 then perform private.stop('Enter a discount of zero or more'); end if;
    if (discount * charged + in_all) * 100 > price * charged * (s ->> 'discountLimit')::numeric
      -- Taking the amount off again, with the price and the discount a night as they were, is never too much
      and not coalesce(discount = (old ->> 'discountPerNight')::numeric and in_all = 0 and price >= old_price, false) then
      perform private.stop('The discount is above ' || (s ->> 'discountLimit') || '% of the price');
    end if;
  end if;
end $$;

/* What a receptionist may do. The owner may also do the rest. Some things nobody may do, such as changing an amount. */
create or replace function private.check_change(me private.people, p_kind text, p_id text, old jsonb, new jsonb, this bigint) returns void
language plpgsql stable set search_path = '' as $$
declare
  owner boolean := me.role = 'Owner';
  today date := private.today();
  booking jsonb;
  other jsonb;
  amount numeric;
  text_found text;
  -- listedService in src/rules.ts: 'Dinner × 3' is the listed service Dinner, however the spaces were typed
  extra text := regexp_replace(coalesce(new ->> 'description', ''), '\s*×\s*\d+$', '');
  id_types constant text[] := array['Aadhaar', 'PAN card', 'Driving licence', 'Passport', 'Voter ID', 'Other ID'];
begin
  if not owner and p_kind in ('settings', 'roomTypes', 'roomSpecs', 'staff', 'attendance', 'stockItems') then
    perform private.stop('Only the owner can change this');
  end if;
  if new is not null and private.long_text(p_kind, old, new) then
    perform private.stop('A text here is longer than 1,000 letters. Shorten it and try again.');
  end if;

  -- giveJob, startJob, startCleaning, markRoom, endRepair and dropJob in src/rules.ts
  if p_kind = 'jobs' then
    if old ? 'finished' then perform private.stop('This work is finished, so it cannot be changed'); end if;
    if new is null then return; end if;
    if coalesce(new ->> 'kind', '') not in ('Cleaning', 'Repair') or private.body_of('units', new ->> 'unitId') is null
      or not private.is_time(new -> 'given') or (new ? 'started' and not private.is_time(new -> 'started')) or (new ? 'finished' and not private.is_time(new -> 'finished'))
      -- Each time is written when the thing is done, so it is of today
      or ((old is null or old -> 'given' <> new -> 'given') and not private.is_today(left(new ->> 'given', 10)))
      or (new ? 'started' and old -> 'started' is distinct from new -> 'started' and not private.is_today(left(new ->> 'started', 10)))
      or (new ? 'finished' and not private.is_today(left(new ->> 'finished', 10)))
      or (old is not null and (old ->> 'unitId' <> new ->> 'unitId' or old ->> 'kind' <> new ->> 'kind')) then
      perform private.stop('This work is not complete');
    end if;
    -- New work that is already started or finished was written by one computer, so its times are in order
    if old is null and (
      (new ->> 'started')::timestamptz < (new ->> 'given')::timestamptz
      or (new ->> 'finished')::timestamptz < greatest((new ->> 'given')::timestamptz, (new ->> 'started')::timestamptz)
    ) then
      perform private.stop('This work cannot be finished before it was given out');
    end if;
    other := private.body_of('staff', new ->> 'staffId');
    if other is null then perform private.stop('This person is not on the staff list'); end if;
    if (old is null or old ->> 'staffId' <> new ->> 'staffId') and other -> 'active' is distinct from 'true'::jsonb then
      perform private.stop('This person is not active');
    end if;
    if exists (select 1 from private.records r where r.kind = 'jobs' and r.id <> p_id and r.body ->> 'unitId' = new ->> 'unitId'
      and r.body ->> 'kind' = new ->> 'kind' and not r.body ? 'finished') then
      perform private.stop('Somebody else gave out this work a moment ago, so nothing was saved.', 'changed');
    end if;
  end if;

  -- blockForRepair, moveRepair and endRepair in src/rules.ts. A finished repair stays as it is.
  if p_kind = 'repairBlocks' then
    if old ? 'done' then perform private.stop('This repair is finished, so it cannot be changed'); end if;
    if new is null then
      -- Only a repair that has not started is taken away. One that has started is marked finished and kept.
      if old ->> 'from' < private.iso(today - 1) then
        perform private.stop('This repair has started, so it stays on record. Mark it finished instead.');
      end if;
      return;
    end if;
    if new ->> 'id' is distinct from p_id or jsonb_typeof(new -> 'id') <> 'string' or jsonb_typeof(new -> 'unitId') is distinct from 'string'
      or not private.is_day(new ->> 'from') or not private.is_day(new ->> 'to') or jsonb_typeof(new -> 'reason') is distinct from 'string'
      or (new ? 'done' and (old is null or new -> 'done' <> 'true'::jsonb)) then
      perform private.stop('This repair is not complete');
    end if;
    if old is null then
      if private.body_of('units', new ->> 'unitId') is null then perform private.stop('There is no room ' || (new ->> 'unitId')); end if;
      if new ->> 'from' < private.iso(today - 1) then perform private.stop('A repair cannot start in the past'); end if;
      if new ->> 'to' <= new ->> 'from' then perform private.stop('The day it is ready must be after the start date'); end if;
      if new ->> 'from' > private.iso(today + 731) then perform private.stop('A repair can start two years from today at most. Check the year'); end if;
      if private.day(new ->> 'to') - private.day(new ->> 'from') > 365 then perform private.stop('A repair can be 365 days at most. Check the dates'); end if;
      if btrim(new ->> 'reason') = '' then perform private.stop('Enter the reason for the repair'); end if;
    elsif new ? 'done' then
      -- Finished today, which frees the room from today. One that is past its date already gave the room back then.
      if (old - 'to') <> (new - 'to' - 'done') or not (
        (new ->> 'to' = old ->> 'to' and old ->> 'to' <= private.iso(today + 1))
        or (private.is_today(new ->> 'to') and new ->> 'to' < old ->> 'to' and old ->> 'from' < new ->> 'to')
      ) then
        perform private.stop('A repair is marked finished on the day it is finished, and nothing else about it changes');
      end if;
    else
      if (old - 'to') <> (new - 'to') then perform private.stop('Only the day a repair is ready can be changed'); end if;
      if new ->> 'to' < private.iso(today) then perform private.stop('The day it is ready must be after today'); end if;
      if new ->> 'to' <= new ->> 'from' then perform private.stop('The day it is ready must be after the start date'); end if;
      if private.day(new ->> 'to') - greatest(private.day(new ->> 'from'), today + 1) > 365 then
        perform private.stop('A repair can be 365 days at most. Check the date');
      end if;
    end if;
    return;
  end if;

  if new is null then
    if p_kind = 'charges' then return; end if; -- charges are checked again in save_changes
    if not owner then perform private.stop('Only the owner can delete this'); end if;
    if p_kind not in ('units', 'roomTypes', 'roomSpecs', 'idDocuments') then perform private.stop('This record cannot be deleted'); end if;
    return;
  end if;
  if p_kind = 'settings' and p_id <> 'resort' then perform private.stop('This record is not complete'); end if;
  if p_kind = 'attendance' and p_id is distinct from (new ->> 'staffId') || ' ' || (new ->> 'date') then perform private.stop('This record is not complete'); end if;
  if p_kind not in ('settings', 'attendance') and (new ->> 'id' is distinct from p_id or jsonb_typeof(new -> 'id') <> 'string') then
    perform private.stop('This record is not complete');
  end if;

  -- saveSettings, setScanner, setTwoSided and saveLayout
  if p_kind = 'settings' then
    if jsonb_typeof(new -> 'resort') is distinct from 'object' or not private.has_text(new -> 'resortName')
      or jsonb_typeof(new -> 'extras') is distinct from 'array' or jsonb_typeof(new -> 'twoSidedIds') is distinct from 'array'
      or (new ? 'scannerOff' and new -> 'scannerOff' <> 'true'::jsonb) or (new ? 'layout' and jsonb_typeof(new -> 'layout') <> 'array')
      or (new ? 'invoicesUsed' and jsonb_typeof(new -> 'invoicesUsed') <> 'object') then
      perform private.stop('These settings are not complete');
    end if;
    if exists (select 1 from jsonb_array_elements(new -> 'twoSidedIds') t where coalesce(t #>> '{}', '') <> all (id_types))
      or exists (select 1 from jsonb_each(coalesce(new -> 'invoicesUsed', '{}')) u where not private.is_whole(u.value, 0, 999999999)) then
      perform private.stop('These settings are not complete');
    end if;
    if not private.is_whole(new -> 'roomGstLow', 0, 100) or not private.is_whole(new -> 'roomGstHigh', 0, 100) or not private.is_whole(new -> 'discountLimit', 0, 100)
      or exists (select 1 from jsonb_array_elements(new -> 'extras') e where not private.is_whole(e -> 'gstRate', 0, 100)) then
      perform private.stop('GST rates and the discount limit must be whole numbers from 0 to 100');
    end if;
    if not private.is_amount(new -> 'roomGstLimit') or not private.is_amount(new -> 'extraBedPrice')
      or exists (select 1 from jsonb_array_elements(new -> 'extras') e where not private.is_amount(e -> 'price')) then
      perform private.stop('Every price must be above zero');
    end if;
    if exists (select 1 from jsonb_array_elements(new -> 'extras') e where not private.has_text(e -> 'name')) then
      perform private.stop('Enter a name for every service');
    end if;
    if exists (select 1 from jsonb_array_elements(new -> 'extras') e where e ? 'food' and e -> 'food' <> 'true'::jsonb) then
      perform private.stop('These settings are not complete');
    end if;
    if (new ->> 'roomGstLow')::numeric > (new ->> 'roomGstHigh')::numeric then
      perform private.stop('The lower GST rate for rooms cannot be above the higher one');
    end if;
    -- The bill writes 'Dinner × 2' for two dinners and keeps 'Cancellation charge' for cancelled bookings
    select e ->> 'name' into text_found from jsonb_array_elements(new -> 'extras') e
    where e ->> 'name' like '%×%' or lower(btrim(e ->> 'name')) = 'cancellation charge' limit 1;
    if text_found is not null then
      perform private.stop('“' || text_found || '” cannot be a service name: the bill uses × and “Cancellation charge” itself');
    end if;
    select min(e ->> 'name') into text_found from jsonb_array_elements(new -> 'extras') e group by lower(btrim(e ->> 'name')) having count(*) > 1 limit 1;
    if text_found is not null then perform private.stop(text_found || ' is in the services twice'); end if;
    if coalesce(new #>> '{resort,prefix}', '') !~ '^[A-Z]{1,4}$' then perform private.stop('Booking numbers start with 1 to 4 letters, such as SR'); end if;
  end if;

  if p_kind = 'roomTypes' then
    if not private.has_text(new -> 'name') then perform private.stop('Enter a name for every room type'); end if;
    if not private.is_whole(new -> 'maxGuests', 1, 50) then perform private.stop('Maximum guests must be a whole number from 1 to 50'); end if;
    if not private.is_amount(new -> 'roomOnlyPrice') or not private.is_amount(new -> 'withBreakfastPrice') then
      perform private.stop('Every price must be above zero');
    end if;
    if (new ->> 'withBreakfastPrice')::numeric < (new ->> 'roomOnlyPrice')::numeric then
      perform private.stop((new ->> 'name') || ': the price with breakfast cannot be below the room-only price');
    end if;
    -- A room type cannot be made smaller than the guests already booked into its rooms
    if (new ->> 'maxGuests')::numeric < (old ->> 'maxGuests')::numeric then
      select b.id || ' has ' || ((b.body ->> 'adults')::numeric + (b.body ->> 'children')::numeric) || ' guests in ' || (b.body ->> 'unitId') into text_found
      from private.records b join private.records u on u.kind = 'units' and u.id = b.body ->> 'unitId' and u.body ->> 'roomTypeId' = p_id
      where b.kind = 'bookings' and b.body ->> 'status' in ('Confirmed', 'Checked-in')
        and (b.body ->> 'adults')::numeric + (b.body ->> 'children')::numeric
          > (new ->> 'maxGuests')::numeric + case when (b.body ->> 'extraBedPerNight')::numeric > 0 then 1 else 0 end
      order by b.position limit 1;
      if text_found is not null then perform private.stop(text_found || '. Change that booking first, or keep the maximum'); end if;
    end if;
  end if;
  if p_kind = 'roomSpecs' and (not private.has_text(new -> 'name') or (new ? 'extraBed' and new -> 'extraBed' <> 'true'::jsonb)) then
    perform private.stop('This specification is not complete');
  end if;

  -- markRoom and startCleaning for anybody; addUnit, saveUnit and the specifications for the owner
  if p_kind = 'units' then
    if not owner and (old is null or (old - 'clean' - 'cleaning') <> (new - 'clean' - 'cleaning')) then
      perform private.stop('Only the owner can change a room');
    end if;
    if jsonb_typeof(new -> 'clean') is distinct from 'boolean' or (new ? 'cleaning' and new -> 'cleaning' <> 'true'::jsonb)
      or jsonb_typeof(new -> 'roomTypeId') is distinct from 'string' or jsonb_typeof(new -> 'specIds') is distinct from 'array'
      -- Being cleaned is said only of a room that is not clean yet
      or ((old is null or old -> 'clean' <> new -> 'clean' or old -> 'cleaning' is distinct from new -> 'cleaning') and new -> 'clean' = 'true'::jsonb and new ? 'cleaning') then
      perform private.stop('This room is not complete');
    end if;
    if (old is null or old ->> 'roomTypeId' <> new ->> 'roomTypeId') and private.body_of('roomTypes', new ->> 'roomTypeId') is null then
      perform private.stop('Choose a room type');
    end if;
    -- The layout lists rooms with commas and spaces between them, and reads '-' as a gap
    if old is null and p_id !~ '^[A-Z0-9][A-Z0-9-]{0,7}$' then
      perform private.stop('A unit number is up to 8 letters and digits with no spaces, such as 101 or C1');
    end if;
  end if;

  if p_kind in ('guestIds', 'idDocuments', 'stockMovements') and old is not null then
    perform private.stop('This record cannot be changed once saved');
  end if;

  -- recordStock and addStockItem
  if p_kind = 'stockItems' and (not private.has_text(new -> 'name') or not private.has_text(new -> 'unitOfMeasure')
    or not private.is_whole(new -> 'lowStockLevel', 0, 9007199254740991) or (new ? 'photo' and jsonb_typeof(new -> 'photo') <> 'string')) then
    perform private.stop('This stock item is not complete');
  end if;
  if p_kind = 'stockMovements' then
    if coalesce(new ->> 'reason', '') not in ('Stock in', 'Used', 'Damaged') then
      perform private.stop('Choose why the stock changed: Stock in, Used or Damaged');
    end if;
    if not owner and new ->> 'reason' <> 'Used' then perform private.stop('Only the owner can record stock in or damaged stock'); end if;
    other := private.body_of('stockItems', new ->> 'itemId');
    if other is null or jsonb_typeof(new -> 'itemId') <> 'string' then perform private.stop('This stock item is not in the list'); end if;
    -- Above zero for stock in, below zero for what was used or damaged
    if not private.is_whole(new -> 'quantity', -9007199254740991, 9007199254740991) then perform private.stop('Enter the quantity as a whole number above zero'); end if;
    if (new ->> 'quantity')::numeric = 0 or ((new ->> 'quantity')::numeric > 0) <> (new ->> 'reason' = 'Stock in') then
      perform private.stop('Enter the quantity as a whole number above zero');
    end if;
    if not private.is_today(new ->> 'date') then perform private.stop('The date on this computer is wrong. Correct it and try again.'); end if;
    if (new ->> 'quantity')::numeric < 0 then
      select coalesce(sum((r.body ->> 'quantity')::numeric), 0) into amount from private.records r
      where r.kind = 'stockMovements' and r.parent = new ->> 'itemId' and r.body is not null;
      if amount + (new ->> 'quantity')::numeric < 0 then
        perform private.stop('Only ' || amount || ' ' || (other ->> 'unitOfMeasure') || ' of ' || (other ->> 'name') || ' left');
      end if;
    end if;
  end if;

  -- saveStaff and markAttendance
  if p_kind = 'staff' then
    if not private.has_text(new -> 'name') or not private.has_text(new -> 'role') or jsonb_typeof(new -> 'mobile') is distinct from 'string'
      or coalesce(new ->> 'shift', '') not in ('Morning', 'Evening', 'Night') or jsonb_typeof(new -> 'active') is distinct from 'boolean' then
      perform private.stop('This staff record is not complete');
    end if;
    if (old is null or old ->> 'mobile' <> new ->> 'mobile') and new ->> 'mobile' !~ '^\d{10}$' then perform private.stop('Enter a 10-digit mobile number'); end if;
  end if;
  if p_kind = 'attendance' then
    other := private.body_of('staff', new ->> 'staffId');
    if other is null or jsonb_typeof(new -> 'present') is distinct from 'boolean' then perform private.stop('This record is not complete'); end if;
    if other -> 'active' is distinct from 'true'::jsonb then perform private.stop('This person is not active'); end if;
    if not private.is_today(new ->> 'date') then perform private.stop('The date on this computer is wrong. Correct it and try again.'); end if;
  end if;

  -- createBooking in src/newBooking.ts and saveGuest in src/guests.ts
  if p_kind = 'guests' then
    if btrim(coalesce(new ->> 'name', '')) = '' or btrim(coalesce(new ->> 'mobile', '')) = '' then
      perform private.stop('A guest needs a name and a mobile number');
    end if;
    if jsonb_typeof(new -> 'name') <> 'string' or jsonb_typeof(new -> 'mobile') <> 'string' or jsonb_typeof(new -> 'notes') is distinct from 'string'
      or (new ? 'address' and jsonb_typeof(new -> 'address') <> 'string') or (new ? 'email' and jsonb_typeof(new -> 'email') <> 'string')
      or (new ? 'gstin' and jsonb_typeof(new -> 'gstin') <> 'string') then
      perform private.stop('This guest is not complete');
    end if;
    -- What was already saved may stay as it is. What is new or changed is checked.
    if (old is null or old ->> 'mobile' <> new ->> 'mobile') and new ->> 'mobile' !~ '^([1-9]\d{9}|\+[1-9]\d{6,14})$' then
      perform private.stop('Enter a 10-digit mobile number, or + and the country code for another country');
    end if;
    if new ? 'email' and old -> 'email' is distinct from new -> 'email'
      and (length(new ->> 'email') > 120 or new ->> 'email' !~ '^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$') then
      perform private.stop('Enter a full email address, or leave it blank');
    end if;
    if new ? 'gstin' and old -> 'gstin' is distinct from new -> 'gstin'
      and new ->> 'gstin' !~ '^(0[1-9]|[12]\d|3[0-8]|97|99)[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$' then
      perform private.stop('A GSTIN has 15 letters and numbers. Check it, or leave it blank');
    end if;
    -- The same person is not saved twice: one mobile, one name
    if (old is null or old ->> 'mobile' <> new ->> 'mobile' or lower(btrim(old ->> 'name')) <> lower(btrim(new ->> 'name'))) and exists (
      select 1 from private.records r where r.kind = 'guests' and r.id <> p_id and r.body ->> 'mobile' = new ->> 'mobile'
        and lower(btrim(r.body ->> 'name')) = lower(btrim(new ->> 'name'))
    ) then
      perform private.stop(btrim(new ->> 'name') || ' is already saved with this mobile number');
    end if;
  end if;

  if p_kind = 'bookings' then
    if old ? 'closed' then
      -- keptAfterAll in src/rules.ts: a cancelled booking with nothing kept had no invoice. When the refund asked for at
      -- cancelling is refused it gets one, dated the day the number is given, and nothing else about it changes.
      -- check_kept looks at the refund, the number and the date.
      if old ->> 'status' not in ('Cancelled', 'No-show') or old #> '{closed,invoiceNo}' is not null
        or jsonb_typeof(new #> '{closed,invoiceNo}') is distinct from 'string' or not private.is_day(new #>> '{closed,date}')
        or (old #- '{closed,invoiceNo}' #- '{closed,date}') <> (new #- '{closed,invoiceNo}' #- '{closed,date}') then
        perform private.stop('This stay is finished, so it cannot be changed');
      end if;
    else
      perform private.check_booking(owner, old, new);
    end if;
  end if;

  if p_kind in ('charges', 'payments', 'guestIds', 'idDocuments') and old is null then
    booking := private.body_of('bookings', new ->> 'bookingId');
    if booking is null or jsonb_typeof(new -> 'bookingId') <> 'string' then perform private.stop('This booking is no longer there'); end if;
    if new ? 'correction' then perform private.stop('This record is not complete'); end if;
  end if;

  -- checkIn in src/rules.ts. That the guest is checking in now is looked at in check_rooms, once the whole save is in.
  if p_kind = 'guestIds' then
    if length(coalesce(new ->> 'last4', '')) <> 4 or jsonb_typeof(new -> 'last4') <> 'string' then
      perform private.stop('Only the last 4 of an ID can be saved');
    end if;
    if not private.has_text(new -> 'name') then perform private.stop('Enter the name on each ID'); end if;
    if coalesce(new ->> 'idType', '') <> all (id_types) then perform private.stop('Choose the kind of ID'); end if;
    -- A PAN ends in a letter, such as 234F, and other IDs can hold anything. The rest end in digits.
    if new ->> 'idType' = 'PAN card' and new ->> 'last4' !~ '^\d{3}[A-Z]$' then perform private.stop('Enter exactly the last 4 of the PAN, such as 234F'); end if;
    if new ->> 'idType' = 'Other ID' and new ->> 'last4' !~ '^[A-Z\d]{4}$' then perform private.stop('Enter exactly the last 4 letters or digits of each ID'); end if;
    if new ->> 'idType' not in ('PAN card', 'Other ID') and new ->> 'last4' !~ '^\d{4}$' then perform private.stop('Enter exactly the last 4 digits of each ID'); end if;
  end if;

  -- saveIdDocument in src/rules.ts. That the booking is still open is looked at again in check_rooms, once the whole save is in.
  if p_kind = 'idDocuments' then
    if booking ->> 'status' not in ('Confirmed', 'Checked-in') then perform private.stop('This stay is finished, so a scanned ID cannot be added'); end if;
    if not private.is_whole(new -> 'adult', 0, (booking ->> 'adults')::numeric - 1) then perform private.stop('Choose which adult this ID belongs to'); end if;
    if not private.has_text(new -> 'name') then perform private.stop('Enter the name on the ID'); end if;
    if new ->> 'guestId' is distinct from booking ->> 'guestId' or coalesce(new ->> 'idType', '') <> all (id_types) or jsonb_typeof(new -> 'pages') is distinct from 'array' then
      perform private.stop('This scanned ID is not complete');
    end if;
    if not private.is_today(new ->> 'date') then perform private.stop('The date on this computer is wrong. Correct it and try again.'); end if;
    -- The sides the owner asks for, in order, each with its picture
    if (select array_agg(p.page ->> 'side' order by p.n) from jsonb_array_elements(new -> 'pages') with ordinality as p (page, n))
        is distinct from (case when private.settings() -> 'twoSidedIds' ? (new ->> 'idType') then array['front', 'back'] else array['front'] end)
      or exists (select 1 from jsonb_array_elements(new -> 'pages') p where not private.has_text(p -> 'imageKey')) then
      perform private.stop('This ID does not have the sides that are asked for. Scan it again.', 'changed');
    end if;
  end if;

  if p_kind = 'charges' then
    if old is not null then perform private.check_correction(owner, old, new); return; end if;
    if not private.is_amount(new -> 'amount') or not private.has_text(new -> 'description') or not private.is_whole(new -> 'gstRate', 0, 100) then
      perform private.stop('This charge is not complete');
    end if;
    if not private.is_today(new ->> 'date') then perform private.stop('The date on this computer is wrong. Correct it and try again.'); end if;
    if booking ->> 'status' in ('Confirmed', 'Checked-in') then
      if regexp_replace(lower(btrim(new ->> 'description')), '\s+', ' ', 'g') = 'cancellation charge' then
        perform private.stop('That name is kept for cancelled bookings. Call the charge something else');
      end if;
      -- The GST rate comes from the list of services. Anything not on it takes 18%.
      if (new ->> 'gstRate')::numeric is distinct from coalesce(
        (select (e ->> 'gstRate')::numeric from jsonb_array_elements(private.settings() -> 'extras') e where e ->> 'name' in (extra, new ->> 'description') limit 1), 18) then
        perform private.stop('The GST rate of this service has changed, so nothing was saved. Try again.', 'changed');
      end if;
    -- Only what is kept of an advance goes on a booking that did not happen: when it is cancelled, or when a refund asked for
    -- at cancelling is refused. check_kept looks at which of the two it is, once the whole save is in.
    elsif new ->> 'description' <> 'Cancellation charge' or booking ->> 'status' = 'Checked-out' then
      perform private.stop('This stay is finished, so charges cannot be added');
    -- What is kept of an advance is not a sale, so the app sends it with no GST
    elsif (new ->> 'gstRate')::numeric <> 0 then
      perform private.stop('A cancellation charge has no GST');
    end if;
  end if;

  if p_kind = 'payments' then
    if not private.is_amount(new -> 'amount') or coalesce(new ->> 'kind', '') not in ('Received', 'Refunded')
      or coalesce(new ->> 'mode', '') not in ('Cash', 'UPI', 'Card', 'Bank')
      -- It may be empty, but the app reads it as text
      or (old is null and jsonb_typeof(new -> 'reference') is distinct from 'string') then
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

/*
 * What can only be told once the whole save is in: rooms, the guests in them and the work on them.
 * p_made are new bookings, p_checked_in checked in now, p_arrived went into a room now (checked in, or moved while in the house),
 * p_vacated are rooms a guest left now, p_marked rooms marked clean, dirty or being cleaned, p_jobs work given out now,
 * p_repairs repairs that were added now.
 */
drop function if exists private.check_rooms(bigint, text[], text[], text[], text[], text[], text[]);
create or replace function private.check_rooms(this bigint, p_made text[], p_checked_in text[], p_arrived text[], p_vacated text[], p_marked text[], p_jobs text[], p_repairs text[])
returns void language plpgsql stable set search_path = '' as $$
declare
  today date := private.today();
  unit text;
begin
  -- createStay in src/newBooking.ts: rooms booked together carry the number of the first of them
  if exists (
    select 1 from private.records b where b.kind = 'bookings' and b.id = any (p_made) and b.body ? 'groupId' and not (b.body ->> 'groupId' = any (p_made))
  ) then
    perform private.stop('A new booking can only be grouped with rooms booked together with it');
  end if;

  -- checkInRefusal and roomRefusal in src/rules.ts: the room is clean and nobody else is in it
  select (b.body ->> 'unitId') || case when u.body -> 'clean' = 'true'::jsonb then ' is still occupied by another guest'
    else ' is not clean yet. Mark it clean or choose another room' end into unit
  from private.records b join private.records u on u.kind = 'units' and u.id = b.body ->> 'unitId'
  where b.kind = 'bookings' and b.id = any (p_arrived) and b.body ->> 'status' = 'Checked-in' and (
    u.body -> 'clean' is distinct from 'true'::jsonb or exists (
      select 1 from private.records o where o.kind = 'bookings' and o.id <> b.id and o.body ->> 'status' = 'Checked-in' and o.body ->> 'unitId' = b.body ->> 'unitId'
    )
  ) limit 1;
  if unit is not null then perform private.stop(unit); end if;

  -- blockForRepair: a repair cannot start today in a room a guest is in, also one who should have left by now
  select r.body ->> 'unitId' into unit from private.records r
  where r.kind = 'repairBlocks' and r.id = any (p_repairs) and r.body ->> 'from' <= private.iso(today) and exists (
    select 1 from private.records b where b.kind = 'bookings' and b.body ->> 'status' = 'Checked-in' and b.body ->> 'unitId' = r.body ->> 'unitId'
  ) limit 1;
  if unit is not null then perform private.stop(unit || ' is still occupied, so a repair cannot start there today'); end if;

  -- markRoom and startCleaning: not while a guest is in the room. A guest who left or moved out in this save is not.
  select u.id into unit from private.records u
  where u.kind = 'units' and u.id = any (p_marked) and u.body is not null and not (u.id = any (p_vacated)) and exists (
    select 1 from private.records b where b.kind = 'bookings' and b.body ->> 'status' = 'Checked-in' and b.body ->> 'unitId' = u.id
  ) limit 1;
  if unit is not null then perform private.stop(unit || ' is occupied, so it cannot be marked clean or dirty'); end if;

  -- giveJob and workOf: cleaning for a room that is not clean and has no guest, repair for a room with a repair going on or past its date.
  -- Work that was also finished in this save has left the room as it should be, so it is not looked at.
  select j.body ->> 'unitId' into unit from private.records j
  where j.kind = 'jobs' and j.id = any (p_jobs) and j.body is not null and not j.body ? 'finished' and not case j.body ->> 'kind'
    when 'Cleaning' then
      exists (select 1 from private.records u where u.kind = 'units' and u.id = j.body ->> 'unitId' and u.body -> 'clean' = 'false'::jsonb)
      and not exists (select 1 from private.records b where b.kind = 'bookings' and b.body ->> 'status' = 'Checked-in' and b.body ->> 'unitId' = j.body ->> 'unitId')
    else exists (
      select 1 from private.records r where r.kind = 'repairBlocks' and r.body ->> 'unitId' = j.body ->> 'unitId' and r.body ->> 'to' >= private.iso(today - 31)
        and ((r.body ->> 'from' <= private.iso(today + 1) and r.body ->> 'to' >= private.iso(today)) or (not r.body ? 'done' and r.body ->> 'to' <= private.iso(today + 1)))
    ) end
  limit 1;
  if unit is not null then perform private.stop(unit || ' does not need cleaning or repair'); end if;

  -- checkIn writes the IDs down as the guest arrives, and at no other time
  if exists (
    select 1 from private.records g where g.kind = 'guestIds' and g.revision = this and g.body is not null and not (g.parent = any (p_checked_in))
  ) then
    perform private.stop('An ID is written down only when the guest checks in');
  end if;
  -- saveIdDocument: only for a booking that is still open
  if exists (
    select 1 from private.records d where d.kind = 'idDocuments' and d.revision = this and d.body is not null
      and coalesce(private.body_of('bookings', d.parent) ->> 'status', '') not in ('Confirmed', 'Checked-in')
  ) then
    perform private.stop('This stay is finished, so a scanned ID cannot be added');
  end if;

  -- A room type that goes must have no rooms left
  if exists (
    select 1 from private.records t join private.records u on u.kind = 'units' and u.body ->> 'roomTypeId' = t.id
    where t.kind = 'roomTypes' and t.revision = this and t.body is null
  ) then
    perform private.stop('This room type still has rooms. Give them another type first');
  end if;
end $$;

/*
 * What is kept of an advance, once the whole save is in. cancelRoom and keptAfterAll in src/rules.ts.
 * p_cancelled are bookings cancelled or marked no-show in this save, p_charges the charges added in it, p_rejected the refunds
 * the owner refused in it, p_numbered the closed bookings that got an invoice number in it, and p_closed_on the day each of those
 * was closed on before.
 * A cancellation charge is added when the booking is cancelled, or, on a booking cancelled before, for each refund that is
 * refused: then the resort keeps that money too, so nothing is left "to return", and the booking has an invoice for it.
 */
drop function if exists private.check_kept(bigint, text[], text[], text[], text[]);
create or replace function private.check_kept(this bigint, p_cancelled text[], p_charges text[], p_rejected text[], p_numbered text[], p_closed_on text[]) returns void
language plpgsql stable set search_path = '' as $$
declare
  touched text;
  b jsonb;
  given text;
  kept numeric[];
  refused numeric[];
  together text[];
  closed_on text;
begin
  for touched in
    select c.parent from private.records c where c.kind = 'charges' and c.id = any (p_charges) and c.body ->> 'description' = 'Cancellation charge'
    union select p.parent from private.records p where p.kind = 'payments' and p.id = any (p_rejected)
    union select unnest(p_numbered)
  loop
    b := private.body_of('bookings', touched);
    continue when touched = any (p_cancelled) or coalesce(b ->> 'status', '') not in ('Cancelled', 'No-show');
    select coalesce(array_agg((c.body ->> 'amount')::numeric order by (c.body ->> 'amount')::numeric), '{}') into kept from private.records c
    where c.kind = 'charges' and c.id = any (p_charges) and c.parent = touched and c.body ->> 'description' = 'Cancellation charge';
    select coalesce(array_agg((p.body ->> 'amount')::numeric order by (p.body ->> 'amount')::numeric), '{}') into refused from private.records p
    where p.kind = 'payments' and p.id = any (p_rejected) and p.parent = touched;
    if refused = '{}' then
      perform private.stop(case when kept = '{}' then 'This stay is finished, so it cannot be changed' else 'This stay is finished, so charges cannot be added' end);
    end if;
    if kept <> refused then
      perform private.stop('A refund that is refused on a cancelled booking is kept as a cancellation charge of the same amount');
    end if;
    -- What is kept is on an invoice. Rooms cancelled together share one, and its date stays. Otherwise it is the next number
    -- of the year, dated the day it is given, so the numbers stay in the order of their dates.
    given := b #>> '{closed,invoiceNo}';
    if given is null then perform private.stop('This invoice is not complete'); end if;
    if touched = any (p_numbered) then
      closed_on := p_closed_on[array_position(p_numbered, touched)];
      select array_agg(o.body #>> '{closed,invoiceNo}') into together from private.records o
      where o.kind = 'bookings' and o.id <> touched and o.revision < this and o.body ->> 'groupId' = b ->> 'groupId'
        and o.body #>> '{closed,date}' = closed_on and o.body #>> '{closed,invoiceNo}' is not null;
      if together is null and not private.is_today(b #>> '{closed,date}') then
        perform private.stop('The date on this computer is wrong. Correct it and try again.');
      end if;
      if (together is not null and (b #>> '{closed,date}' <> closed_on or not (given = any (together))))
        or (together is null and given <> private.next_invoice(this, private.financial_year(private.day(b #>> '{closed,date}')))) then
        perform private.stop('Invoice number ' || left(given, 40) || ' is not the next one, so nothing was saved. The latest is now on the screen. Check it and try again.', 'changed');
      end if;
    end if;
  end loop;

  -- Every other cancellation charge added in this save belongs to a booking that was cancelled in it
  if exists (
    select 1 from private.records c where c.kind = 'charges' and c.id = any (p_charges) and c.body ->> 'description' = 'Cancellation charge'
      and not (c.parent = any (p_cancelled)) and coalesce(private.body_of('bookings', c.parent) ->> 'status', '') not in ('Cancelled', 'No-show')
  ) then
    perform private.stop('This stay is finished, so charges cannot be added');
  end if;
end $$;

/*
 * refundBlocks in src/rules.ts. p_corrected are payments that were reported wrong, or taken off the bill, in this save.
 * A payment the guest made cannot leave the bill while money returned to the guest, or asked to be returned, came out of it:
 * the guest would have been given back more than they paid. The refund has to be decided or cancelled first.
 */
create or replace function private.check_corrections(p_corrected text[]) returns void language plpgsql stable set search_path = '' as $$
declare
  p jsonb;
  paid numeric;
  returned numeric;
  waiting numeric;
begin
  for p in
    select r.body from private.records r
    where r.kind = 'payments' and r.id = any (p_corrected) and r.body ->> 'kind' = 'Received' and r.body #>> '{correction,state}' in ('Requested', 'Approved')
  loop
    select coalesce(sum((r.body ->> 'amount')::numeric) filter (where r.body ->> 'kind' = 'Received'), 0),
      coalesce(sum((r.body ->> 'amount')::numeric) filter (where r.body ->> 'kind' = 'Refunded' and r.body ->> 'approval' = 'Approved'), 0),
      coalesce(sum((r.body ->> 'amount')::numeric) filter (where r.body ->> 'kind' = 'Refunded' and r.body ->> 'approval' = 'Requested'), 0)
    into paid, returned, waiting from private.records r
    where r.kind = 'payments' and r.parent = p ->> 'bookingId' and r.body is not null and r.body #>> '{correction,state}' is distinct from 'Approved';
    -- One that is only reported wrong still counts, so it is taken off here to see what would be left
    if p #>> '{correction,state}' = 'Requested' then paid := paid - (p ->> 'amount')::numeric; end if;
    if returned + waiting > paid then
      perform private.stop(case when waiting > 0 then 'A refund out of this money is waiting for the owner. Decide that one first'
        else 'Money was returned to the guest out of this payment. Cancel that refund first' end);
    end if;
  end loop;
end $$;

/* nextInvoiceNo in src/rules.ts: one unbroken series for each financial year. Bookings closed in this save do not count yet. */
create or replace function private.next_invoice(this bigint, p_year text) returns text language sql stable set search_path = '' as $$
  select (private.settings() #>> '{resort,prefix}') || '/' || p_year || '/' || lpad((n.last + 1)::text, greatest(4, length((n.last + 1)::text)), '0')
  from (
    select greatest(coalesce((private.settings() #>> array['invoicesUsed', p_year])::bigint, 0),
      coalesce(max(split_part(r.body #>> '{closed,invoiceNo}', '/', 3)::bigint), 0)) as last
    from private.records r
    where r.kind = 'bookings' and r.revision < this and r.body #>> '{closed,invoiceNo}' ~ ('^[^/]*/' || p_year || '/\d+$')
  ) n
$$;

/* The bills this save touched, once all of it is in: p_received and p_refunded got money in or out, p_closed ended. */
create or replace function private.check_bills(this bigint, p_received text[], p_refunded text[], p_decided text[], p_closed text[]) returns void
language plpgsql stable set search_path = '' as $$
declare
  s jsonb := private.settings();
  touched text;
  b jsonb;
  sums record;
  given text;
begin
  for touched in select distinct t from unnest(p_received || p_refunded || p_decided || p_closed) t loop
    b := private.body_of('bookings', touched);
    sums := private.bill(b);
    if touched = any (p_received) and sums.balance < 0 then perform private.stop('The payment is more than what is due'); end if;
    -- To the paisa: no bill has paise left over that nobody asked for
    if (touched = any (p_refunded) and sums.balance + sums.waiting > 0) or (touched = any (p_decided) and sums.balance > 0) then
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
        -- overstay in src/rules.ts. Charging the extra nights or letting them off both move the check-out to today.
        -- Nights let off before they were counted on the booking left the check-out where it was.
        if b ->> 'checkOut' < b #>> '{closed,date}'
          and not coalesce(not b -> 'waived' ? 'nights' and b #>> '{waived,until}' >= b #>> '{closed,date}', false) then
          perform private.stop('The guest stayed longer than booked. Charge or waive the extra nights first');
        end if;
      else
        if sums.balance + sums.waiting <> 0 then perform private.stop('The advance must be returned or kept as a cancellation charge'); end if;
        if b ->> 'status' = 'No-show' and private.day(b ->> 'checkIn') > private.today() + 1 then perform private.stop('The guest is not due yet'); end if;
      end if;

      -- Rooms that leave together share the next number of the year. Nothing to charge, no number.
      given := b #>> '{closed,invoiceNo}';
      if (sums.total > 0) <> (given is not null) then perform private.stop('This invoice is not complete'); end if;
      -- Made up, used before, or taken by another computer a moment ago
      if given is distinct from private.next_invoice(this, private.financial_year(private.day(b #>> '{closed,date}'))) and given is not null then
        perform private.stop('Invoice number ' || left(given, 40) || ' is not the next one, so nothing was saved. The latest is now on the screen. Check it and try again.', 'changed');
      end if;
    end if;
  end loop;

  if exists (
    select 1 from private.records r where r.kind = 'bookings' and r.revision = this and r.body ->> 'status' = 'Checked-in'
      and (r.body ->> 'adults')::numeric <> (select count(*) from private.records g where g.kind = 'guestIds' and g.parent = r.id and g.body is not null)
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
    if new ? 'waived' and old #>> '{waived,until}' is distinct from new #>> '{waived,until}' then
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
  -- Nothing but a plain yes replaces the records, and nothing but that skips the checks
  replacing constant boolean := coalesce(p_replace, false);
  /*
   * How much one save and one record may hold, counted in letters of the record as the database writes it.
   * Each limit is ten times or more what the app sends, measured on the sample records:
   *   - an ordinary save: ten rooms booked together are 16 changes and about 8,000 letters, and a specification given to
   *     every one of 95 rooms is 95 changes and about 9,000 letters. The owner's may also carry a photo or the two logos.
   *   - putting a backup back, or starting fresh: two years of a full resort are 43,000 records and 8,200,000 letters.
   *   - one record: the longest the app writes, a booking or a guest with long notes, is under 800 letters. A stock item
   *     carries a photo 400 dots wide and high, and the settings carry the two logos, each up to 500 dots wide or high.
   */
  most_changes constant int := case when replacing then 500000 else 2000 end;
  most_letters constant int := case when replacing then 100000000 when me.role = 'Owner' then 6000000 else 500000 end;
  most_in_record constant int := 20000;
  most_in_stock_item constant int := 1000000;
  most_in_settings constant int := 4000000;
  kinds constant text[] := array['settings', 'roomTypes', 'roomSpecs', 'units', 'repairBlocks', 'jobs', 'guests', 'bookings', 'guestIds',
    'idDocuments', 'charges', 'payments', 'stockItems', 'stockMovements', 'staff', 'attendance'];
  this bigint;
  latest bigint;
  seen bigint;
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
  made text[] := '{}';
  checked_in text[] := '{}';
  arrived text[] := '{}';
  vacated text[] := '{}';
  marked text[] := '{}';
  given_out text[] := '{}';
  blocked text[] := '{}';
  cancelled text[] := '{}';
  charged text[] := '{}';
  rejected text[] := '{}';
  numbered text[] := '{}';
  closed_on text[] := '{}';
  corrected text[] := '{}';
  done text[] := '{}';
  line text;
  someone constant text := 'Someone else changed this a moment ago, so nothing was saved. The latest is now on the screen. Check it and try again.';
begin
  if jsonb_typeof(p_changes) is distinct from 'array' then perform private.stop('This change is not complete'); end if;
  if jsonb_array_length(p_changes) > most_changes or length(p_changes::text) > most_letters then
    perform private.stop('This is too much to save in one go, so nothing was saved.');
  end if;

  -- One save at a time. They are quick, and it means the checks below see every earlier save.
  perform pg_advisory_xact_lock(7261001);
  -- A computer cannot have seen a save that has not happened. One that says so is treated as having seen nothing.
  select coalesce(max(r.revision), 0) into latest from private.records r;
  seen := case when p_seen between 0 and latest then p_seen else 0 end;
  this := nextval('private.revision');

  if replacing then
    if me.role <> 'Owner' then perform private.stop('Only the owner can replace the records'); end if;
    update private.records r set body = null, revision = this where r.body is not null;
  end if;

  for change in select value from jsonb_array_elements(p_changes) loop
    k := change ->> 0;
    i := change ->> 1;
    given := nullif(change -> 2, 'null'::jsonb);
    if jsonb_typeof(change) is distinct from 'array' or jsonb_typeof(change -> 0) is distinct from 'string' or jsonb_typeof(change -> 1) is distinct from 'string'
      or i = '' or k <> all (kinds) or (given is not null and jsonb_typeof(given) <> 'object') then
      perform private.stop('This change is not complete');
    end if;
    if length(given::text) > (case k when 'settings' then most_in_settings when 'stockItems' then most_in_stock_item else most_in_record end) then
      perform private.stop(case k when 'settings' then 'The settings are too big to save. Use smaller pictures for the logos.'
        when 'stockItems' then 'This photo is too big to save. Choose a smaller one.'
        else 'One record is too big to save, so nothing was saved.' end);
    end if;
    was := null;
    select r.body into was from private.records r where r.kind = k and r.id = i;

    if not replacing then
      if exists (
        select 1 from private.records r
        where r.revision > seen and r.revision < this
          and ((r.kind = k and r.id = i) or r.parent = coalesce(given ->> 'bookingId', given ->> 'itemId', was ->> 'bookingId', was ->> 'itemId', i))
      ) then
        perform private.stop(someone, 'changed');
      end if;
      if was is not distinct from given then continue; end if;
      perform private.check_change(me, k, i, was, given, this);
      if k = 'bookings' and given ? 'closed' then
        -- Closed now, or closed before and only given its invoice number now
        if was ? 'closed' then
          numbered := numbered || i;
          closed_on := closed_on || (was #>> '{closed,date}');
        else
          closed := closed || i;
        end if;
        if was ->> 'status' = 'Confirmed' and given ->> 'status' in ('Cancelled', 'No-show') then cancelled := cancelled || i; end if;
      end if;
      if k = 'payments' and was is null then
        if given ->> 'kind' = 'Received' then received := received || (given ->> 'bookingId'); else refunded := refunded || (given ->> 'bookingId'); end if;
      elsif k = 'payments' and was ->> 'approval' = 'Requested' and given ->> 'approval' = 'Approved' then
        decided := decided || (given ->> 'bookingId');
      elsif k = 'payments' and was ->> 'approval' = 'Requested' and given ->> 'approval' = 'Rejected' then
        rejected := rejected || i;
      end if;
      if k = 'charges' and was is null and given is not null then charged := charged || i; end if;
      if k = 'payments' and was is not null and was -> 'correction' is distinct from given -> 'correction' then corrected := corrected || i; end if;
      -- What check_rooms looks at once everything is in
      if k = 'bookings' and given is not null then
        if was is null then made := made || i; end if;
        if given ->> 'status' = 'Checked-in' and was ->> 'status' = 'Confirmed' then checked_in := checked_in || i; end if;
        if given ->> 'status' = 'Checked-in' and (was ->> 'status' is distinct from 'Checked-in' or was ->> 'unitId' <> given ->> 'unitId') then
          arrived := arrived || i;
        end if;
        if was ->> 'status' = 'Checked-in' and (given ->> 'status' <> 'Checked-in' or was ->> 'unitId' <> given ->> 'unitId') then
          vacated := vacated || (was ->> 'unitId');
        end if;
      end if;
      if k = 'units' and was is not null and given is not null
        and (was -> 'clean' is distinct from given -> 'clean' or was -> 'cleaning' is distinct from given -> 'cleaning') then
        marked := marked || i;
      end if;
      if k = 'jobs' and was is null and given is not null then given_out := given_out || i; end if;
      if k = 'repairBlocks' and was is null and given is not null then blocked := blocked || i; end if;
      -- Many of these can come at once, such as a specification for 40 rooms, and one line says it
      line := private.describe(k, i, was, given);
      if k = 'units' and line like '% changed in Settings' then line := 'Rooms changed in Settings'; end if;
      if line is not null and not (line = any (done)) then done := done || line; end if;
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

  if not replacing then
    if exists (
      select 1 from private.records b
      join private.records r on r.kind = 'repairBlocks' and r.body ->> 'unitId' = b.body ->> 'unitId' and r.body ->> 'from' < b.body ->> 'checkOut'
        -- The nights a guest has already spent in the house clash with nothing. So a repair that is over does not stop a guest
        -- moving into that room: after the move the record says the whole stay was there.
        and r.body ->> 'to' > case when b.body ->> 'status' = 'Checked-in' then greatest(b.body ->> 'checkIn', private.iso(private.today())) else b.body ->> 'checkIn' end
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
    perform private.check_kept(this, cancelled, charged, rejected, numbered, closed_on);
    perform private.check_corrections(corrected);
    perform private.check_rooms(this, made, checked_in, arrived, vacated, marked, given_out, blocked);
  else
    done := array[coalesce(nullif(btrim(p_note), ''), 'All records replaced')];
  end if;

  insert into private.activity (revision, user_id, name, role, text)
  select this, me.user_id, me.name, me.role, left(l.text, 500) from unnest(done) with ordinality as l (text, n) order by n;

  return public.load_changes(seen);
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
