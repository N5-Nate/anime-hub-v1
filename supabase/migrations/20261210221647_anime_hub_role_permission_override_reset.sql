create or replace function public.anime_hub_owner_clear_permission_override(target_user uuid,permission_key text)
returns void language plpgsql security definer set search_path=''
as $$
declare v_old_allowed boolean; v_role text; v_new_effective boolean;
begin
 if auth.uid() is null or not exists(select 1 from public.user_roles where user_id=auth.uid() and role='owner') then
  raise exception 'Only the Owner can clear individual permission overrides';
 end if;
 if not exists(select 1 from auth.users where id=target_user) then raise exception 'User does not exist'; end if;
 if not exists(select 1 from private.anime_hub_permission_catalog c where c.permission_key=$2) then raise exception 'Unknown permission'; end if;
 select o.allowed into v_old_allowed from private.anime_hub_user_permission_overrides o
  where o.user_id=target_user and o.permission_key=$2;
 if not found then return; end if;
 select coalesce((select ur.role from public.user_roles ur where ur.user_id=target_user),'user') into v_role;
 delete from private.anime_hub_user_permission_overrides o where o.user_id=target_user and o.permission_key=$2;
 select exists(select 1 from private.anime_hub_role_permissions rp where rp.role=v_role and rp.permission_key=$2)
  into v_new_effective;
 insert into private.anime_hub_permission_audit(actor_id,target_user_id,permission_key,old_allowed,new_allowed)
 values(auth.uid(),target_user,$2,v_old_allowed,v_new_effective);
end;
$$;
revoke all on function public.anime_hub_owner_clear_permission_override(uuid,text) from public,anon;
grant execute on function public.anime_hub_owner_clear_permission_override(uuid,text) to authenticated;
