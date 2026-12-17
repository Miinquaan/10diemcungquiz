begin;

alter table public.quizzes add column difficulty text;
alter table public.quiz_questions add column topic text, add column explanation text;
-- Older attempts did not distinguish skipped answers.
alter table public.quiz_attempts add column skipped_count integer check (skipped_count >= 0);
alter table public.quiz_assignments add column show_ranking boolean not null default false;

-- Inherit the project's quiz key type.
create table public.question_reports as
  select id as quiz_id from public.quizzes with no data;
alter table public.question_reports
  alter column quiz_id set not null,
  add foreign key (quiz_id) references public.quizzes(id) on delete cascade,
  add column prompt text not null,
  add column reason text not null check (length(trim(reason)) between 1 and 500),
  add column created_at timestamptz not null default now();
create index question_reports_quiz on public.question_reports (quiz_id);
alter table public.question_reports enable row level security;
revoke all on public.question_reports from public, anon, authenticated;
grant select, insert (quiz_id, prompt, reason) on public.question_reports to authenticated;
create policy "Report a visible quiz" on public.question_reports for insert to authenticated
  with check (exists (select from public.quizzes q where q.id = quiz_id));
create policy "Read reports on owned quizzes" on public.question_reports for select to authenticated
  using (exists (select from public.quizzes q where q.id = quiz_id and q.owner_id = auth.uid()));

create function public.quiz_class_ranking(assignment_key text)
returns table (mine boolean, points integer)
language sql stable security definer set search_path = '' as $$
  select a.user_id = auth.uid(), max(a.correct_count)::integer
  from public.quiz_assignments task
  join public.quiz_attempts a on a.assignment_id = task.id and a.quiz_id = task.quiz_id
  join public.profiles p on p.id = a.user_id and p.class_name = task.class_code
  where task.id::text = assignment_key and task.show_ranking
    and exists (
      select from public.profiles viewer
      join public.quiz_attempts own on own.user_id = viewer.id
      where viewer.id = auth.uid() and viewer.class_name = task.class_code
        and own.assignment_id = task.id and own.quiz_id = task.quiz_id
    )
  group by a.user_id
  order by max(a.correct_count) desc, min(a.created_at);
$$;
revoke all on function public.quiz_class_ranking(text) from public, anon;
grant execute on function public.quiz_class_ranking(text) to authenticated;
commit;
