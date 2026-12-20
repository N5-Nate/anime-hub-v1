-- Ensure accounts without a user_roles row cannot call the award RPC.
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
  if actor_role is null or actor_role not in ('owner','admin') then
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
