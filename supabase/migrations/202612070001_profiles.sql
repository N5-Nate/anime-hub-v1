-- Anime Hub profiles (additive migration)
-- Safe to run alongside the existing anime_entries and user_roles tables.
-- Does not change account roles or existing collection permissions.

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null,
  display_name text not null default 'Anime Fan',
  bio text not null default '',
  avatar_url text not null default '',
  is_public boolean not null default false,
  collection_public boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_username_format check (username ~ '^[a-z0-9][a-z0-9_-]{2,19}$'),
  constraint profiles_display_name_length check (char_length(display_name) between 1 and 40),
  constraint profiles_bio_length check (char_length(bio) <= 160),
  constraint profiles_collection_visibility check (collection_public = false or is_public = true)
);

create unique index if not exists profiles_username_lower_unique
  on public.profiles (lower(username));

alter table public.profiles enable row level security;

drop policy if exists "Users can view their own profile" on public.profiles;
create policy "Users can view their own profile"
  on public.profiles for select to authenticated
  using (auth.uid() = id);

drop policy if exists "Users can create their own profile" on public.profiles;
create policy "Users can create their own profile"
  on public.profiles for insert to authenticated
  with check (auth.uid() = id);

drop policy if exists "Users can update their own profile" on public.profiles;
create policy "Users can update their own profile"
  on public.profiles for update to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

grant select, insert, update on public.profiles to authenticated;
revoke all on public.profiles from anon;

create or replace function public.set_profile_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_profile_updated_at();

create or replace function public.create_profile_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  requested_name text;
begin
  requested_name := lower(regexp_replace(coalesce(new.raw_user_meta_data->>'username', ''), '[^a-z0-9_-]', '', 'g'));
  if length(requested_name) < 3 or length(requested_name) > 20 then
    requested_name := 'user-' || substr(replace(new.id::text, '-', ''), 1, 8);
  end if;

  insert into public.profiles (id, username, display_name)
  values (
    new.id,
    requested_name,
    coalesce(nullif(left(trim(new.raw_user_meta_data->>'display_name'), 40), ''), 'Anime Fan')
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile
  after insert on auth.users
  for each row execute function public.create_profile_for_new_user();

-- Backfill profiles for accounts that existed before this migration.
insert into public.profiles (id, username, display_name)
select
  u.id,
  'user-' || substr(replace(u.id::text, '-', ''), 1, 8),
  coalesce(nullif(left(trim(u.raw_user_meta_data->>'display_name'), 40), ''), 'Anime Fan')
from auth.users u
on conflict (id) do nothing;

-- Public access is deliberately provided through this narrow RPC, not direct
-- table access. It omits email, auth IDs, private notes and internal row IDs.
create or replace function public.get_public_anime_profile(p_username text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  profile_row public.profiles%rowtype;
  public_collection jsonb := '[]'::jsonb;
begin
  select *
    into profile_row
    from public.profiles
   where lower(username) = lower(trim(p_username))
     and is_public = true
   limit 1;

  if not found then
    return null;
  end if;

  if profile_row.collection_public then
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'title', data->'title',
          'status', data->'status',
          'priority', data->'priority',
          'episode', data->'episode',
          'total', data->'total',
          'seasons', data->'seasons',
          'currentSeason', data->'currentSeason',
          'poster', data->'poster',
          'favourite', data->'favourite',
          'episodeGuide', data->'episodeGuide',
          'watchedEpisodes', data->'watchedEpisodes'
        )
        order by coalesce(data->>'title', '')
      ),
      '[]'::jsonb
    )
    into public_collection
    from public.anime_entries
    where user_id = profile_row.id;
  end if;

  return jsonb_build_object(
    'username', profile_row.username,
    'display_name', profile_row.display_name,
    'bio', profile_row.bio,
    'avatar_url', profile_row.avatar_url,
    'created_at', profile_row.created_at,
    'collection_public', profile_row.collection_public,
    'anime', public_collection
  );
end;
$$;

revoke all on function public.get_public_anime_profile(text) from public;
grant execute on function public.get_public_anime_profile(text) to anon, authenticated;
