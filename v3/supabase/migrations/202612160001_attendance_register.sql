begin;

-- Official planning stays in starts_at/ends_at. Only validated registers get actual times.
alter table public.course_sessions
  add column attendance_starts_at timestamptz,
  add column attendance_ends_at timestamptz,
  add column attendance_validated_at timestamptz,
  add column attendance_exceptional boolean not null default false,
  add constraint attendance_window_valid check (
    (attendance_validated_at is null and attendance_starts_at is null and attendance_ends_at is null)
    or (attendance_validated_at is not null and attendance_starts_at is not null
      and attendance_ends_at > attendance_starts_at)
  );

create function public.save_class_attendance(target_class uuid, start_time time, end_time time, rows jsonb)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  actor uuid := auth.uid();
  today date := (clock_timestamp() at time zone 'Africa/Casablanca')::date;
  actual_start timestamptz;
  actual_end timestamptz;
  selected_session public.course_sessions%rowtype;
  matches integer;
begin
  if actor is null or not public.has_role('teacher') or not exists (
    select 1 from public.profiles where id=actor and status='active' and deleted_at is null
  ) or not exists (
    select 1 from public.class_teacher_assignments where class_id=target_class and teacher_id=actor and status='active'
  ) then raise exception 'attendance_forbidden'; end if;
  -- Serialize all submissions for this class, including double clicks and other teachers.
  perform 1 from public.classes where id=target_class and status='active' and public.is_school_member(school_id) for update;
  if not found then raise exception 'attendance_forbidden'; end if;
  if today<>(clock_timestamp() at time zone 'Africa/Casablanca')::date then raise exception 'attendance_window_closed'; end if;
  actual_start := (today + start_time) at time zone 'Africa/Casablanca';
  actual_end := (today + end_time) at time zone 'Africa/Casablanca';
  if actual_start is null or actual_end is null or actual_end<=actual_start
    or clock_timestamp()<actual_start or clock_timestamp()>=actual_end then
    raise exception 'attendance_window_closed';
  end if;
  select * into selected_session from public.course_sessions
    where class_id=target_class and teacher_id=actor and attendance_starts_at=actual_start
      and attendance_ends_at=actual_end for update;
  if selected_session.id is null then
    if exists (select 1 from public.course_sessions where class_id=target_class
      and attendance_validated_at is not null
      and attendance_starts_at<actual_end and attendance_ends_at>actual_start) then
      raise exception 'attendance_overlap';
    end if;
    select count(*) into matches from public.course_sessions where class_id=target_class
      and teacher_id=actor and not attendance_exceptional and status<>'cancelled'
      and starts_at<actual_end and ends_at>actual_start;
    if matches>1 then raise exception 'attendance_ambiguous'; end if;
    if matches=1 then
      select * into selected_session from public.course_sessions where class_id=target_class
        and teacher_id=actor and not attendance_exceptional and status<>'cancelled'
        and starts_at<actual_end and ends_at>actual_start for update;
      if selected_session.attendance_validated_at is not null or selected_session.status='completed' then
        raise exception 'attendance_locked';
      end if;
    else
      -- Any unrecorded official session today may be a shifted session: fail closed.
      if exists (select 1 from public.course_sessions where class_id=target_class and teacher_id=actor
        and not attendance_exceptional and status<>'cancelled'
        and (starts_at at time zone 'Africa/Casablanca')::date=today
        and attendance_validated_at is null) then raise exception 'attendance_ambiguous'; end if;
      insert into public.course_sessions(class_id,teacher_id,starts_at,ends_at,title,attendance_exceptional)
        values(target_class,actor,actual_start,actual_end,'حصة',true) returning * into selected_session;
    end if;
  end if;
  if selected_session.status<>'scheduled' then raise exception 'attendance_locked'; end if;
  if jsonb_typeof(rows) is distinct from 'array' then raise exception 'attendance_invalid_roster'; end if;
  if exists (select 1 from jsonb_array_elements(rows) r where jsonb_typeof(r->'present') is distinct from 'boolean')
    or (select count(*) from jsonb_array_elements(rows))<>(select count(distinct r->>'student_id') from jsonb_array_elements(rows) r)
    or exists (
      (select (r->>'student_id')::uuid from jsonb_array_elements(rows) r
       except select student_id from public.class_enrollments e join public.profiles p on p.id=e.student_id
         where e.class_id=target_class and e.status='active' and p.status='active' and p.deleted_at is null)
      union all
      (select student_id from public.class_enrollments e join public.profiles p on p.id=e.student_id
         where e.class_id=target_class and e.status='active' and p.status='active' and p.deleted_at is null
       except select (r->>'student_id')::uuid from jsonb_array_elements(rows) r)
    ) then raise exception 'attendance_invalid_roster'; end if;
  update public.course_sessions set attendance_starts_at=actual_start,attendance_ends_at=actual_end,
    attendance_validated_at=coalesce(attendance_validated_at,clock_timestamp()) where id=selected_session.id;
  insert into public.attendance_records(session_id,student_id,status,recorded_by,recorded_at)
    select selected_session.id,(r->>'student_id')::uuid,
      (case when (r->>'present')::boolean then 'present' else 'absent' end)::public.attendance_status,actor,clock_timestamp()
    from jsonb_array_elements(rows) r
    on conflict(session_id,student_id) do update set status=excluded.status,minutes_late=0,
      recorded_by=excluded.recorded_by,recorded_at=clock_timestamp();
  if clock_timestamp()>=actual_end then raise exception 'attendance_window_closed'; end if;
  insert into public.audit_logs(actor_id,school_id,action,entity_type,entity_id)
    select actor,school_id,'attendance.validated','course_session',selected_session.id
    from public.classes where id=target_class;
  return selected_session.id;
end;
$$;

revoke all on function public.save_class_attendance(uuid,time,time,jsonb) from public,anon;
grant execute on function public.save_class_attendance(uuid,time,time,jsonb) to authenticated;
-- The retired guided-session writer has no current UI caller. Leaving it
-- executable would bypass the full-roster and actual-window validation above.
revoke execute on function public.teacher_save_attendance(uuid,jsonb) from authenticated;

-- Keep legacy notification behavior, but the new register is consultation-only:
-- no notification event or delivery may be generated for its validated sessions.
create or replace function public.attendance_notification_trigger()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare school uuid; event_id uuid; event_name text; event_title text; event_body text;
begin
  if exists(select 1 from public.course_sessions where id=new.session_id and attendance_validated_at is not null)
    or new.status not in ('absent','late')
    or (tg_op='UPDATE' and old.status=new.status and old.minutes_late=new.minutes_late) then return new; end if;
  begin
    select c.school_id into school from public.course_sessions s join public.classes c on c.id=s.class_id where s.id=new.session_id;
    event_name:=case when new.status='absent' then 'STUDENT_ABSENT' else 'STUDENT_LATE' end;
    event_title:=case when new.status='absent' then 'تسجيل غياب' else 'تسجيل تأخر' end;
    event_body:=case when new.status='absent' then 'تم تسجيل غياب الطالب عن الحصة.' else 'تم تسجيل تأخر الطالب عن الحصة.' end;
    insert into public.notification_events(school_id,event_type,category,priority,subject_user_id,entity_type,entity_id,
      title,body,href,dedup_key,created_by)
    values(school,event_name,'attendance','important',new.student_id,'attendance_record',new.id,
      event_title,event_body,null,event_name||':'||new.id::text||':'||new.status::text,new.recorded_by)
    on conflict(dedup_key) do update set body=excluded.body returning id into event_id;
    perform public.route_notification_event(event_id);
  exception when others then
    insert into public.audit_logs(actor_id,school_id,action,entity_type,entity_id,metadata)
    values(new.recorded_by,school,'notification.routing_failed','attendance_record',new.id,
      jsonb_build_object('error_code',sqlstate,'error_message',left(sqlerrm,240),'event_type',event_name));
  end;
  return new;
end;
$$;

-- Guard legacy RPCs as well as direct writes once a register has been validated.
create function public.guard_validated_attendance()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare s public.course_sessions%rowtype; actor uuid:=auth.uid();
begin
  if tg_table_name='course_sessions' then
    if old.attendance_validated_at is not null and (
      tg_op='DELETE' or new.attendance_starts_at is distinct from old.attendance_starts_at
      or new.attendance_ends_at is distinct from old.attendance_ends_at
      or new.attendance_validated_at is distinct from old.attendance_validated_at
      or new.class_id is distinct from old.class_id or new.teacher_id is distinct from old.teacher_id
      or new.attendance_exceptional is distinct from old.attendance_exceptional
    ) then raise exception 'attendance_locked'; end if;
  else
    if tg_op='UPDATE' and new.session_id is distinct from old.session_id and exists (
      select 1 from public.course_sessions where id=old.session_id and attendance_validated_at is not null
    ) then raise exception 'attendance_locked'; end if;
    select * into s from public.course_sessions where id=case when tg_op='DELETE' then old.session_id else new.session_id end;
    if s.attendance_validated_at is not null then
      if tg_op='DELETE' or actor is distinct from s.teacher_id or not public.has_role('teacher')
        or not exists(select 1 from public.profiles where id=actor and status='active' and deleted_at is null)
        or not exists(select 1 from public.class_teacher_assignments where class_id=s.class_id and teacher_id=actor and status='active')
        or clock_timestamp()<s.attendance_starts_at or clock_timestamp()>=s.attendance_ends_at
        or (s.attendance_starts_at at time zone 'Africa/Casablanca')::date<>
          (clock_timestamp() at time zone 'Africa/Casablanca')::date
        or s.status<>'scheduled' then raise exception 'attendance_locked'; end if;
      if new.status not in ('present','absent') or new.minutes_late<>0 then raise exception 'attendance_invalid_status'; end if;
      if tg_op='UPDATE' and (new.session_id<>old.session_id or new.student_id<>old.student_id) then
        raise exception 'attendance_locked'; end if;
    end if;
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;
create trigger guard_validated_course_attendance before update or delete on public.course_sessions
  for each row execute function public.guard_validated_attendance();
create trigger guard_validated_attendance_record before insert or update or delete on public.attendance_records
  for each row execute function public.guard_validated_attendance();

create function public.get_attendance_register()
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare actor uuid:=auth.uid(); result jsonb;
begin
  if actor is null or not public.has_role('teacher') then raise exception 'attendance_forbidden'; end if;
  select jsonb_build_object('now',statement_timestamp(),
    'day',to_char(statement_timestamp() at time zone 'Africa/Casablanca','YYYY-MM-DD'),
    'local_now',to_char(statement_timestamp() at time zone 'Africa/Casablanca','YYYY-MM-DD"T"HH24:MI:SS'),
    'classes',coalesce(jsonb_agg(jsonb_build_object(
    'id',c.id,'name',c.name,
    'students',(select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',p.display_name) order by p.display_name),'[]')
      from public.class_enrollments e join public.profiles p on p.id=e.student_id
      where e.class_id=c.id and e.status='active' and p.status='active' and p.deleted_at is null),
    'sessions',(select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'start',s.attendance_starts_at,'end',s.attendance_ends_at,
      'start_time',to_char(s.attendance_starts_at at time zone 'Africa/Casablanca','HH24:MI'),
      'end_time',to_char(s.attendance_ends_at at time zone 'Africa/Casablanca','HH24:MI'),
      'present',(select coalesce(jsonb_agg(a.student_id),'[]') from public.attendance_records a where a.session_id=s.id and a.status='present'))
      order by s.attendance_starts_at desc),'[]') from public.course_sessions s
      where s.class_id=c.id and s.teacher_id=actor and s.attendance_validated_at is not null
      and (s.attendance_starts_at at time zone 'Africa/Casablanca')::date=(statement_timestamp() at time zone 'Africa/Casablanca')::date)
  )),'[]')) into result from public.classes c
  where c.status='active' and public.is_school_member(c.school_id)
    and exists(select 1 from public.class_teacher_assignments t where t.class_id=c.id and t.teacher_id=actor and t.status='active')
    and exists(select 1 from public.profiles where id=actor and status='active' and deleted_at is null);
  return result;
end;
$$;

create function public.get_student_absences(target_student uuid default null, page_number integer default 1)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
  target_student:=coalesce(target_student,auth.uid());
  if auth.uid() is null or page_number<1 or not (
    (auth.uid()=target_student and public.has_role('student')) or
    (public.is_administration() and public.can_access_student(target_student))
  ) then raise exception 'attendance_forbidden'; end if;
  return jsonb_build_object('total',(select count(*) from public.attendance_records a join public.course_sessions s on s.id=a.session_id
    where a.student_id=target_student and a.status='absent'),
    'rows',(select coalesce(jsonb_agg(r),'[]') from (
    -- Legacy records were explicitly saved by the previous register. Preserve
    -- their recorded session hours without inventing retrospective actual hours.
    select a.id,coalesce(s.attendance_starts_at,s.starts_at) as start,coalesce(s.attendance_ends_at,s.ends_at) as "end",
      to_char(coalesce(s.attendance_starts_at,s.starts_at) at time zone 'Africa/Casablanca','YYYY-MM-DD') as day,
      to_char(coalesce(s.attendance_starts_at,s.starts_at) at time zone 'Africa/Casablanca','HH24:MI') as start_time,
      to_char(coalesce(s.attendance_ends_at,s.ends_at) at time zone 'Africa/Casablanca','HH24:MI') as end_time
    from public.attendance_records a join public.course_sessions s on s.id=a.session_id
    where a.student_id=target_student and a.status='absent'
    order by coalesce(s.attendance_starts_at,s.starts_at) desc,a.id limit 10 offset ((page_number-1)::bigint*10)
  ) r));
end;
$$;
revoke all on function public.get_attendance_register() from public,anon;
revoke all on function public.get_student_absences(uuid,integer) from public,anon;
grant execute on function public.get_attendance_register(),public.get_student_absences(uuid,integer) to authenticated;

create policy validated_attendance_read_limit on public.attendance_records
as restrictive for select to authenticated using (
  not exists(select 1 from public.course_sessions s where s.id=session_id and s.attendance_validated_at is not null)
  or student_id=auth.uid()
  or public.is_administration()
  or exists(select 1 from public.course_sessions s where s.id=session_id and s.teacher_id=auth.uid())
);

create index attendance_student_status_session_idx on public.attendance_records(student_id,status,session_id);
create index course_attendance_class_teacher_start_idx on public.course_sessions(class_id,teacher_id,attendance_starts_at)
  where attendance_validated_at is not null;

commit;
