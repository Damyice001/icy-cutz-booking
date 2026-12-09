-- icy_cutz database schema.
-- Paste this whole file into Supabase: SQL Editor -> New query -> Run.
-- Safe to run more than once.

-- Needed for the "no overlapping bookings" rule below.
create extension if not exists btree_gist;

-- One table for everything that takes up the barber's time:
--   kind = 'booking' : a customer appointment
--   kind = 'block'   : time off / a break the barber blocked out
create table if not exists public.bookings (
  id               uuid primary key default gen_random_uuid(),
  kind             text not null default 'booking' check (kind in ('booking', 'block')),
  service_id       text not null,
  date             date not null,
  time             time not null,
  duration_minutes int  not null check (duration_minutes between 5 and 1440),
  price            int  not null default 0 check (price >= 0), -- price when booked, in dollars
  status           text not null default 'booked' check (status in ('booked', 'no_show')),
  name             text not null check (char_length(name) between 1 and 100), -- customer name, or reason for a block
  email            text not null default '' check (char_length(email) <= 200),
  phone            text not null default '' check (char_length(phone) <= 30),
  created_at       timestamptz not null default now(),

  -- Customer bookings must have an email.
  constraint booking_has_email check (kind = 'block' or char_length(email) >= 3),

  -- The time range the row takes up, worked out from date + time + length.
  slot tsrange generated always as (
    tsrange(date + time, date + time + duration_minutes * interval '1 minute')
  ) stored,

  -- The database itself refuses two rows whose time ranges overlap,
  -- so a customer can never book into a break, and two customers clicking
  -- "Book" at the same moment can't both get the slot.
  constraint no_overlapping_bookings exclude using gist (slot with &&)
);

create index if not exists bookings_date_idx on public.bookings (date);

-- Row Level Security ON with no policies = nobody can read or write this
-- table with the public (publishable/anon) key. Only the server, which uses
-- the secret key, can. Customers always go through the Express API.
alter table public.bookings enable row level security;
