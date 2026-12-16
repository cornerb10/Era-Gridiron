-- Lockdown leaderboard table.
-- Run once in the Supabase SQL editor for the 17-0 project. Until this table exists,
-- the game shows "leaderboard isn't available" and keeps scores on the player's device.
-- It is separate from the 17-0 `leaderboard` table on purpose: 17-0's all-modes query
-- reads every row of that table and would pick up Lockdown scores as "classic" entries.

create table if not exists public.lockdown_scores (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  mode        text not null check (mode in ('daily', 'drive')),
  day         integer not null check (day between 1 and 100000),
  name        text not null check (char_length(name) between 1 and 20),
  score       integer not null check (
                (mode = 'daily' and score between 0 and 500) or
                (mode = 'drive' and score between 0 and 200)),
  detail      text check (char_length(detail) <= 60)
);

create index if not exists lockdown_scores_daily_idx on public.lockdown_scores (mode, day, score desc);
create index if not exists lockdown_scores_drive_idx on public.lockdown_scores (mode, score desc);

alter table public.lockdown_scores enable row level security;

-- anyone can read the board
create policy "lockdown read" on public.lockdown_scores
  for select to anon, authenticated using (true);

-- anyone can add a row; the checks above bound what a row can contain.
-- rows can't be edited or deleted from the client.
create policy "lockdown insert" on public.lockdown_scores
  for insert to anon, authenticated with check (true);

grant select, insert on public.lockdown_scores to anon, authenticated;
