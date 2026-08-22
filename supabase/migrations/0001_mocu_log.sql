-- 0001_mocu_log.sql — the dose log behind api/mocu-log.js.
--
-- One row per (log_date, slot, entry_type). entry_type is 'dose' or 'food': food has its own
-- time and its own witness, and must exist before the dose because the page locks the shot card
-- until the food row is saved. The unique index is the mechanical guard against a double dose —
-- a correction is an upsert onto the same key, never a second row. Do not drop it.

create table if not exists public.mocu_log (
  id           bigserial primary key,
  occurred_at  timestamptz not null default now(),
  log_date     date        not null,
  slot         text        not null check (slot in ('am','pm')),
  entry_type   text        not null default 'dose' check (entry_type in ('dose','food')),
  food_what    text,
  ate          boolean,
  dose         text        check (dose in ('given','skipped','unsure')),
  given_by     text,
  note         text,
  created_at   timestamptz not null default now()
);

-- RLS on with no anon policy, deliberately. The table is reached only through the API route,
-- which holds the service key server-side. The PAGE may be public; the TABLE is not, because a
-- public write endpoint on a medication log invites nonsense rows a sitter would have to tell
-- apart from real ones at 7am.
alter table public.mocu_log enable row level security;

create unique index if not exists mocu_log_one_per_entry
  on public.mocu_log (log_date, slot, entry_type);
