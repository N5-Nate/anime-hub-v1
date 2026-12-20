\set ON_ERROR_STOP on
\i supabase/migrations/20261220202000_beta_recognition_system.sql
update public.anime_hub_beta_settings set starts_at=now()-interval '60 days' where id=true;
insert into public.anime_hub_activity(user_id,event_type,created_at) values
 ('00000000-0000-0000-0000-000000000001','anime_added',now()-interval '61 days'),
 ('00000000-0000-0000-0000-000000000001','sign_in',now()-interval '59 days');
insert into public.anime_hub_activity(user_id,event_type,created_at)
select '00000000-0000-0000-0000-000000000001','anime_added',
 (select starts_at from public.anime_hub_beta_settings where id=true)+make_interval(days=>n)
from generate_series(0,5) n;
insert into public.anime_hub_activity(user_id,event_type,created_at)
values ('00000000-0000-0000-0000-000000000001','anime_updated',
 (select starts_at from public.anime_hub_beta_settings where id=true)+interval '1 day');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
do $$ declare v jsonb; begin
 v:=public.anime_hub_beta_progress();
 if (v->>'active_days')::int<>6 then raise exception 'Expected 6 active days, got %',v->>'active_days'; end if;
 if jsonb_array_length(v->'awards')<>0 then raise exception 'Award issued before day 7'; end if;
end $$;
insert into public.anime_hub_activity(user_id,event_type,created_at)
values ('00000000-0000-0000-0000-000000000001','anime_added',
 (select starts_at from public.anime_hub_beta_settings where id=true)+interval '6 days');
do $$ begin
 if not exists(select 1 from public.anime_hub_beta_awards where user_id=auth.uid() and tier='bronze')
 then raise exception 'Bronze missing at 7 days'; end if;
end $$;
insert into public.anime_hub_activity(user_id,event_type,created_at)
select '00000000-0000-0000-0000-000000000001','anime_updated',
 (select starts_at from public.anime_hub_beta_settings where id=true)+make_interval(days=>n)
from generate_series(7,20) n;
do $$ begin
 if not exists(select 1 from public.anime_hub_beta_awards where user_id=auth.uid() and tier='silver')
 then raise exception 'Silver missing at 21 days'; end if;
end $$;
insert into public.anime_hub_activity(user_id,event_type,created_at)
select '00000000-0000-0000-0000-000000000001','anime_removed',
 (select starts_at from public.anime_hub_beta_settings where id=true)+make_interval(days=>n)
from generate_series(21,34) n;
do $$ declare v uuid; begin
 v:=public.anime_hub_beta_submit_review('gold','I tested the app and submitted detailed feedback on several issues.');
 if v is null then raise exception 'Gold request not created'; end if;
 if exists(select 1 from public.anime_hub_beta_awards where user_id=auth.uid() and tier='gold')
 then raise exception 'Gold awarded before Owner approval'; end if;
end $$;
do $$ begin
 begin
  perform public.anime_hub_owner_beta_overview();
  raise exception 'Non-owner unexpectedly accessed Owner overview';
 exception when others then
  if sqlerrm='Non-owner unexpectedly accessed Owner overview' then raise; end if;
  if sqlerrm not like '%Owner access required%' then raise; end if;
 end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
do $$ declare v_id uuid; begin
 select id into v_id from public.anime_hub_beta_review_requests
 where user_id='00000000-0000-0000-0000-000000000001' and tier='gold';
 perform public.anime_hub_owner_beta_review(v_id,true,'Approved after review.');
 if not exists(select 1 from public.anime_hub_beta_awards
 where user_id='00000000-0000-0000-0000-000000000001' and tier='gold')
 then raise exception 'Gold approval failed'; end if;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
insert into public.anime_hub_activity(user_id,event_type,created_at)
select '00000000-0000-0000-0000-000000000001','anime_added',
 (select starts_at from public.anime_hub_beta_settings where id=true)+make_interval(days=>n)
from generate_series(35,49) n;
do $$ declare v uuid; begin
 v:=public.anime_hub_beta_submit_review('platinum','I completed sustained testing and provided an exceptional set of reproducible reports.');
 if v is null then raise exception 'Platinum request not created'; end if;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
do $$ declare v_id uuid; v jsonb; begin
 v:=public.anime_hub_owner_beta_overview();
 if v->>'beta_started_at' is null then raise exception 'Owner overview omitted beta start'; end if;
 select id into v_id from public.anime_hub_beta_review_requests
 where user_id='00000000-0000-0000-0000-000000000001' and tier='platinum';
 perform public.anime_hub_owner_beta_review(v_id,true,'Approved after review.');
 if not exists(select 1 from public.anime_hub_beta_awards
 where user_id='00000000-0000-0000-0000-000000000001' and tier='platinum')
 then raise exception 'Platinum approval failed'; end if;
end $$;
select set_config('request.jwt.claim.sub','',false);
do $$ declare v jsonb; begin
 v:=public.get_public_anime_beta_awards('beta_tester');
 if jsonb_array_length(v)<>4 then raise exception 'Expected four public tier labels'; end if;
 if v::text like '%contribution%' or v::text like '%review_note%' then raise exception 'Public RPC leaked private review data'; end if;
end $$;
do $$ begin
 if has_table_privilege('anon','public.anime_hub_beta_awards','select') then raise exception 'anon has direct award access'; end if;
 if has_table_privilege('authenticated','public.anime_hub_beta_review_requests','select') then raise exception 'authenticated has direct request access'; end if;
 if not (select relrowsecurity from pg_class where oid='public.anime_hub_beta_awards'::regclass) then raise exception 'Award RLS disabled'; end if;
end $$;

\echo 'Checking public staff profile identity...'
\i supabase/migrations/20261220211500_public_staff_profile_identity.sql

do $ begin
 if public.get_public_anime_staff_role('beta_owner') <> 'owner' then
  raise exception 'Owner public profile did not receive Owner identity';
 end if;
 if public.get_public_anime_staff_role('beta_tester') is not null then
  raise exception 'Ordinary member received a staff identity';
 end if;
 if not has_function_privilege('anon','public.get_public_anime_staff_role(text)','EXECUTE') then
  raise exception 'Anonymous profile viewers cannot read public staff labels';
 end if;
end $;

insert into public.user_roles(user_id,role)
values ('00000000-0000-0000-0000-000000000001','admin');
do $ begin
 if public.get_public_anime_staff_role('beta_tester') <> 'admin' then
  raise exception 'Administrator profile label missing';
 end if;
end $;

delete from public.user_roles where user_id='00000000-0000-0000-0000-000000000001';
insert into public.user_roles(user_id,role)
values ('00000000-0000-0000-0000-000000000001','developer');
do $ begin
 if public.get_public_anime_staff_role('beta_tester') <> 'developer' then
  raise exception 'Developer profile label missing';
 end if;
end $;

delete from public.user_roles where user_id='00000000-0000-0000-0000-000000000001';
insert into public.user_roles(user_id,role)
values ('00000000-0000-0000-0000-000000000001','moderator');
do $ begin
 if public.get_public_anime_staff_role('beta_tester') <> 'moderator' then
  raise exception 'Moderator profile label missing';
 end if;
end $;

delete from public.user_roles where user_id='00000000-0000-0000-0000-000000000001';
do $ begin
 if public.get_public_anime_staff_role('beta_tester') is not null then
  raise exception 'Revoked staff role remained visible on public profile';
 end if;
end $;

update public.profiles set is_public=false where username='beta_owner';
do $ begin
 if public.get_public_anime_staff_role('beta_owner') is not null then
  raise exception 'Private profile leaked staff role identity';
 end if;
end $;

\echo 'Public staff identity and revocation tests passed.'

\echo 'Beta recognition migration and behaviour tests passed.'

\i supabase/migrations/20261220211500_public_staff_profile_identity.sql
insert into public.user_roles(user_id,role)
values ('00000000-0000-0000-0000-000000000001','developer');
do $$ begin
 if public.get_public_anime_staff_role('beta_owner') is distinct from 'owner' then
  raise exception 'Public Owner role label missing';
 end if;
 if public.get_public_anime_staff_role('beta_tester') is distinct from 'developer' then
  raise exception 'Public Developer role label missing';
 end if;
 update public.profiles set is_public=false where username='beta_tester';
 if public.get_public_anime_staff_role('beta_tester') is not null then
  raise exception 'Private profile staff role was exposed';
 end if;
 if has_function_privilege('anon','public.get_public_anime_staff_role(text)','execute') is not true then
  raise exception 'Public staff role RPC must be available to anon for public profiles';
 end if;
end $$;
\echo 'Public staff identity migration and privacy tests passed.'
