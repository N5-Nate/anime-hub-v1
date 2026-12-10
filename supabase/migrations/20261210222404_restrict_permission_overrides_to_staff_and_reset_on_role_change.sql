create or replace function public.anime_hub_has_permission(p_permission_key text)
returns boolean language sql stable security definer set search_path=''
as $$
 select coalesce((
  select case
   when not exists(select 1 from private.anime_hub_permission_catalog c where c.permission_key=p_permission_key) then false
   when ur.role='owner' then true
   when coalesce(ur.role,'user')='user' then exists(
    select 1 from private.anime_hub_role_permissions rp where rp.role='user' and rp.permission_key=p_permission_key
   )
   else coalesce(
    (select o.allowed from private.anime_hub_user_permission_overrides o where o.user_id=auth.uid() and o.permission_key=p_permission_key),
    exists(select 1 from private.anime_hub_role_permissions rp where rp.role=ur.role and rp.permission_key=p_permission_key)
   )
  end
  from (select auth.uid() uid) caller
  left join public.user_roles ur on ur.user_id=caller.uid
  where caller.uid is not null and public.anime_hub_account_is_active()
 ),false);
$$;

create or replace function public.anime_hub_current_role_access()
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare v_role text; v_permissions text[];
begin
 if auth.uid() is null or not public.anime_hub_account_is_active() then
  return jsonb_build_object('role',null,'label',null,'permissions','[]'::jsonb);
 end if;
 select coalesce(role,'user') into v_role from public.user_roles where user_id=auth.uid();
 v_role:=coalesce(v_role,'user');
 if v_role='owner' then
  select coalesce(array_agg(permission_key order by permission_key),array[]::text[]) into v_permissions
  from private.anime_hub_permission_catalog;
 else
  select coalesce(array_agg(c.permission_key order by c.permission_key),array[]::text[])
  into v_permissions from private.anime_hub_permission_catalog c
  where case when v_role='user' then exists(
   select 1 from private.anime_hub_role_permissions rp where rp.role='user' and rp.permission_key=c.permission_key
  ) else coalesce(
   (select o.allowed from private.anime_hub_user_permission_overrides o where o.user_id=auth.uid() and o.permission_key=c.permission_key),
   exists(select 1 from private.anime_hub_role_permissions rp where rp.role=v_role and rp.permission_key=c.permission_key)
  ) end;
 end if;
 return jsonb_build_object('role',v_role,'label',case v_role when 'owner' then 'Owner' when 'admin' then 'Administrator'
  when 'developer' then 'Developer' when 'moderator' then 'Moderator' else 'Member' end,'permissions',to_jsonb(v_permissions));
end;
$$;

create or replace function public.anime_hub_owner_set_role(target_user uuid,new_role text)
returns void language plpgsql security definer set search_path=''
as $$
declare v_old_role text; v_override record; v_new_effective boolean;
begin
 if auth.uid() is null or not exists(select 1 from public.user_roles where user_id=auth.uid() and role='owner') then
  raise exception 'Only the Owner can appoint or revoke staff roles';
 end if;
 if new_role not in ('admin','developer','moderator','user') then
  raise exception 'Invalid role. Owner cannot be assigned or changed through this function.';
 end if;
 if not exists(select 1 from auth.users where id=target_user) then raise exception 'User does not exist'; end if;
 select coalesce((select role from public.user_roles where user_id=target_user),'user') into v_old_role;
 if v_old_role='owner' then raise exception 'The Owner role is protected'; end if;
 if v_old_role is distinct from new_role then
  for v_override in select permission_key,allowed from private.anime_hub_user_permission_overrides where user_id=target_user loop
   select exists(select 1 from private.anime_hub_role_permissions rp where rp.role=new_role and rp.permission_key=v_override.permission_key)
    into v_new_effective;
   insert into private.anime_hub_permission_audit(actor_id,target_user_id,permission_key,old_allowed,new_allowed)
    values(auth.uid(),target_user,v_override.permission_key,v_override.allowed,v_new_effective);
  end loop;
  delete from private.anime_hub_user_permission_overrides where user_id=target_user;
 end if;
 insert into public.user_roles(user_id,role) values(target_user,new_role)
 on conflict(user_id) do update set role=excluded.role;
 insert into private.anime_hub_role_audit(actor_id,target_user_id,old_role,new_role)
 values(auth.uid(),target_user,v_old_role,new_role);
end;
$$;

create or replace function public.anime_hub_owner_set_permission(target_user uuid,permission_key text,allowed boolean)
returns void language plpgsql security definer set search_path=''
as $$
declare v_old_allowed boolean;
begin
 if auth.uid() is null or not exists(select 1 from public.user_roles where user_id=auth.uid() and role='owner') then
  raise exception 'Only the Owner can change individual permissions';
 end if;
 if not exists(select 1 from auth.users where id=target_user) then raise exception 'User does not exist'; end if;
 if not exists(select 1 from public.user_roles where user_id=target_user and role in ('admin','developer','moderator')) then
  raise exception 'Assign a staff role before setting individual permissions';
 end if;
 if not exists(select 1 from private.anime_hub_permission_catalog c where c.permission_key=$2) then raise exception 'Unknown permission'; end if;
 select o.allowed into v_old_allowed from private.anime_hub_user_permission_overrides o where o.user_id=target_user and o.permission_key=$2;
 insert into private.anime_hub_user_permission_overrides(user_id,permission_key,allowed,granted_by,updated_at)
 values(target_user,$2,allowed,auth.uid(),now())
 on conflict(user_id,permission_key) do update set allowed=excluded.allowed,granted_by=excluded.granted_by,updated_at=now();
 insert into private.anime_hub_permission_audit(actor_id,target_user_id,permission_key,old_allowed,new_allowed)
 values(auth.uid(),target_user,$2,v_old_allowed,allowed);
end;
$$;

create or replace function public.anime_hub_owner_clear_permission_override(target_user uuid,permission_key text)
returns void language plpgsql security definer set search_path=''
as $$
declare v_old_allowed boolean; v_role text; v_new_effective boolean;
begin
 if auth.uid() is null or not exists(select 1 from public.user_roles where user_id=auth.uid() and role='owner') then
  raise exception 'Only the Owner can clear individual permission overrides';
 end if;
 if not exists(select 1 from auth.users where id=target_user) then raise exception 'User does not exist'; end if;
 select coalesce((select ur.role from public.user_roles ur where ur.user_id=target_user),'user') into v_role;
 if v_role not in ('admin','developer','moderator') then
  raise exception 'Individual permission overrides are only available to appointed staff';
 end if;
 if not exists(select 1 from private.anime_hub_permission_catalog c where c.permission_key=$2) then raise exception 'Unknown permission'; end if;
 select o.allowed into v_old_allowed from private.anime_hub_user_permission_overrides o where o.user_id=target_user and o.permission_key=$2;
 if not found then return; end if;
 delete from private.anime_hub_user_permission_overrides o where o.user_id=target_user and o.permission_key=$2;
 select exists(select 1 from private.anime_hub_role_permissions rp where rp.role=v_role and rp.permission_key=$2) into v_new_effective;
 insert into private.anime_hub_permission_audit(actor_id,target_user_id,permission_key,old_allowed,new_allowed)
 values(auth.uid(),target_user,$2,v_old_allowed,v_new_effective);
end;
$$;
