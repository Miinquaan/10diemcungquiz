begin;
create table public.quiz_folders (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  class_code text not null,
  subject text not null,
  name text not null check (name = btrim(name) and char_length(name) between 1 and 80),
  unique (id, owner_id, class_code, subject)
);
create unique index quiz_folder_names on public.quiz_folders (owner_id, class_code, subject, lower(name));

create table public.quiz_folder_items (
  owner_id uuid not null default auth.uid(),
  class_code text not null,
  subject text not null,
  quiz_id uuid not null references public.quizzes(id) on delete cascade,
  folder_id uuid not null,
  primary key (owner_id, class_code, subject, quiz_id),
  foreign key (folder_id, owner_id, class_code, subject)
    references public.quiz_folders (id, owner_id, class_code, subject) on delete cascade
);
create index quiz_folder_items_folder on public.quiz_folder_items (folder_id);
alter table public.quiz_folders enable row level security;
alter table public.quiz_folder_items enable row level security;
revoke all on public.quiz_folders, public.quiz_folder_items from public, anon, authenticated;
grant select, insert, update, delete on public.quiz_folders, public.quiz_folder_items to authenticated;
create policy "Personal folders" on public.quiz_folders for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "Personal quiz placements" on public.quiz_folder_items for all to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid() and exists (
    select from public.quizzes q where q.id = quiz_folder_items.quiz_id
      and q.subject = quiz_folder_items.subject
      and (q.class_code = quiz_folder_items.class_code or
        (q.share_scope = 'shared' and left(q.class_code, 2) = left(quiz_folder_items.class_code, 2)))
  ));
commit;
