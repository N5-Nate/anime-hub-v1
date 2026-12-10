create schema if not exists private;

alter table public.user_roles drop constraint if exists user_roles_role_check;
alter table public.user_roles add constraint user_roles_role_check
  check (role = any (array['owner','admin','developer','moderator','user']::text[]));

create table if not exists private.anime_hub_permission_catalog (
  permission_key text primary key,
  description text not null
);
create table if not exists private.anime_hub_role_permissions (
  role text not null check (role = any (array['admin','developer','moderator','user']::text[])),
  permission_key text not null references private.anime_hub_permission_catalog(permission_key) on delete cascade,
  primary key (role, permission_key)
);
create table if not exists private.anime_hub_user_permission_overrides (
  user_id uuid not null references auth.users(id) on delete cascade,
  permission_key text not null references private.anime_hub_permission_catalog(permission_key) on delete cascade,
  allowed boolean not null,
  granted_by uuid not null references auth.users(id),
  updated_at timestamptz not null default now(),
  primary key (user_id, permission_key)
);
create table if not exists private.anime_hub_role_audit (
  id bigint generated always as identity primary key,
  actor_id uuid not null references auth.users(id),
  target_user_id uuid not null references auth.users(id),
  old_role text not null,
  new_role text not null,
  created_at timestamptz not null default now()
);
create table if not exists private.anime_hub_permission_audit (
  id bigint generated always as identity primary key,
  actor_id uuid not null references auth.users(id),
  target_user_id uuid not null references auth.users(id),
  permission_key text not null references private.anime_hub_permission_catalog(permission_key),
  old_allowed boolean,
  new_allowed boolean not null,
  created_at timestamptz not null default now()
);

alter table private.anime_hub_permission_catalog enable row level security;
alter table private.anime_hub_role_permissions enable row level security;
alter table private.anime_hub_user_permission_overrides enable row level security;
alter table private.anime_hub_role_audit enable row level security;
alter table private.anime_hub_permission_audit enable row level security;
revoke all on all tables in schema private from anon, authenticated;

insert into private.anime_hub_permission_catalog(permission_key,description) values
 ('accounts.view','View account directory and account-level operational information'),
 ('accounts.manage_status','Suspend or restore member accounts'),
 ('feedback.review_all','Review all feedback submissions'),
 ('feedback.review_assigned','Review submissions routed to the assigned staff role'),
 ('feedback.route','Change feedback routing and assignment'),
 ('feedback.internal_notes','Read and write staff-only feedback notes'),
 ('feedback.submit','Submit feedback and ideas'),
 ('feedback.comment','Comment on public feedback discussions'),
 ('feedback.vote','Vote on public suggestions'),
 ('moderation.reports','Review community reports'),
 ('moderation.notices.issue','Issue formal conduct notices'),
 ('moderation.notices.acknowledge','Review notice delivery and acknowledgement records'),
 ('platform.analytics.view','View platform-wide operational analytics'),
 ('platform.settings.manage','Manage approved platform settings'),
 ('technical.diagnostics.view','View technical diagnostics and service health'),
 ('technical.deployments.manage','Prepare and manage technical deployments'),
 ('roles.manage','Appoint or revoke staff roles'),
 ('permissions.manage','Grant or revoke individual permission overrides')
on conflict (permission_key) do update set description=excluded.description;

insert into private.anime_hub_role_permissions(role,permission_key) values
 ('admin','accounts.view'),('admin','accounts.manage_status'),('admin','feedback.review_all'),
 ('admin','feedback.route'),('admin','feedback.internal_notes'),('admin','moderation.reports'),
 ('admin','moderation.notices.issue'),('admin','moderation.notices.acknowledge'),('admin','platform.analytics.view'),
 ('developer','feedback.review_assigned'),('developer','feedback.internal_notes'),
 ('developer','technical.diagnostics.view'),('developer','technical.deployments.manage'),
 ('moderator','feedback.review_assigned'),('moderator','feedback.internal_notes'),
 ('moderator','moderation.reports'),('moderator','moderation.notices.issue'),('moderator','moderation.notices.acknowledge'),
 ('user','feedback.submit'),('user','feedback.comment'),('user','feedback.vote')
on conflict do nothing;

create or replace function public.anime_hub_has_permission(p_permission_key text)
returns boolean language sql stable security definer set search_path=''
as $$
 select coalesce((
  select case
   when not exists(select 1 from private.anime_hub_permission_catalog c where c.permission_key=p_permission_key) then false
   when ur.role='owner' then true
   else coalesce(
    (select o.allowed from private.anime_hub_user_permission_overrides o
     where o.user_id=auth.uid() and o.permission_key=p_permission_key),
    exists(select 1 from private.anime_hub_role_permissions rp
           where rp.role=coalesce(ur.role,'user') and rp.permission_key=p_permission_key)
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
  select coalesce(array_agg(permission_key order by permission_key),array[]::text[])
   into v_permissions from private.anime_hub_permission_catalog;
 else
  select coalesce(array_agg(c.permission_key order by c.permission_key),array[]::text[])
   into v_permissions from private.anime_hub_permission_catalog c
   where coalesce(
    (select o.allowed from private.anime_hub_user_permission_overrides o
     where o.user_id=auth.uid() and o.permission_key=c.permission_key),
    exists(select 1 from private.anime_hub_role_permissions rp
           where rp.role=v_role and rp.permission_key=c.permission_key)
   );
 end if;
 return jsonb_build_object('role',v_role,
  'label',case v_role when 'owner' then 'Owner' when 'admin' then 'Administrator'
   when 'developer' then 'Developer' when 'moderator' then 'Moderator' else 'Member' end,
  'permissions',to_jsonb(v_permissions));
end;
$$;

create or replace function public.anime_hub_owner_set_role(target_user uuid,new_role text)
returns void language plpgsql security definer set search_path=''
as $$
declare v_old_role text;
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

create or replace function public.anime_hub_owner_role_audit()
returns table(actor_id uuid,target_user_id uuid,old_role text,new_role text,created_at timestamptz)
language plpgsql stable security definer set search_path=''
as $$
begin
 if auth.uid() is null or not exists(select 1 from public.user_roles where user_id=auth.uid() and role='owner') then
  raise exception 'Only the Owner can view role audit history';
 end if;
 return query select a.actor_id,a.target_user_id,a.old_role,a.new_role,a.created_at
 from private.anime_hub_role_audit a order by a.created_at desc limit 200;
end;
$$;

create or replace function public.grant_anime_hub_developer(target_user uuid)
returns void language plpgsql security definer set search_path=''
as $$ begin perform public.anime_hub_owner_set_role(target_user,'developer'); end; $$;

create or replace function public.revoke_anime_hub_developer(target_user uuid)
returns void language plpgsql security definer set search_path=''
as $$
begin
 if auth.uid() is null or not exists(select 1 from public.user_roles where user_id=auth.uid() and role='owner') then
  raise exception 'Only the Owner can revoke Developers';
 end if;
 if exists(select 1 from public.user_roles where user_id=target_user and role='developer') then
  perform public.anime_hub_owner_set_role(target_user,'user');
 end if;
end;
$$;

create or replace function private.anime_hub_feedback_can_manage_post(p_post_id uuid)
returns boolean language sql stable security definer set search_path=''
as $$
 select public.anime_hub_account_is_active() and exists(
  select 1 from public.anime_hub_feedback_posts p where p.id=p_post_id and (
   public.anime_hub_has_permission('feedback.review_all')
   or (p.assigned_role=case
    when exists(select 1 from public.user_roles ur where ur.user_id=auth.uid() and ur.role='admin') then 'admin'
    when exists(select 1 from public.user_roles ur where ur.user_id=auth.uid() and ur.role='developer') then 'developer'
    when exists(select 1 from public.user_roles ur where ur.user_id=auth.uid() and ur.role='moderator') then 'moderator'
    else 'user' end and public.anime_hub_has_permission('feedback.review_assigned'))
  )
 );
$$;

create or replace function private.anime_hub_feedback_can_access_post(p_post_id uuid)
returns boolean language sql stable security definer set search_path=''
as $$
 select public.anime_hub_account_is_active() and exists(
  select 1 from public.anime_hub_feedback_posts p where p.id=p_post_id
  and (p.visibility='public' or p.author_id=auth.uid() or private.anime_hub_feedback_can_manage_post(p_post_id))
 );
$$;

revoke all on function public.anime_hub_has_permission(text) from public,anon;
revoke all on function public.anime_hub_current_role_access() from public,anon;
revoke all on function public.anime_hub_owner_set_role(uuid,text) from public,anon;
revoke all on function public.anime_hub_owner_set_permission(uuid,text,boolean) from public,anon;
revoke all on function public.anime_hub_owner_role_audit() from public,anon;
revoke all on function public.grant_anime_hub_developer(uuid) from public,anon;
revoke all on function public.revoke_anime_hub_developer(uuid) from public,anon;
grant execute on function public.anime_hub_has_permission(text) to authenticated;
grant execute on function public.anime_hub_current_role_access() to authenticated;
grant execute on function public.anime_hub_owner_set_role(uuid,text) to authenticated;
grant execute on function public.anime_hub_owner_set_permission(uuid,text,boolean) to authenticated;
grant execute on function public.anime_hub_owner_role_audit() to authenticated;
grant execute on function public.grant_anime_hub_developer(uuid) to authenticated;
grant execute on function public.revoke_anime_hub_developer(uuid) to authenticated;
