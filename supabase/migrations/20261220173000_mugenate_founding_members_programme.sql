-- MUGENATE Founding Members: a capped, permanent, cosmetic recognition programme.
create table if not exists public.mugenate_founding_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  slot smallint not null unique check (slot between 1 and 12),
  awarded_at timestamptz not null default now(),
  awarded_by uuid references auth.users(id) on delete set null
);
alter table public.mugenate_founding_members enable row level security;
drop policy if exists "Members can view their own founding status" on public.mugenate_founding_members;
create policy "Members can view their own founding status"
  on public.mugenate_founding_members for select to authenticated
  using ((select auth.uid()) = user_id);
revoke all on public.mugenate_founding_members from anon;
revoke insert, update, delete on public.mugenate_founding_members from authenticated;
grant select on public.mugenate_founding_members to authenticated;

alter table public.profiles drop constraint if exists profiles_theme_key_check;
alter table public.profiles add constraint profiles_theme_key_check
  check (theme_key = any (array['midnight','sakura','ocean','ember','emerald','crimson','amethyst','arctic','volt','custom','founders']::text[]));

create or replace function public.guard_founding_member_theme()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.theme_key = 'founders'
     and not exists (select 1 from public.mugenate_founding_members fm where fm.user_id = new.id) then
    raise exception 'The Founders theme is exclusive to MUGENATE Founding Members.';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_founding_member_theme() from public;
drop trigger if exists profiles_guard_founding_member_theme on public.profiles;
create trigger profiles_guard_founding_member_theme
  before insert or update of theme_key on public.profiles
  for each row execute function public.guard_founding_member_theme();

create or replace function public.award_mugenate_founding_member(p_username text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor_role text;
  target_user_id uuid;
  assigned_slot smallint;
  existing_slot smallint;
begin
  if auth.uid() is null then
    raise exception 'Authentication required.';
  end if;
  select role into actor_role from public.user_roles where user_id = auth.uid();
  if actor_role not in ('owner','admin') then
    raise exception 'Only the MUGENATE owner or an administrator can award Founding Member status.';
  end if;
  select id into target_user_id
    from public.profiles
   where lower(username) = lower(trim(p_username))
   limit 1;
  if target_user_id is null then
    raise exception 'No MUGENATE account was found for that username.';
  end if;
  perform pg_advisory_xact_lock(hashtext('mugenate_founding_members_cap_12'));
  select slot into existing_slot from public.mugenate_founding_members where user_id = target_user_id;
  if existing_slot is not null then
    return jsonb_build_object('awarded', true, 'already_member', true, 'slot', existing_slot);
  end if;
  select slots.slot::smallint into assigned_slot
    from generate_series(1,12) as slots(slot)
   where not exists (select 1 from public.mugenate_founding_members fm where fm.slot = slots.slot)
   order by slots.slot
   limit 1;
  if assigned_slot is null then
    raise exception 'All 12 Founding Member places have been awarded.';
  end if;
  insert into public.mugenate_founding_members(user_id,slot,awarded_by)
  values(target_user_id,assigned_slot,auth.uid());
  return jsonb_build_object('awarded', true, 'already_member', false, 'slot', assigned_slot);
end;
$$;
revoke all on function public.award_mugenate_founding_member(text) from public;
grant execute on function public.award_mugenate_founding_member(text) to authenticated;

create or replace function public.get_public_founding_member_status(p_username text)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case when fm.user_id is null
    then jsonb_build_object('is_founding_member', false)
    else jsonb_build_object(
      'is_founding_member', true,
      'slot', fm.slot,
      'awarded_at', fm.awarded_at
    )
  end
  from public.profiles p
  left join public.mugenate_founding_members fm on fm.user_id = p.id
  where lower(p.username) = lower(trim(p_username))
    and p.is_public = true
  limit 1;
$$;
revoke all on function public.get_public_founding_member_status(text) from public;
grant execute on function public.get_public_founding_member_status(text) to anon, authenticated;
