-- Minimal Supabase-compatible schema for isolated beta migration validation.
create role anon nologin;
create role authenticated nologin;
create schema auth;
create schema private;
create table auth.users (id uuid primary key);
create or replace function auth.uid()
returns uuid language sql stable
as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create table public.profiles (
  id uuid primary key references auth.users(id),
  username text unique not null,
  display_name text,
  is_public boolean not null default true
);
create table public.user_roles (
  user_id uuid not null references auth.users(id),
  role text not null,
  primary key (user_id, role)
);
create or replace function private.anime_hub_feedback_is_owner()
returns boolean language sql stable security definer set search_path=''
as $$
  select exists (select 1 from public.user_roles
    where user_id=auth.uid() and role='owner')
$$;
create table public.anime_hub_activity (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id),
  event_type text not null,
  created_at timestamptz not null default now()
);
insert into auth.users(id) values
 ('00000000-0000-0000-0000-000000000001'),
 ('00000000-0000-0000-0000-000000000002');
insert into public.profiles(id,username,display_name,is_public) values
 ('00000000-0000-0000-0000-000000000001','beta_tester','Beta Tester',true),
 ('00000000-0000-0000-0000-000000000002','beta_owner','Beta Owner',true);
insert into public.user_roles(user_id,role)
values ('00000000-0000-0000-0000-000000000002','owner');
