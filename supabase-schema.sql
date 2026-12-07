-- Anime Hub cloud sync schema (Supabase)
-- Run this in Supabase SQL Editor after creating a project.
create table if not exists public.anime_entries (
  user_id uuid not null references auth.users(id) on delete cascade,
  id text not null,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);
alter table public.anime_entries enable row level security;
drop policy if exists "Users can read their own anime" on public.anime_entries;
create policy "Users can read their own anime"
  on public.anime_entries for select
  using (auth.uid() = user_id);
drop policy if exists "Users can insert their own anime" on public.anime_entries;
create policy "Users can insert their own anime"
  on public.anime_entries for insert
  with check (auth.uid() = user_id);
drop policy if exists "Users can update their own anime" on public.anime_entries;
create policy "Users can update their own anime"
  on public.anime_entries for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
drop policy if exists "Users can delete their own anime" on public.anime_entries;
create policy "Users can delete their own anime"
  on public.anime_entries for delete
  using (auth.uid() = user_id);
