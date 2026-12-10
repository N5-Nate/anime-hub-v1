create or replace function public.anime_hub_staff_list_accounts()
returns table(user_id uuid,email text,created_at timestamptz,last_sign_in_at timestamptz,account_status text,suspension_reason text)
language plpgsql stable security definer set search_path=''
as $$
begin
 if auth.uid() is null or not public.anime_hub_has_permission('accounts.view') then
  raise exception 'You do not have permission to view member accounts';
 end if;
 return query
 select u.id,u.email::text,u.created_at,u.last_sign_in_at,coalesce(c.status,'active')::text,c.suspension_reason
 from auth.users u
 left join public.user_roles r on r.user_id=u.id
 left join public.anime_hub_account_controls c on c.user_id=u.id
 where coalesce(r.role,'user')='user'
 order by u.created_at;
end;
$$;

create or replace function public.anime_hub_suspend_user(target_user uuid, reason text default null)
returns void language plpgsql security definer set search_path=''
as $$
declare v_actor_is_owner boolean; v_target_role text;
begin
 v_actor_is_owner:=exists(select 1 from public.user_roles ur where ur.user_id=auth.uid() and ur.role='owner');
 if auth.uid() is null or (not v_actor_is_owner and not public.anime_hub_has_permission('accounts.manage_status')) then
  raise exception 'You do not have permission to suspend accounts';
 end if;
 if target_user=auth.uid() then raise exception 'You cannot suspend your own account'; end if;
 select coalesce((select ur.role from public.user_roles ur where ur.user_id=target_user),'user') into v_target_role;
 if v_target_role='owner' or (not v_actor_is_owner and v_target_role<>'user') then
  raise exception 'Only the Owner can change staff account status';
 end if;
 if not exists(select 1 from auth.users u where u.id=target_user) then raise exception 'Account not found'; end if;
 insert into public.anime_hub_account_controls(user_id,status,suspension_reason,updated_by,updated_at)
 values(target_user,'suspended',nullif(trim(reason),''),auth.uid(),now())
 on conflict(user_id) do update set status='suspended',suspension_reason=nullif(trim(reason),''),
  updated_by=auth.uid(),updated_at=now();
end;
$$;

create or replace function public.anime_hub_restore_user(target_user uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare v_actor_is_owner boolean; v_target_role text;
begin
 v_actor_is_owner:=exists(select 1 from public.user_roles ur where ur.user_id=auth.uid() and ur.role='owner');
 if auth.uid() is null or (not v_actor_is_owner and not public.anime_hub_has_permission('accounts.manage_status')) then
  raise exception 'You do not have permission to restore accounts';
 end if;
 if target_user=auth.uid() then raise exception 'You cannot change your own account status'; end if;
 select coalesce((select ur.role from public.user_roles ur where ur.user_id=target_user),'user') into v_target_role;
 if v_target_role='owner' or (not v_actor_is_owner and v_target_role<>'user') then
  raise exception 'Only the Owner can change staff account status';
 end if;
 if not exists(select 1 from auth.users u where u.id=target_user) then raise exception 'Account not found'; end if;
 update public.anime_hub_account_controls set status='active',suspension_reason=null,
  updated_by=auth.uid(),updated_at=now() where user_id=target_user;
end;
$$;

revoke all on function public.anime_hub_staff_list_accounts() from public,anon;
grant execute on function public.anime_hub_staff_list_accounts() to authenticated;
