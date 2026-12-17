begin;

-- consume_ai_quiz_quota records exactly one event on success.
create function public.reserve_quiz_request()
returns bigint language plpgsql security definer set search_path = '' as $$
begin
  if not public.consume_ai_quiz_quota() then return null; end if;
  return currval(pg_get_serial_sequence('public.ai_quiz_request_log','id'));
end;
$$;
revoke all on function public.reserve_quiz_request() from public, anon;
grant execute on function public.reserve_quiz_request() to authenticated;

-- Only the Edge Function can reverse its own failed request, once.
create function public.refund_quiz_request(request_id bigint, account_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare charged_day date;
begin
  delete from public.ai_quiz_request_log
    where id = request_id and user_id = account_id
    returning (requested_at at time zone 'UTC')::date into charged_day;
  if not found then return; end if;
  update public.ai_quiz_usage set requests = requests - 1
    where user_id = account_id and usage_day = charged_day and requests > 0;
  update public.ai_quiz_daily_usage set requests = requests - 1
    where usage_day = charged_day and requests > 0;
end;
$$;
revoke all on function public.refund_quiz_request(bigint, uuid) from public, anon, authenticated;
grant execute on function public.refund_quiz_request(bigint, uuid) to service_role;
do $$
begin
  if to_regprocedure('public.refund_ai_quiz_quota()') is not null then
    revoke execute on function public.refund_ai_quiz_quota() from public, anon, authenticated;
  end if;
end;
$$;
commit;
