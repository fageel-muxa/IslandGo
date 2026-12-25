// Database schema. Safe to run more than once. Also written to db/schema.sql.
export const SCHEMA = `
create extension if not exists btree_gist;
create table if not exists settings (key text primary key, value jsonb not null);
create table if not exists operators (
  id text primary key, name text not null, reg_no text not null, phone text not null, email text not null, address text,
  bank_name text, bank_account text, status text not null check (status in ('pending','approved','suspended','rejected')),
  commission_pct numeric(5,2), review_note text, demo boolean not null default false, created_at timestamptz not null default now());
create table if not exists users (
  id text primary key, email text not null unique, name text not null, phone text, password_hash text not null,
  role text not null check (role in ('customer','operator_owner','operator_staff','platform_staff','super_admin')),
  operator_id text references operators(id), status text not null default 'active' check (status in ('active','suspended')), created_at timestamptz not null default now(),
  check ((role in ('operator_owner','operator_staff')) = (operator_id is not null)));
create table if not exists sessions (token_hash text primary key, user_id text not null references users(id) on delete cascade, expires_at timestamptz not null);
create table if not exists attempts (id text primary key, bucket text not null, at timestamptz not null);
create index if not exists attempts_bucket on attempts(bucket, at);
create table if not exists codes (id text primary key, purpose text not null, subject text not null, code_hash text not null, tries int not null default 0, expires_at timestamptz not null);
create table if not exists locations (
  id text primary key, name text not null, name_dv text, atoll text not null, kind text not null check (kind in ('island','city','airport','terminal')),
  status text not null default 'active' check (status in ('active','hidden')));
create table if not exists files (
  id text primary key, kind text not null check (kind in ('receipt','boat_photo')), mime text not null, name text, data text not null,
  operator_id text references operators(id), booking_id text, uploaded_by text, created_at timestamptz not null default now());
create table if not exists boats (
  id text primary key, operator_id text not null references operators(id), name text not null, reg_no text not null, kind text not null, phone text not null,
  capacity int not null check (capacity between 1 and 300), photo_id text references files(id), layout jsonb not null, blocked jsonb not null default '[]',
  status text not null check (status in ('pending','active','suspended')), created_at timestamptz not null default now());
create table if not exists routes (
  id text primary key, operator_id text not null references operators(id), name text not null, status text not null default 'active' check (status in ('active','archived','suspended')), created_at timestamptz not null default now());
create table if not exists route_stops (
  id text primary key, route_id text not null references routes(id) on delete cascade, pos int not null, location_id text not null references locations(id),
  boarding_point text not null, arrive_min int not null, depart_min int not null, report_min int not null, unique (route_id, pos), check (depart_min >= arrive_min));
create table if not exists fares (
  id text primary key, route_id text not null references routes(id) on delete cascade, from_pos int not null, to_pos int not null,
  amount int not null check (amount >= 0), enabled boolean not null default true, unique (route_id, from_pos, to_pos), check (from_pos < to_pos));
create table if not exists schedules (
  id text primary key, operator_id text not null references operators(id), route_id text not null references routes(id), boat_id text not null references boats(id),
  days jsonb not null, depart_time text not null, start_date text not null, end_date text, status text not null check (status in ('active','stopped')), created_at timestamptz not null default now());
create table if not exists trips (
  id text primary key, operator_id text not null references operators(id), route_id text not null references routes(id), boat_id text not null references boats(id), schedule_id text references schedules(id),
  service_date text not null, departs_at timestamptz not null, layout jsonb not null, blocked jsonb not null default '[]', fares jsonb not null,
  status text not null check (status in ('draft','published','delayed','cancelled','suspended')), delay_min int not null default 0, note text, created_at timestamptz not null default now(),
  unique (schedule_id, service_date));
create index if not exists trips_op_date on trips(operator_id, service_date);
create table if not exists trip_stops (
  id text primary key, trip_id text not null references trips(id) on delete cascade, pos int not null, location_id text not null references locations(id), boarding_point text not null,
  arrives_at timestamptz not null, departs_at timestamptz not null, report_at timestamptz not null, unique (trip_id, pos));
create index if not exists trip_stops_search on trip_stops(location_id, departs_at);
create table if not exists bookings (
  id text primary key, ref text not null unique, user_id text references users(id), contact_name text, phone text, email text, pax int not null check (pax between 1 and 20),
  status text not null check (status in ('held','pending_verification','confirmed','cancelled','expired')),
  payment_status text not null check (payment_status in ('unpaid','pending','failed','paid','review','refund_pending','partially_refunded','refunded')),
  hold_expires_at timestamptz, verify_deadline timestamptz, fare_total int not null, fee_total int not null, total int not null, terms jsonb, ip_hash text, demo boolean not null default false,
  created_at timestamptz not null default now(), check (total = fare_total + fee_total));
create index if not exists bookings_hold on bookings(status, hold_expires_at);
create table if not exists booking_access (token_hash text primary key, booking_id text not null references bookings(id) on delete cascade, created_at timestamptz not null default now());
create table if not exists settlements (
  id text primary key, operator_id text not null references operators(id), upto_date text not null, legs int not null, gross int not null, refunds int not null, commission int not null, net int not null,
  status text not null check (status in ('pending','paid')), reference text, created_at timestamptz not null default now(), paid_at timestamptz);
create table if not exists booking_legs (
  id text primary key, booking_id text not null references bookings(id) on delete cascade, trip_id text not null references trips(id), operator_id text not null references operators(id), direction text not null check (direction in ('outbound','return')),
  from_pos int not null, to_pos int not null, seats jsonb not null, fare_each int not null, fare_total int not null, commission_pct numeric(5,2) not null, refunded_fare int not null default 0,
  service_date text not null, status text not null check (status in ('held','confirmed','cancelled','expired')), settlement_id text references settlements(id), check (from_pos < to_pos));
create index if not exists legs_trip on booking_legs(trip_id); create index if not exists legs_booking on booking_legs(booking_id); create index if not exists legs_op on booking_legs(operator_id, service_date);
create table if not exists passengers (id text primary key, booking_id text not null references bookings(id) on delete cascade, pos int not null, name text not null, unique (booking_id, pos));
-- One row per seat per booking leg. Segment n runs from stop n to stop n+1, so a journey from stop 0 to stop 2 covers [0,2).
-- The exclusion constraint makes it impossible to store two rows for the same seat on overlapping segments.
create table if not exists seat_reservations (
  id text primary key, trip_id text not null references trips(id), seat text not null, from_seg int not null, to_seg int not null, booking_id text not null references bookings(id) on delete cascade,
  leg_id text not null references booking_legs(id) on delete cascade, pax_pos int not null, kind text not null check (kind in ('held','booked')), expires_at timestamptz,
  check (from_seg < to_seg), check ((kind = 'booked') = (expires_at is null)),
  constraint seat_never_sold_twice exclude using gist (trip_id with =, seat with =, int4range(from_seg, to_seg) with &&));
create index if not exists seats_booking on seat_reservations(booking_id); create index if not exists seats_exp on seat_reservations(expires_at);
create table if not exists payments (
  id text primary key, booking_id text not null references bookings(id), method text not null check (method in ('online','bank_transfer')), provider text not null, amount int not null,
  status text not null check (status in ('created','submitted','verified','failed','review','refunded')), provider_ref text, checkout_url text, transfer_ref text, receipt_id text references files(id), note text,
  created_at timestamptz not null default now(), verified_at timestamptz, verified_by text, unique (provider, provider_ref));
create index if not exists payments_booking on payments(booking_id);
create table if not exists test_gateway (id text primary key, payment_id text not null, amount int not null, state text not null);
create table if not exists tickets (
  id text primary key, code text not null unique, token text not null unique, booking_id text not null references bookings(id), leg_id text not null references booking_legs(id), trip_id text not null references trips(id),
  operator_id text not null references operators(id), passenger_id text not null references passengers(id), seat text not null, status text not null check (status in ('valid','boarded','cancelled')),
  boarded_at timestamptz, boarded_by text, created_at timestamptz not null default now(), unique (leg_id, passenger_id));
create index if not exists tickets_trip on tickets(trip_id);
create table if not exists refunds (
  id text primary key, booking_id text not null references bookings(id), payment_id text references payments(id), operator_id text references operators(id), amount int not null check (amount >= 0), reason text not null,
  status text not null check (status in ('pending','paid','rejected')), reference text, created_at timestamptz not null default now(), closed_at timestamptz, closed_by text);
create table if not exists disputes (id text primary key, booking_id text not null references bookings(id), message text not null, status text not null check (status in ('open','resolved')), resolution text, created_at timestamptz not null default now(), closed_at timestamptz);
create table if not exists trip_changes (
  id text primary key, trip_id text not null references trips(id) on delete cascade, operator_id text not null references operators(id), payload jsonb not null, affected jsonb not null,
  status text not null check (status in ('pending','published','discarded')), created_by text, created_at timestamptz not null default now());
create table if not exists notifications (
  id text primary key, to_email text not null, template text not null, subject text not null, body text not null, booking_id text, status text not null check (status in ('queued','sent','test','failed')), tries int not null default 0, error text, created_at timestamptz not null default now());
create index if not exists notifications_queue on notifications(status, created_at);
create table if not exists audit_log (
  id text primary key, at timestamptz not null default now(), user_id text, actor text not null, operator_id text, action text not null, entity text not null, entity_id text, before jsonb, after jsonb);
create index if not exists audit_at on audit_log(at);
-- The audit log can be added to but never edited or erased.
create or replace function audit_is_append_only() returns trigger language plpgsql as $$ begin raise exception 'audit_log is append-only'; end $$;
drop trigger if exists audit_guard on audit_log;
create trigger audit_guard before update or delete on audit_log for each row execute function audit_is_append_only();
-- Supabase exposes public tables through its own API. Row security with no policies closes that door: only this app's server can read the data.
do $$ declare t text; begin
  foreach t in array array['settings','operators','users','sessions','attempts','codes','locations','files','boats','routes','route_stops','fares','schedules','trips','trip_stops','bookings','booking_access','settlements','booking_legs','passengers','seat_reservations','payments','test_gateway','tickets','refunds','disputes','trip_changes','notifications','audit_log']
  loop execute format('alter table %I enable row level security', t); end loop; end $$;
`;
// Added after launch. Runs on every start, so databases created before these tables existed get them too.
export const MIGRATIONS = `
create table if not exists announcements (
  id text primary key, kind text not null check (kind in ('news','schedule','delay','offer','advisory','route')), message text not null, link text,
  starts_at timestamptz, ends_at timestamptz, active boolean not null default true, sort int not null default 0, created_at timestamptz not null default now());
create table if not exists ads (
  id text primary key, title text not null, placement text not null, url text, image_mime text, image text,
  starts_at timestamptz, ends_at timestamptz, active boolean not null default true, impressions int not null default 0, clicks int not null default 0, created_at timestamptz not null default now());
create index if not exists ads_placement on ads(placement, active);
alter table announcements enable row level security; alter table ads enable row level security;
-- Second update: resorts, operator deposit accounts, boat agents, slip checks and charters.
alter table operators add column if not exists account_name text;
alter table boats add column if not exists agents jsonb not null default '[]';
alter table boats add column if not exists about text;
alter table payments add column if not exists slip_check jsonb;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'locations_kind_check' and pg_get_constraintdef(oid) like '%resort%') then
    alter table locations drop constraint if exists locations_kind_check;
    alter table locations add constraint locations_kind_check check (kind in ('island','resort','city','airport','terminal'));
  end if; end $$;
create table if not exists charters (
  id text primary key, ref text not null unique, operator_id text not null references operators(id), boat_id text not null references boats(id), user_id text references users(id),
  from_id text not null references locations(id), to_id text not null references locations(id), travel_date text not null, travel_time text, pax int not null check (pax >= 1),
  name text not null, phone text not null, email text not null, note text,
  status text not null check (status in ('requested','quoted','paid','confirmed','declined','cancelled')),
  price int, quote_note text, quoted_at timestamptz, receipt_id text references files(id), transfer_ref text, slip_check jsonb, paid_at timestamptz,
  token_hash text not null, created_at timestamptz not null default now());
create index if not exists charters_op on charters(operator_id, status);
alter table charters enable row level security;
`;
