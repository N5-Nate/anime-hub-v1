-- First-time discovery onboarding preferences.
-- Existing accounts are marked complete so this never interrupts established users.
alter table public.profiles
  add column if not exists onboarding_completed boolean not null default false,
  add column if not exists discovery_genres integer[] not null default '{}';

update public.profiles
set onboarding_completed = true
where onboarding_completed = false;

