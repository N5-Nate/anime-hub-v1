-- MUGENATE Beta Recognition System
-- Active days are distinct UTC dates with real collection activity. Sign-ins do not count.
create table if not exists public.anime_hub_beta_awards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  tier text not null check (tier in ('bronze','silver','gold','platinum')),
  awarded_at timestamptz not null default now(),
  awarded_by uuid references auth.users(id) on delete set null,
  award_note text,
  unique(user_id,tier)
);
create table if not exists public.anime_hub_beta_review_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  tier text not null check (tier in ('gold','platinum')),
  contribution_note text not null check (length(trim(contribution_note)) between 20 and 2000),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  submitted_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null,
  review_note text
);
create index if not exists anime_hub_beta_requests_status_idx on public.anime_hub_beta_review_requests(status,submitted_at desc);
create table if not exists public.anime_hub_beta_award_audit (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  tier text not null,
  action text not null check (action in ('awarded','rejected','revoked')),
  actor_id uuid references auth.users(id) on delete set null,
  note text,
  created_at timestamptz not null default now()
);
alter table public.anime_hub_beta_awards enable row level security;
alter table public.anime_hub_beta_review_requests enable row level security;
alter table public.anime_hub_beta_award_audit enable row level security;
revoke all on public.anime_hub_beta_awards,public.anime_hub_beta_review_requests,public.anime_hub_beta_award_audit from anon,authenticated;

create or replace function public.anime_hub_beta_progress()
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare v_uid uuid:=auth.uid(); v_days integer; v_awards jsonb;
begin
 if v_uid is null then raise exception 'Sign in required'; end if;
 select count(*)::integer into v_days
 from (select distinct (created_at at time zone 'UTC')::date as active_day
       from public.anime_hub_activity
       where user_id=v_uid and event_type in ('anime_added','anime_updated','anime_removed')) d;
 select coalesce(jsonb_agg(jsonb_build_object('tier',tier,'awarded_at',awarded_at,'award_note',award_note) order by case tier when 'bronze' then 1 when 'silver' then 2 when 'gold' then 3 else 4 end),'[]'::jsonb)
 into v_awards from public.anime_hub_beta_awards where user_id=v_uid;
 return jsonb_build_object('active_days',v_days,'next_tier',
   case when v_days<7 then 'bronze' when v_days<21 then 'silver' when v_days<35 then 'gold' when v_days<50 then 'platinum' else null end,
   'bronze_progress',least(v_days,7),'silver_progress',least(v_days,21),'gold_progress',least(v_days,35),'platinum_progress',least(v_days,50),
   'awards',v_awards,
   'requests',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'tier',tier,'status',status,'submitted_at',submitted_at,'review_note',review_note) order by submitted_at desc),'[]'::jsonb) from public.anime_hub_beta_review_requests where user_id=v_uid));
end; $$;

create or replace function public.anime_hub_beta_submit_review(p_tier text,p_contribution_note text)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_uid uuid:=auth.uid(); v_days integer; v_id uuid;
begin
 if v_uid is null then raise exception 'Sign in required'; end if;
 if p_tier not in ('gold','platinum') then raise exception 'Only Gold and Platinum require Owner review'; end if;
 if length(trim(coalesce(p_contribution_note,'')))<20 or length(p_contribution_note)>2000 then raise exception 'Please describe your contribution in 20 to 2000 characters'; end if;
 select count(*)::integer into v_days from (select distinct (created_at at time zone 'UTC')::date
 from public.anime_hub_activity where user_id=v_uid and event_type in ('anime_added','anime_updated','anime_removed')) d;
 if (p_tier='gold' and v_days<35) or (p_tier='platinum' and v_days<50) then raise exception 'You have not reached the active-day requirement for this tier'; end if;
 if exists(select 1 from public.anime_hub_beta_awards where user_id=v_uid and tier=p_tier) then raise exception 'This badge has already been awarded'; end if;
 if exists(select 1 from public.anime_hub_beta_review_requests where user_id=v_uid and tier=p_tier and status='pending') then raise exception 'A review request is already pending'; end if;
 insert into public.anime_hub_beta_review_requests(user_id,tier,contribution_note) values(v_uid,p_tier,trim(p_contribution_note)) returning id into v_id;
 return v_id;
end; $$;

create or replace function public.anime_hub_owner_beta_overview()
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare v_result jsonb;
begin
 if not coalesce(private.anime_hub_feedback_is_owner(),false) then raise exception 'Owner access required'; end if;
 select jsonb_build_object(
  'members',coalesce((select jsonb_agg(jsonb_build_object('user_id',p.id,'username',p.username,'display_name',p.display_name,'active_days',d.active_days,
   'awards',(select coalesce(jsonb_agg(a.tier),'[]'::jsonb) from public.anime_hub_beta_awards a where a.user_id=p.id))
   order by d.active_days desc,p.username) from public.profiles p left join lateral
   (select count(*)::integer active_days from (select distinct (x.created_at at time zone 'UTC')::date
    from public.anime_hub_activity x where x.user_id=p.id and x.event_type in ('anime_added','anime_updated','anime_removed')) days) d on true),'[]'::jsonb),
  'requests',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'user_id',r.user_id,'username',p.username,'display_name',p.display_name,'tier',r.tier,'contribution_note',r.contribution_note,'status',r.status,'submitted_at',r.submitted_at) order by r.submitted_at) from public.anime_hub_beta_review_requests r join public.profiles p on p.id=r.user_id where r.status='pending'),'[]'::jsonb),
  'award_history',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'user_id',a.user_id,'username',p.username,'tier',a.tier,'awarded_at',a.awarded_at,'award_note',a.award_note) order by a.awarded_at desc) from public.anime_hub_beta_awards a join public.profiles p on p.id=a.user_id),'[]'::jsonb)
 ) into v_result;
 return v_result;
end; $$;

create or replace function public.anime_hub_owner_beta_review(p_request_id uuid,p_approve boolean,p_review_note text default null)
returns void language plpgsql security definer set search_path=''
as $$
declare v_request public.anime_hub_beta_review_requests%rowtype; v_days integer;
begin
 if not coalesce(private.anime_hub_feedback_is_owner(),false) then raise exception 'Owner access required'; end if;
 select * into v_request from public.anime_hub_beta_review_requests where id=p_request_id for update;
 if not found or v_request.status<>'pending' then raise exception 'Pending review request not found'; end if;
 select count(*)::integer into v_days from (select distinct (created_at at time zone 'UTC')::date
 from public.anime_hub_activity where user_id=v_request.user_id and event_type in ('anime_added','anime_updated','anime_removed')) d;
 if (v_request.tier='gold' and v_days<35) or (v_request.tier='platinum' and v_days<50) then raise exception 'Active-day eligibility is no longer met'; end if;
 update public.anime_hub_beta_review_requests set status=case when p_approve then 'approved' else 'rejected' end,reviewed_at=now(),reviewed_by=auth.uid(),review_note=nullif(trim(coalesce(p_review_note,'')),'') where id=p_request_id;
 if p_approve then
  insert into public.anime_hub_beta_awards(user_id,tier,awarded_by,award_note) values(v_request.user_id,v_request.tier,auth.uid(),nullif(trim(coalesce(p_review_note,'')),''))
  on conflict(user_id,tier) do nothing;
  insert into public.anime_hub_beta_award_audit(user_id,tier,action,actor_id,note) values(v_request.user_id,v_request.tier,'awarded',auth.uid(),p_review_note);
 else
  insert into public.anime_hub_beta_award_audit(user_id,tier,action,actor_id,note) values(v_request.user_id,v_request.tier,'rejected',auth.uid(),p_review_note);
 end if;
end; $$;

revoke all on function public.anime_hub_beta_progress() from public,anon;
revoke all on function public.anime_hub_beta_submit_review(text,text) from public,anon;
revoke all on function public.anime_hub_owner_beta_overview() from public,anon,authenticated;
revoke all on function public.anime_hub_owner_beta_review(uuid,boolean,text) from public,anon,authenticated;
grant execute on function public.anime_hub_beta_progress() to authenticated;
grant execute on function public.anime_hub_beta_submit_review(text,text) to authenticated;
grant execute on function public.anime_hub_owner_beta_overview() to authenticated;
grant execute on function public.anime_hub_owner_beta_review(uuid,boolean,text) to authenticated;


-- Bronze and Silver are automatic once their active-day thresholds are met.
create or replace function public.anime_hub_beta_progress()
returns jsonb language plpgsql volatile security definer set search_path=''
as $$
declare v_uid uuid:=auth.uid(); v_days integer; v_awards jsonb;
begin
 if v_uid is null then raise exception 'Sign in required'; end if;
 select count(*)::integer into v_days from (
  select distinct (created_at at time zone 'UTC')::date
  from public.anime_hub_activity
  where user_id=v_uid and event_type in ('anime_added','anime_updated','anime_removed')
 ) d;
 if v_days>=7 then
  insert into public.anime_hub_beta_awards(user_id,tier,awarded_by,award_note)
  values(v_uid,'bronze',null,'Automatically awarded after 7 meaningful active days')
  on conflict(user_id,tier) do nothing;
 end if;
 if v_days>=21 then
  insert into public.anime_hub_beta_awards(user_id,tier,awarded_by,award_note)
  values(v_uid,'silver',null,'Automatically awarded after 21 meaningful active days')
  on conflict(user_id,tier) do nothing;
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('tier',tier,'awarded_at',awarded_at,'award_note',award_note) order by case tier when 'bronze' then 1 when 'silver' then 2 when 'gold' then 3 else 4 end),'[]'::jsonb)
 into v_awards from public.anime_hub_beta_awards where user_id=v_uid;
 return jsonb_build_object('active_days',v_days,'next_tier',
  case when v_days<7 then 'bronze' when v_days<21 then 'silver' when v_days<35 then 'gold' when v_days<50 then 'platinum' else null end,
  'awards',v_awards,
  'requests',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'tier',tier,'status',status,'submitted_at',submitted_at,'review_note',review_note) order by submitted_at desc),'[]'::jsonb) from public.anime_hub_beta_review_requests where user_id=v_uid));
end; $$;


-- Prevent duplicate pending requests even if two submissions arrive concurrently.
create unique index if not exists anime_hub_beta_one_pending_request
on public.anime_hub_beta_review_requests(user_id,tier) where status='pending';

-- Award Bronze/Silver as soon as a meaningful activity event crosses the threshold.
create or replace function public.anime_hub_beta_award_activity_tiers()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_days integer;
begin
 if new.event_type not in ('anime_added','anime_updated','anime_removed') then return new; end if;
 select count(*)::integer into v_days from (
  select distinct (created_at at time zone 'UTC')::date
  from public.anime_hub_activity
  where user_id=new.user_id and event_type in ('anime_added','anime_updated','anime_removed')
 ) d;
 if v_days>=7 then
  insert into public.anime_hub_beta_awards(user_id,tier,award_note)
  values(new.user_id,'bronze','Automatically awarded after 7 meaningful active days')
  on conflict(user_id,tier) do nothing;
  if found then insert into public.anime_hub_beta_award_audit(user_id,tier,action,note)
   values(new.user_id,'bronze','awarded','Automatic active-day threshold'); end if;
 end if;
 if v_days>=21 then
  insert into public.anime_hub_beta_awards(user_id,tier,award_note)
  values(new.user_id,'silver','Automatically awarded after 21 meaningful active days')
  on conflict(user_id,tier) do nothing;
  if found then insert into public.anime_hub_beta_award_audit(user_id,tier,action,note)
   values(new.user_id,'silver','awarded','Automatic active-day threshold'); end if;
 end if;
 return new;
end; $$;
drop trigger if exists anime_hub_beta_award_activity_tiers on public.anime_hub_activity;
create trigger anime_hub_beta_award_activity_tiers
after insert on public.anime_hub_activity
for each row execute function public.anime_hub_beta_award_activity_tiers();


-- Keep the automatic award audit complete when a member's first progress read
-- materialises a threshold already reached before this migration was installed.
create or replace function public.anime_hub_beta_progress()
returns jsonb language plpgsql volatile security definer set search_path=''
as $$
declare v_uid uuid:=auth.uid(); v_days integer; v_awards jsonb;
begin
 if v_uid is null then raise exception 'Sign in required'; end if;
 select count(*)::integer into v_days from (
  select distinct (created_at at time zone 'UTC')::date from public.anime_hub_activity
  where user_id=v_uid and event_type in ('anime_added','anime_updated','anime_removed')
 ) d;
 if v_days>=7 then
  insert into public.anime_hub_beta_awards(user_id,tier,award_note)
  values(v_uid,'bronze','Automatically awarded after 7 meaningful active days')
  on conflict(user_id,tier) do nothing;
  if found then insert into public.anime_hub_beta_award_audit(user_id,tier,action,actor_id,note)
   values(v_uid,'bronze','awarded',v_uid,'Automatic active-day threshold'); end if;
 end if;
 if v_days>=21 then
  insert into public.anime_hub_beta_awards(user_id,tier,award_note)
  values(v_uid,'silver','Automatically awarded after 21 meaningful active days')
  on conflict(user_id,tier) do nothing;
  if found then insert into public.anime_hub_beta_award_audit(user_id,tier,action,actor_id,note)
   values(v_uid,'silver','awarded',v_uid,'Automatic active-day threshold'); end if;
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('tier',tier,'awarded_at',awarded_at,'award_note',award_note) order by case tier when 'bronze' then 1 when 'silver' then 2 when 'gold' then 3 else 4 end),'[]'::jsonb)
 into v_awards from public.anime_hub_beta_awards where user_id=v_uid;
 return jsonb_build_object('active_days',v_days,'awards',v_awards,
 'requests',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'tier',tier,'status',status,'submitted_at',submitted_at,'review_note',review_note) order by submitted_at desc),'[]'::jsonb) from public.anime_hub_beta_review_requests where user_id=v_uid));
end; $$;
revoke all on function public.anime_hub_beta_award_activity_tiers() from public,anon,authenticated;


-- The beta clock begins when this migration is installed, not from historical
-- collection activity. This prevents lifetime use before beta being counted.
create table if not exists public.anime_hub_beta_settings (
 id boolean primary key default true check (id),
 starts_at timestamptz not null default now()
);
insert into public.anime_hub_beta_settings(id) values(true) on conflict(id) do nothing;
alter table public.anime_hub_beta_settings enable row level security;
revoke all on public.anime_hub_beta_settings from anon,authenticated;

create or replace function public.anime_hub_beta_progress()
returns jsonb language plpgsql volatile security definer set search_path=''
as $$
declare v_uid uuid:=auth.uid(); v_days integer; v_awards jsonb; v_start timestamptz;
begin
 if v_uid is null then raise exception 'Sign in required'; end if;
 select starts_at into v_start from public.anime_hub_beta_settings where id=true;
 select count(*)::integer into v_days from (
  select distinct (created_at at time zone 'UTC')::date from public.anime_hub_activity
  where user_id=v_uid and created_at>=v_start
    and event_type in ('anime_added','anime_updated','anime_removed')
 ) d;
 if v_days>=7 then
  insert into public.anime_hub_beta_awards(user_id,tier,award_note) values(v_uid,'bronze','Automatically awarded after 7 meaningful beta active days') on conflict(user_id,tier) do nothing;
  if found then insert into public.anime_hub_beta_award_audit(user_id,tier,action,actor_id,note) values(v_uid,'bronze','awarded',v_uid,'Automatic beta active-day threshold'); end if;
 end if;
 if v_days>=21 then
  insert into public.anime_hub_beta_awards(user_id,tier,award_note) values(v_uid,'silver','Automatically awarded after 21 meaningful beta active days') on conflict(user_id,tier) do nothing;
  if found then insert into public.anime_hub_beta_award_audit(user_id,tier,action,actor_id,note) values(v_uid,'silver','awarded',v_uid,'Automatic beta active-day threshold'); end if;
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('tier',tier,'awarded_at',awarded_at,'award_note',award_note) order by case tier when 'bronze' then 1 when 'silver' then 2 when 'gold' then 3 else 4 end),'[]'::jsonb) into v_awards from public.anime_hub_beta_awards where user_id=v_uid;
 return jsonb_build_object('active_days',v_days,'awards',v_awards,'requests',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'tier',tier,'status',status,'submitted_at',submitted_at,'review_note',review_note) order by submitted_at desc),'[]'::jsonb) from public.anime_hub_beta_review_requests where user_id=v_uid));
end; $$;

create or replace function public.anime_hub_beta_submit_review(p_tier text,p_contribution_note text)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_uid uuid:=auth.uid(); v_days integer; v_id uuid; v_start timestamptz;
begin
 if v_uid is null then raise exception 'Sign in required'; end if;
 if p_tier not in ('gold','platinum') then raise exception 'Only Gold and Platinum require Owner review'; end if;
 if length(trim(coalesce(p_contribution_note,'')))<20 or length(p_contribution_note)>2000 then raise exception 'Please describe your contribution in 20 to 2000 characters'; end if;
 select starts_at into v_start from public.anime_hub_beta_settings where id=true;
 select count(*)::integer into v_days from (select distinct (created_at at time zone 'UTC')::date from public.anime_hub_activity where user_id=v_uid and created_at>=v_start and event_type in ('anime_added','anime_updated','anime_removed')) d;
 if (p_tier='gold' and v_days<35) or (p_tier='platinum' and v_days<50) then raise exception 'You have not reached the active-day requirement for this tier'; end if;
 if exists(select 1 from public.anime_hub_beta_awards where user_id=v_uid and tier=p_tier) then raise exception 'This badge has already been awarded'; end if;
 if exists(select 1 from public.anime_hub_beta_review_requests where user_id=v_uid and tier=p_tier and status='pending') then raise exception 'A review request is already pending'; end if;
 insert into public.anime_hub_beta_review_requests(user_id,tier,contribution_note) values(v_uid,p_tier,trim(p_contribution_note)) returning id into v_id; return v_id;
end; $$;

create or replace function public.anime_hub_beta_award_activity_tiers()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_days integer; v_start timestamptz;
begin
 if new.event_type not in ('anime_added','anime_updated','anime_removed') then return new; end if;
 select starts_at into v_start from public.anime_hub_beta_settings where id=true;
 if new.created_at<v_start then return new; end if;
 select count(*)::integer into v_days from (select distinct (created_at at time zone 'UTC')::date from public.anime_hub_activity where user_id=new.user_id and created_at>=v_start and event_type in ('anime_added','anime_updated','anime_removed')) d;
 if v_days>=7 then
  insert into public.anime_hub_beta_awards(user_id,tier,award_note) values(new.user_id,'bronze','Automatically awarded after 7 meaningful beta active days') on conflict(user_id,tier) do nothing;
  if found then insert into public.anime_hub_beta_award_audit(user_id,tier,action,note) values(new.user_id,'bronze','awarded','Automatic beta active-day threshold'); end if;
 end if;
 if v_days>=21 then
  insert into public.anime_hub_beta_awards(user_id,tier,award_note) values(new.user_id,'silver','Automatically awarded after 21 meaningful beta active days') on conflict(user_id,tier) do nothing;
  if found then insert into public.anime_hub_beta_award_audit(user_id,tier,action,note) values(new.user_id,'silver','awarded','Automatic beta active-day threshold'); end if;
 end if;
 return new;
end; $$;

create or replace function public.anime_hub_owner_beta_overview()
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare v_result jsonb; v_start timestamptz;
begin
 if not coalesce(private.anime_hub_feedback_is_owner(),false) then raise exception 'Owner access required'; end if;
 select starts_at into v_start from public.anime_hub_beta_settings where id=true;
 select jsonb_build_object(
  'beta_started_at',v_start,
  'members',coalesce((select jsonb_agg(jsonb_build_object('user_id',p.id,'username',p.username,'display_name',p.display_name,'active_days',d.active_days,'awards',(select coalesce(jsonb_agg(a.tier),'[]'::jsonb) from public.anime_hub_beta_awards a where a.user_id=p.id)) order by d.active_days desc,p.username)
   from public.profiles p left join lateral (select count(*)::integer active_days from (select distinct (x.created_at at time zone 'UTC')::date from public.anime_hub_activity x where x.user_id=p.id and x.created_at>=v_start and x.event_type in ('anime_added','anime_updated','anime_removed')) days) d on true),'[]'::jsonb),
  'requests',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'user_id',r.user_id,'username',p.username,'display_name',p.display_name,'tier',r.tier,'contribution_note',r.contribution_note,'status',r.status,'submitted_at',r.submitted_at) order by r.submitted_at) from public.anime_hub_beta_review_requests r join public.profiles p on p.id=r.user_id where r.status='pending'),'[]'::jsonb),
  'award_history',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'user_id',a.user_id,'username',p.username,'tier',a.tier,'awarded_at',a.awarded_at,'award_note',a.award_note) order by a.awarded_at desc) from public.anime_hub_beta_awards a join public.profiles p on p.id=a.user_id),'[]'::jsonb)
 ) into v_result; return v_result;
end; $$;

create or replace function public.anime_hub_owner_beta_review(p_request_id uuid,p_approve boolean,p_review_note text default null)
returns void language plpgsql security definer set search_path=''
as $$
declare v_request public.anime_hub_beta_review_requests%rowtype; v_days integer; v_start timestamptz;
begin
 if not coalesce(private.anime_hub_feedback_is_owner(),false) then raise exception 'Owner access required'; end if;
 select * into v_request from public.anime_hub_beta_review_requests where id=p_request_id for update;
 if not found or v_request.status<>'pending' then raise exception 'Pending review request not found'; end if;
 select starts_at into v_start from public.anime_hub_beta_settings where id=true;
 select count(*)::integer into v_days from (select distinct (created_at at time zone 'UTC')::date from public.anime_hub_activity where user_id=v_request.user_id and created_at>=v_start and event_type in ('anime_added','anime_updated','anime_removed')) d;
 if (v_request.tier='gold' and v_days<35) or (v_request.tier='platinum' and v_days<50) then raise exception 'Active-day eligibility is no longer met'; end if;
 update public.anime_hub_beta_review_requests set status=case when p_approve then 'approved' else 'rejected' end,reviewed_at=now(),reviewed_by=auth.uid(),review_note=nullif(trim(coalesce(p_review_note,'')),'') where id=p_request_id;
 if p_approve then
  insert into public.anime_hub_beta_awards(user_id,tier,awarded_by,award_note) values(v_request.user_id,v_request.tier,auth.uid(),nullif(trim(coalesce(p_review_note,'')),'')) on conflict(user_id,tier) do nothing;
  insert into public.anime_hub_beta_award_audit(user_id,tier,action,actor_id,note) values(v_request.user_id,v_request.tier,'awarded',auth.uid(),p_review_note);
 else
  insert into public.anime_hub_beta_award_audit(user_id,tier,action,actor_id,note) values(v_request.user_id,v_request.tier,'rejected',auth.uid(),p_review_note);
 end if;
end; $$;


-- Public profile endpoint exposes only permanent beta tier names, never notes,
-- review submissions, private activity totals or Owner audit information.
create or replace function public.get_public_anime_beta_awards(p_username text)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare v_uid uuid; v_awards jsonb;
begin
 select id into v_uid from public.profiles
 where lower(username)=lower(trim(p_username)) and is_public=true limit 1;
 if v_uid is null then return '[]'::jsonb; end if;
 select coalesce(jsonb_agg(jsonb_build_object('tier',tier) order by case tier when 'bronze' then 1 when 'silver' then 2 when 'gold' then 3 else 4 end),'[]'::jsonb)
 into v_awards from public.anime_hub_beta_awards where user_id=v_uid;
 return v_awards;
end; $$;
revoke all on function public.get_public_anime_beta_awards(text) from public;
grant execute on function public.get_public_anime_beta_awards(text) to anon,authenticated;
