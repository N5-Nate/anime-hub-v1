create or replace function public.anime_hub_owner_set_permission(target_user uuid,permission_key text,allowed boolean)
returns void language plpgsql security definer set search_path=''
as $$
declare v_old_allowed boolean;
begin
 if auth.uid() is null or not exists(select 1 from public.user_roles where user_id=auth.uid() and role='owner') then
  raise exception 'Only the Owner can change individual permissions';
 end if;
 if not exists(select 1 from auth.users where id=target_user) then raise exception 'User does not exist'; end if;
 if not exists(select 1 from private.anime_hub_permission_catalog c where c.permission_key=$2) then raise exception 'Unknown permission'; end if;
 select o.allowed into v_old_allowed from private.anime_hub_user_permission_overrides o
  where o.user_id=target_user and o.permission_key=$2;
 insert into private.anime_hub_user_permission_overrides(user_id,permission_key,allowed,granted_by,updated_at)
 values(target_user,$2,allowed,auth.uid(),now())
 on conflict(user_id,permission_key) do update set allowed=excluded.allowed,granted_by=excluded.granted_by,updated_at=now();
 insert into private.anime_hub_permission_audit(actor_id,target_user_id,permission_key,old_allowed,new_allowed)
 values(auth.uid(),target_user,$2,v_old_allowed,allowed);
end;
$$;

create or replace function public.anime_hub_owner_user_permissions(target_user uuid)
returns table(permission_key text,description text,effective_allowed boolean,override_allowed boolean,updated_at timestamptz)
language plpgsql stable security definer set search_path=''
as $$
declare v_role text;
begin
 if auth.uid() is null or not exists(select 1 from public.user_roles where user_id=auth.uid() and role='owner') then
  raise exception 'Only the Owner can view individual permission assignments';
 end if;
 if not exists(select 1 from auth.users where id=target_user) then raise exception 'User does not exist'; end if;
 select coalesce((select ur.role from public.user_roles ur where ur.user_id=target_user),'user') into v_role;
 return query
 select c.permission_key,c.description,
  case when v_role='owner' then true else coalesce(o.allowed,exists(
   select 1 from private.anime_hub_role_permissions rp where rp.role=v_role and rp.permission_key=c.permission_key
  )) end,o.allowed,o.updated_at
 from private.anime_hub_permission_catalog c
 left join private.anime_hub_user_permission_overrides o on o.user_id=target_user and o.permission_key=c.permission_key
 order by c.permission_key;
end;
$$;

create or replace function public.anime_hub_owner_permission_audit()
returns table(actor_id uuid,target_user_id uuid,permission_key text,old_allowed boolean,new_allowed boolean,created_at timestamptz)
language plpgsql stable security definer set search_path=''
as $$
begin
 if auth.uid() is null or not exists(select 1 from public.user_roles where user_id=auth.uid() and role='owner') then
  raise exception 'Only the Owner can view permission audit history';
 end if;
 return query select a.actor_id,a.target_user_id,a.permission_key,a.old_allowed,a.new_allowed,a.created_at
 from private.anime_hub_permission_audit a order by a.created_at desc limit 200;
end;
$$;
revoke all on function public.anime_hub_owner_set_permission(uuid,text,boolean) from public,anon;
revoke all on function public.anime_hub_owner_user_permissions(uuid) from public,anon;
revoke all on function public.anime_hub_owner_permission_audit() from public,anon;
grant execute on function public.anime_hub_owner_set_permission(uuid,text,boolean) to authenticated;
grant execute on function public.anime_hub_owner_user_permissions(uuid) to authenticated;
grant execute on function public.anime_hub_owner_permission_audit() to authenticated;
