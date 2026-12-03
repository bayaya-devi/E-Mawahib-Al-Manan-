begin;

-- A follow-up entered from the teacher's student sheet is not tied to a
-- session run. Existing session recitations remain fully valid.
alter table public.teacher_recitations
  alter column run_id drop not null,
  add column if not exists follow_up_type text not null default 'memorization'
    check (follow_up_type in ('reading', 'memorization', 'review')),
  add column if not exists score numeric(4,2)
    check (score is null or (score >= 0 and score <= 20));

create index if not exists teacher_recitations_student_type_recorded_idx
  on public.teacher_recitations(student_id, follow_up_type, recorded_at desc);

create or replace function public.teacher_assign_freeform_work(
  target_student_ids uuid[],
  target_content text,
  target_due_at date
)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare
  actor uuid := (select auth.uid());
  target_student uuid;
  target_school uuid;
  assignment_id uuid;
  created_count integer := 0;
  normalized_ids uuid[];
  clean_content text := trim(coalesce(target_content, ''));
begin
  if actor is null or not public.has_role('teacher') then raise exception 'teacher_session_required'; end if;
  if char_length(clean_content) not between 2 and 2000 then raise exception 'invalid_assignment_content'; end if;
  if target_due_at is null then raise exception 'assignment_due_date_required'; end if;
  select array_agg(distinct item) into normalized_ids from unnest(target_student_ids) as item;
  if coalesce(array_length(normalized_ids, 1), 0) = 0 then raise exception 'students_required'; end if;
  select school_id into target_school from public.school_memberships where user_id = actor and status = 'active' limit 1;
  if target_school is null then raise exception 'active_school_required'; end if;

  foreach target_student in array normalized_ids loop
    if not public.teacher_has_student(target_student)
      or not exists (select 1 from public.profiles where id = target_student and status = 'active' and deleted_at is null) then
      raise exception 'student_not_accessible';
    end if;
    insert into public.assignments(school_id, student_id, teacher_id, title, instructions, due_at)
    values(target_school, target_student, actor, 'واجب', clean_content, target_due_at::timestamptz)
    returning id into assignment_id;
    insert into public.assignment_submissions(assignment_id, student_id, status)
    values(assignment_id, target_student, 'todo') on conflict do nothing;
    insert into public.user_notifications(user_id, title, body, href, category, entity_type, entity_id, priority)
    values(target_student, 'واجب جديد', clean_content, '/student/assignments', 'assignment', 'assignment', assignment_id, 'important');
    created_count := created_count + 1;
  end loop;
  return created_count;
end;
$$;

create or replace function public.teacher_record_compact_follow_up(
  target_student_id uuid,
  target_follow_up_type text,
  target_surah_number smallint,
  target_verse_from smallint,
  target_verse_to smallint,
  target_score numeric,
  target_appreciation public.recitation_appreciation,
  target_comment text default null
)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  actor uuid := (select auth.uid());
  recitation_id uuid;
  max_verse smallint;
begin
  if actor is null or not public.has_role('teacher')
    or not public.teacher_has_student(target_student_id)
    or not exists (select 1 from public.profiles where id = target_student_id and status = 'active' and deleted_at is null) then
    raise exception 'student_not_accessible';
  end if;
  if target_follow_up_type not in ('reading', 'memorization', 'review') then raise exception 'invalid_follow_up_type'; end if;
  if target_score is null or target_score < 0 or target_score > 20 then raise exception 'invalid_follow_up_score'; end if;
  select verse_count into max_verse from public.quran_surahs where number = target_surah_number;
  if max_verse is null or target_verse_from < 1 or target_verse_to < target_verse_from or target_verse_to > max_verse then
    raise exception 'invalid_recitation_range';
  end if;
  insert into public.teacher_recitations(student_id, surah_number, verse_from, verse_to, follow_up_type, score, appreciation, comment, recorded_by)
  values(target_student_id, target_surah_number, target_verse_from, target_verse_to, target_follow_up_type, target_score, target_appreciation, nullif(trim(target_comment), ''), actor)
  returning id into recitation_id;
  return recitation_id;
end;
$$;

drop function if exists public.get_student_teacher_follow_up(uuid);
drop function if exists public.get_own_teacher_follow_up();

create function public.get_student_teacher_follow_up(target_student uuid)
returns table(id uuid,recorded_at timestamptz,teacher_name text,class_name text,surah_number smallint,verse_from smallint,verse_to smallint,appreciation text,comment text,follow_up_type text,score numeric)
language sql stable security definer set search_path = public, pg_temp as $$
  select tr.id,tr.recorded_at,coalesce(p.display_name,'الأستاذ(ة)'),c.name,tr.surah_number,tr.verse_from,tr.verse_to,tr.appreciation::text,tr.comment,tr.follow_up_type,tr.score
  from public.teacher_recitations tr
  left join public.teacher_session_runs run on run.id=tr.run_id
  left join public.classes c on c.id=run.class_id
  left join public.profiles p on p.id=tr.recorded_by
  where tr.student_id=target_student and public.can_access_student(target_student)
  order by tr.recorded_at desc limit 500;
$$;

revoke all on function public.teacher_assign_freeform_work(uuid[], text, date) from public, anon;
revoke all on function public.teacher_record_compact_follow_up(uuid, text, smallint, smallint, smallint, numeric, public.recitation_appreciation, text) from public, anon;
grant execute on function public.teacher_assign_freeform_work(uuid[], text, date) to authenticated;
grant execute on function public.teacher_record_compact_follow_up(uuid, text, smallint, smallint, smallint, numeric, public.recitation_appreciation, text) to authenticated;
revoke all on function public.get_student_teacher_follow_up(uuid) from public, anon;
grant execute on function public.get_student_teacher_follow_up(uuid) to authenticated;

create function public.get_own_teacher_follow_up()
returns table(id uuid,recorded_at timestamptz,teacher_name text,class_name text,surah_number smallint,verse_from smallint,verse_to smallint,appreciation text,comment text,follow_up_type text,score numeric)
language sql stable security definer set search_path = public, pg_temp as $$
  select tr.id,tr.recorded_at,coalesce(p.display_name,'الأستاذ(ة)'),c.name,tr.surah_number,tr.verse_from,tr.verse_to,tr.appreciation::text,tr.comment,tr.follow_up_type,tr.score
  from public.teacher_recitations tr
  left join public.teacher_session_runs run on run.id=tr.run_id
  left join public.classes c on c.id=run.class_id
  left join public.profiles p on p.id=tr.recorded_by
  where tr.student_id=(select auth.uid()) and public.has_role('student')
  order by tr.recorded_at desc limit 500;
$$;
revoke all on function public.get_own_teacher_follow_up() from public, anon;
grant execute on function public.get_own_teacher_follow_up() to authenticated;

commit;
