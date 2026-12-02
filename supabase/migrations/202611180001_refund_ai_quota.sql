-- Hoàn lại một lượt khi Gemini lỗi hoặc không tạo được câu hỏi hợp lệ.
-- Chỉ trừ lại đúng bản ghi của người đang gọi, không cho âm.
create or replace function public.refund_ai_quiz_quota()
returns void language plpgsql security definer set search_path = public
as $$
declare today date := (now() at time zone 'UTC')::date;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  update public.ai_quiz_usage
     set requests = requests - 1
   where user_id = auth.uid() and usage_day = today and requests > 0;
  if found then
    update public.ai_quiz_daily_usage
       set requests = requests - 1
     where usage_day = today and requests > 0;
    delete from public.ai_quiz_request_log
     where id = (
       select id from public.ai_quiz_request_log
        where user_id = auth.uid()
        order by requested_at desc, id desc limit 1
     );
  end if;
end;
$$;
revoke all on function public.refund_ai_quiz_quota() from public, anon;
grant execute on function public.refund_ai_quiz_quota() to authenticated;
