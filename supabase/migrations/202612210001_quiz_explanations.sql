-- Server-only cache. A lease prevents concurrent students generating the same explanation.
create table if not exists public.quiz_ai_explanations (
  fingerprint text primary key,
  explanation text,
  lease uuid,
  lease_until timestamptz
);
create table if not exists public.quiz_explanation_usage (
  user_id uuid references auth.users(id) on delete cascade,
  day date,
  requests integer not null,
  primary key (user_id, day)
);
alter table public.quiz_ai_explanations enable row level security;
alter table public.quiz_explanation_usage enable row level security;
revoke all on public.quiz_ai_explanations, public.quiz_explanation_usage from public, anon, authenticated;
grant select, insert, update, delete on public.quiz_ai_explanations, public.quiz_explanation_usage to service_role;

create or replace function public.reserve_quiz_explanation(p_user uuid, p_hash text, p_lease uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  entry public.quiz_ai_explanations%rowtype;
begin
  insert into public.quiz_ai_explanations(fingerprint) values (p_hash) on conflict do nothing;
  select * into entry from public.quiz_ai_explanations where fingerprint=p_hash for update;
  if entry.explanation is not null then
    return jsonb_build_object('explanation',entry.explanation);
  end if;
  if entry.lease_until > now() then return '{"busy":true}'::jsonb; end if;
  insert into public.quiz_explanation_usage as usage (user_id,day,requests)
    values (p_user,(now() at time zone 'UTC')::date,1)
    on conflict (user_id,day) do update set requests=usage.requests+1
    where usage.requests<30;
  if not found then return '{"limited":true}'::jsonb; end if;
  update public.quiz_ai_explanations set lease=p_lease,lease_until=now()+interval '60 seconds'
    where fingerprint=p_hash;
  return '{"reserved":true}'::jsonb;
end $$;
revoke execute on function public.reserve_quiz_explanation(uuid,text,uuid) from public, anon, authenticated;
grant execute on function public.reserve_quiz_explanation(uuid,text,uuid) to service_role;
