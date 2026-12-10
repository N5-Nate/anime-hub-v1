-- Member Feedback & Ideas Hub.
-- Additive tables with row-level security; no existing roles or collections are modified.

create table public.anime_hub_feedback_posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 5 and 120),
  body text not null check (char_length(btrim(body)) between 20 and 5000),
  category text not null check (category in ('feature','bug','community','other')),
  visibility text not null default 'public' check (visibility in ('public','private')),
  assigned_role text not null check (assigned_role in ('admin','developer','moderator')),
  status text not null default 'new' check (status in ('new','under_review','needs_information','awaiting_owner','approved','in_development','completed','declined','deferred')),
  owner_decision_by uuid references auth.users(id) on delete set null,
  owner_decision_at timestamptz,
  owner_decision_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.anime_hub_feedback_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.anime_hub_feedback_posts(id) on delete cascade,
  author_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 2 and 2000),
  is_internal boolean not null default false,
  created_at timestamptz not null default now()
);
create table public.anime_hub_feedback_votes (
  post_id uuid not null references public.anime_hub_feedback_posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id,user_id)
);
create table public.anime_hub_feedback_events (
  id bigint generated always as identity primary key,
  post_id uuid not null references public.anime_hub_feedback_posts(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  event_type text not null check (event_type in ('submitted','status_changed','routed','commented')),
  from_status text,
  to_status text,
  note text,
  created_at timestamptz not null default now()
);
create index feedback_posts_created_idx on public.anime_hub_feedback_posts(created_at desc);
create index feedback_posts_status_role_idx on public.anime_hub_feedback_posts(assigned_role,status,updated_at desc);
create index feedback_posts_author_idx on public.anime_hub_feedback_posts(author_id,created_at desc);
create index feedback_comments_post_idx on public.anime_hub_feedback_comments(post_id,created_at);
create index feedback_events_post_idx on public.anime_hub_feedback_events(post_id,created_at);
create index feedback_votes_user_idx on public.anime_hub_feedback_votes(user_id);

alter table public.anime_hub_feedback_posts enable row level security;
alter table public.anime_hub_feedback_comments enable row level security;
alter table public.anime_hub_feedback_votes enable row level security;
alter table public.anime_hub_feedback_events enable row level security;

create function public.anime_hub_feedback_is_owner()
returns boolean language sql stable security definer set search_path=''
as $$
 select exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role='owner');
$$;
create function public.anime_hub_feedback_can_access_post(p_post_id uuid)
returns boolean language sql stable security definer set search_path=''
as $$
 select exists(
  select 1 from public.anime_hub_feedback_posts p
  left join public.user_roles ur on ur.user_id=(select auth.uid())
  where p.id=p_post_id and (p.visibility='public' or p.author_id=(select auth.uid()) or ur.role='owner' or ur.role=p.assigned_role)
 );
$$;
create function public.anime_hub_feedback_can_manage_post(p_post_id uuid)
returns boolean language sql stable security definer set search_path=''
as $$
 select exists(
  select 1 from public.anime_hub_feedback_posts p
  left join public.user_roles ur on ur.user_id=(select auth.uid())
  where p.id=p_post_id and (ur.role='owner' or ur.role=p.assigned_role)
 );
$$;
revoke all on function public.anime_hub_feedback_is_owner() from public,anon;
revoke all on function public.anime_hub_feedback_can_access_post(uuid) from public,anon;
revoke all on function public.anime_hub_feedback_can_manage_post(uuid) from public,anon;
grant execute on function public.anime_hub_feedback_is_owner() to authenticated;
grant execute on function public.anime_hub_feedback_can_access_post(uuid) to authenticated;
grant execute on function public.anime_hub_feedback_can_manage_post(uuid) to authenticated;

create function public.anime_hub_feedback_prepare_post()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
 if new.author_id is distinct from (select auth.uid()) then raise exception 'You can only submit feedback as yourself'; end if;
 if not public.anime_hub_account_is_active() then raise exception 'Your account is not currently active'; end if;
 new.assigned_role:=case new.category when 'bug' then 'developer' when 'community' then 'moderator' else 'admin' end;
 new.status:='new'; new.owner_decision_by:=null; new.owner_decision_at:=null; new.owner_decision_note:=null; new.updated_at:=now();
 return new;
end;
$$;
create function public.anime_hub_feedback_log_submission()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
 insert into public.anime_hub_feedback_events(post_id,actor_id,event_type,to_status) values(new.id,new.author_id,'submitted',new.status);
 return new;
end;
$$;
create trigger anime_hub_feedback_prepare_post before insert on public.anime_hub_feedback_posts for each row execute function public.anime_hub_feedback_prepare_post();
create trigger anime_hub_feedback_log_submission after insert on public.anime_hub_feedback_posts for each row execute function public.anime_hub_feedback_log_submission();

create function public.anime_hub_feedback_update_status(p_post_id uuid,p_status text,p_note text default null)
returns void language plpgsql security definer set search_path=''
as $$
declare v_role text; v_old_status text; v_assigned_role text; v_is_owner boolean;
begin
 if (select auth.uid()) is null then raise exception 'Sign-in required'; end if;
 if p_status not in ('under_review','needs_information','awaiting_owner','approved','in_development','completed','declined','deferred') then raise exception 'Invalid feedback status'; end if;
 select ur.role into v_role from public.user_roles ur where ur.user_id=(select auth.uid());
 v_is_owner:=coalesce(v_role='owner',false);
 select p.status,p.assigned_role into v_old_status,v_assigned_role from public.anime_hub_feedback_posts p where p.id=p_post_id for update;
 if not found then raise exception 'Feedback item not found'; end if;
 if not v_is_owner and v_role is distinct from v_assigned_role then raise exception 'You are not authorised to manage this feedback item'; end if;
 if not v_is_owner and p_status not in ('under_review','needs_information','awaiting_owner') then raise exception 'Only the Owner can make final decisions'; end if;
 update public.anime_hub_feedback_posts set status=p_status,updated_at=now(),
  owner_decision_by=case when v_is_owner then (select auth.uid()) else owner_decision_by end,
  owner_decision_at=case when v_is_owner then now() else owner_decision_at end,
  owner_decision_note=case when v_is_owner then nullif(left(coalesce(p_note,''),1000),'') else owner_decision_note end
 where id=p_post_id;
 insert into public.anime_hub_feedback_events(post_id,actor_id,event_type,from_status,to_status,note)
 values(p_post_id,(select auth.uid()),'status_changed',v_old_status,p_status,case when v_is_owner then nullif(left(coalesce(p_note,''),1000),'') else null end);
end;
$$;
create function public.anime_hub_feedback_route_post(p_post_id uuid,p_role text,p_note text default null)
returns void language plpgsql security definer set search_path=''
as $$
begin
 if not public.anime_hub_feedback_is_owner() then raise exception 'Only the Owner can change feedback routing'; end if;
 if p_role not in ('admin','developer','moderator') then raise exception 'Invalid staff role'; end if;
 update public.anime_hub_feedback_posts set assigned_role=p_role,updated_at=now() where id=p_post_id;
 if not found then raise exception 'Feedback item not found'; end if;
 insert into public.anime_hub_feedback_events(post_id,actor_id,event_type,note)
 values(p_post_id,(select auth.uid()),'routed',left('Routed to '||p_role||case when nullif(p_note,'') is null then '' else ': '||p_note end,1000));
end;
$$;
revoke all on function public.anime_hub_feedback_update_status(uuid,text,text) from public,anon;
revoke all on function public.anime_hub_feedback_route_post(uuid,text,text) from public,anon;
grant execute on function public.anime_hub_feedback_update_status(uuid,text,text) to authenticated;
grant execute on function public.anime_hub_feedback_route_post(uuid,text,text) to authenticated;

create policy "Members read visible feedback posts" on public.anime_hub_feedback_posts for select to authenticated using(public.anime_hub_feedback_can_access_post(id));
create policy "Active members submit feedback" on public.anime_hub_feedback_posts for insert to authenticated with check(author_id=(select auth.uid()) and public.anime_hub_account_is_active() and status='new' and owner_decision_by is null and owner_decision_at is null);
create policy "Authors delete new feedback" on public.anime_hub_feedback_posts for delete to authenticated using(author_id=(select auth.uid()) and status='new');
create policy "Members read visible feedback comments" on public.anime_hub_feedback_comments for select to authenticated using(public.anime_hub_feedback_can_access_post(post_id) and (not is_internal or public.anime_hub_feedback_can_manage_post(post_id)));
create policy "Members add feedback comments" on public.anime_hub_feedback_comments for insert to authenticated with check(author_id=(select auth.uid()) and public.anime_hub_account_is_active() and public.anime_hub_feedback_can_access_post(post_id) and ((is_internal=false) or public.anime_hub_feedback_can_manage_post(post_id)));
create policy "Members read feedback votes" on public.anime_hub_feedback_votes for select to authenticated using(public.anime_hub_feedback_can_access_post(post_id));
create policy "Members vote on public feedback" on public.anime_hub_feedback_votes for insert to authenticated with check(user_id=(select auth.uid()) and public.anime_hub_feedback_can_access_post(post_id) and exists(select 1 from public.anime_hub_feedback_posts p where p.id=post_id and p.visibility='public'));
create policy "Members remove own feedback vote" on public.anime_hub_feedback_votes for delete to authenticated using(user_id=(select auth.uid()));
create policy "Members read feedback timeline" on public.anime_hub_feedback_events for select to authenticated using(public.anime_hub_feedback_can_access_post(post_id));

grant select,insert,delete on public.anime_hub_feedback_posts to authenticated;
grant select,insert on public.anime_hub_feedback_comments to authenticated;
grant select,insert,delete on public.anime_hub_feedback_votes to authenticated;
grant select on public.anime_hub_feedback_events to authenticated;
