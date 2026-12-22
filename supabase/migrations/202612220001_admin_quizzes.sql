begin;
-- Expose only published quizzes to moderators. Keep the original uploader and scope.
create table if not exists public.quiz_moderation_events (
  actor uuid not null, quiz_id text not null, item_id text,
  changed_at timestamptz not null default now()
);
alter table public.quiz_moderation_events enable row level security;
revoke all on public.quiz_moderation_events from public, anon, authenticated;

create or replace function public.admin_quiz_catalog(
  p_search text default '', p_offset integer default 0
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists(select from public.quiz_admins where user_id=auth.uid()) then
    raise exception 'Chỉ quản trị viên được xem người đăng' using errcode='42501';
  end if;
  return coalesce((select jsonb_agg(to_jsonb(r)) from (
    select q.id,q.title,q.description,q.class_code,q.subject,q.question_count,
           q.created_at,q.owner_id,p.display_name,p.class_name,q.xmin::text as version
    from public.quizzes q left join public.profiles p on p.id=q.owner_id
    where q.visibility='public' and q.status='published'
      and case when left(p_search,3)='id:' then q.id::text=substr(p_search,4)
        else concat_ws(' ',q.title,q.class_code,p.display_name,p.class_name,q.owner_id::text) ilike '%'||left(trim(p_search),120)||'%' end
    order by q.created_at desc,q.id limit 21 offset greatest(0,p_offset)
  ) r),'[]'::jsonb);
end $$;

create or replace function public.admin_quiz_editor(
  p_quiz uuid, p_offset integer default 0, p_item text default null,
  p_change jsonb default null, p_version text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  quiz public.quizzes%rowtype;
  question public.quiz_questions%rowtype;
  vocab public.vocabulary%rowtype;
  word_key public.vocabulary.id%type;
  question_key public.quiz_questions.id%type;
  version_now text;
  items jsonb;
  opt jsonb;
  answers jsonb;
  revised jsonb;
begin
  if not exists(select from public.quiz_admins where user_id=auth.uid()) then
    raise exception 'Chỉ quản trị viên được sửa quiz' using errcode='42501';
  end if;
  select * into quiz from public.quizzes where id=p_quiz and visibility='public'
    and status='published' for update;
  if not found then raise exception 'Quiz không còn công khai'; end if;
  if p_change is null then
    if quiz.subject='english' then
      select jsonb_agg(to_jsonb(r)) into items from (
        select v.id,v.english,v.vietnamese,v.example,v.xmin::text as version
        from public.vocabulary v where v.quiz_id=p_quiz order by v.id
        limit 21 offset greatest(0,p_offset)
      ) r;
    else
      select jsonb_agg(to_jsonb(r)) into items from (
        select a.id,a.prompt,a.question_type,a.options,a.correct_answers,a.image_data,a.xmin::text as version
        from public.quiz_questions a where a.quiz_id=p_quiz order by a.sort_order,a.id
        limit 21 offset greatest(0,p_offset)
      ) r;
    end if;
    return coalesce(items,'[]'::jsonb);
  end if;

  if p_item is null then
    select xmin::text into version_now from public.quizzes where id=p_quiz;
    if version_now is distinct from p_version then raise exception 'Quiz đã thay đổi. Hãy tải lại.'; end if;
    if coalesce(length(trim(p_change->>'title')),0) not between 1 and 150
      or length(coalesce(p_change->>'description',''))>2000 then raise exception 'Tên hoặc mô tả không hợp lệ'; end if;
    update public.quizzes set title=trim(p_change->>'title'), description=coalesce(p_change->>'description','')
      where id=p_quiz returning xmin::text into version_now;
  elsif quiz.subject='english' then
    word_key := p_item;
    select * into vocab from public.vocabulary where id=word_key and quiz_id=p_quiz for update;
    if not found then raise exception 'Không tìm thấy từ vựng'; end if;
    select xmin::text into version_now from public.vocabulary where id=word_key;
    if version_now is distinct from p_version then raise exception 'Từ vựng đã thay đổi. Hãy tải lại.'; end if;
    if coalesce(length(trim(p_change->>'english')),0) not between 1 and 500
      or coalesce(length(trim(p_change->>'vietnamese')),0) not between 1 and 1500
      or length(coalesce(p_change->>'example',''))>3000
      or (to_jsonb(quiz.question_types) ? 'cloze' and coalesce(trim(p_change->>'example'),'')='')
      then raise exception 'Kiểm tra lại từ, nghĩa và ví dụ'; end if;
    update public.vocabulary set english=trim(p_change->>'english'),vietnamese=trim(p_change->>'vietnamese'),
      example=coalesce(p_change->>'example','') where id=word_key and quiz_id=p_quiz returning xmin::text into version_now;
  else
    question_key := p_item;
    select * into question from public.quiz_questions where id=question_key and quiz_id=p_quiz for update;
    if not found then raise exception 'Không tìm thấy câu hỏi'; end if;
    select xmin::text into version_now from public.quiz_questions where id=question_key;
    if version_now is distinct from p_version then raise exception 'Câu hỏi đã thay đổi. Hãy tải lại.'; end if;
    answers := p_change->'correct_answers';
    opt := p_change->'options';
    if coalesce(length(trim(p_change->>'prompt')),0) not between 1 and 20000 or
       jsonb_typeof(opt) is distinct from 'array' or jsonb_typeof(answers) is distinct from 'array'
       or jsonb_array_length(opt)<>4 or jsonb_array_length(to_jsonb(question.options))<>4
       then raise exception 'Thiếu nội dung hoặc phương án'; end if;
    if question.question_type='multiple_choice' then
      if jsonb_array_length(answers)<>1 or coalesce(answers->>0,'') not in ('A','B','C','D')
        then raise exception 'Chọn một đáp án đúng'; end if;
    elsif question.question_type='true_false' then
      if jsonb_array_length(answers)<>4 or exists(select from jsonb_array_elements(answers) a(v)
        where v not in ('"true"'::jsonb,'"false"'::jsonb)) then raise exception 'Kiểm tra bốn ý đúng sai'; end if;
    else raise exception 'Chưa hỗ trợ dạng câu này'; end if;
    revised := '[]'::jsonb;
    for i in 0..3 loop
      if coalesce(length(trim(opt->i->>'text')),0) not between 1 and 10000 then raise exception 'Thiếu phương án'; end if;
      revised := revised || jsonb_build_array(to_jsonb(question.options)->i || jsonb_build_object(
        'text',trim(opt->i->>'text'), 'correct', case when question.question_type='true_false'
        then answers->>i='true' else answers->>0=to_jsonb(question.options)->i->>'key' end));
    end loop;
    question := jsonb_populate_record(question,jsonb_build_object('options',revised,'correct_answers',answers));
    update public.quiz_questions set prompt=trim(p_change->>'prompt'),options=question.options,
      correct_answers=question.correct_answers where id=question_key and quiz_id=p_quiz returning xmin::text into version_now;
  end if;
  insert into public.quiz_moderation_events(actor,quiz_id,item_id) values(auth.uid(),p_quiz::text,p_item::text);
  return jsonb_build_object('version',version_now);
end $$;
revoke all on function public.admin_quiz_catalog(text,integer) from public, anon;
revoke all on function public.admin_quiz_editor(uuid,integer,text,jsonb,text) from public, anon;
grant execute on function public.admin_quiz_catalog(text,integer) to authenticated;
grant execute on function public.admin_quiz_editor(uuid,integer,text,jsonb,text) to authenticated;
create table if not exists public.quiz_word_colors (
  subject text not null, color text not null, approved_by uuid not null, primary key(subject,color)
);
alter table public.quiz_word_colors enable row level security;
revoke all on public.quiz_word_colors from public,anon,authenticated;
create or replace function public.quiz_marker_templates(p_subject text,p_color text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if p_color is not null then
    if not exists(select from public.quiz_admins where user_id=auth.uid()) then
      raise exception 'Chỉ quản trị viên được duyệt mẫu' using errcode='42501';
    end if;
    if p_color !~ '^[0-9A-F]{6}$' or p_color in ('000000','FFFFFF')
      or not exists(select from public.subjects where code=p_subject and is_active)
      then raise exception 'Màu hoặc môn không hợp lệ'; end if;
    insert into public.quiz_word_colors values (p_subject,p_color,auth.uid()) on conflict do nothing;
  end if;
  return coalesce((select jsonb_agg(color order by color) from public.quiz_word_colors where subject=p_subject),'[]'::jsonb);
end $$;
revoke all on function public.quiz_marker_templates(text,text) from public,anon;
grant execute on function public.quiz_marker_templates(text,text) to authenticated;
notify pgrst, 'reload schema';
commit;
