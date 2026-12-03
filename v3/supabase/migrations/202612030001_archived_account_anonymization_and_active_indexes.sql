begin;

-- Active operational lists are queried constantly. These partial indexes keep
-- archived identities out of the hot path without changing historical rows.
create index if not exists profiles_active_display_name_idx
  on public.profiles (display_name)
  where status = 'active' and deleted_at is null;
create index if not exists class_enrollments_active_class_student_idx
  on public.class_enrollments (class_id, student_id)
  where status = 'active';
create index if not exists class_teacher_assignments_active_class_teacher_idx
  on public.class_teacher_assignments (class_id, teacher_id)
  where status = 'active';

-- Older UI actions could set only profiles.status to archived. Normalise those
-- legacy records once so they no longer inflate active class lists, recipient
-- selectors or operational statistics.
update public.profiles
set deleted_at = coalesce(deleted_at, archived_at, now())
where status = 'archived' and deleted_at is null;

update public.school_memberships sm
set status = 'archived', ended_at = coalesce(ended_at, now())
where status = 'active'
  and exists (select 1 from public.profiles p where p.id = sm.user_id and p.status = 'archived');

update public.class_enrollments ce
set status = 'withdrawn', ended_at = coalesce(ended_at, now())
where status = 'active'
  and exists (select 1 from public.profiles p where p.id = ce.student_id and p.status = 'archived');

update public.class_teacher_assignments cta
set status = 'archived', ended_at = coalesce(ended_at, now())
where status = 'active'
  and exists (select 1 from public.profiles p where p.id = cta.teacher_id and p.status = 'archived');

-- This is deliberately an anonymisation workflow rather than a cascading
-- physical delete. Financial and pedagogical facts retain their identifiers
-- and amounts, while the account can never authenticate again after the API
-- performs Supabase Auth's irreversible soft deletion.
create or replace function public.admin_permanently_anonymize_archived_account(
  target_user_id uuid,
  target_school_id uuid
)
returns void
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
declare
  actor uuid := (select auth.uid());
begin
  perform public.require_administration_aal2();
  if actor = target_user_id or not public.has_role('direction') then
    raise exception 'permanent_delete_forbidden';
  end if;
  if not public.can_manage_school(target_school_id) or not exists (
    select 1 from public.school_memberships
    where user_id = target_user_id and school_id = target_school_id
  ) then
    raise exception 'account_scope_denied';
  end if;
  if not exists (
    select 1 from public.profiles
    where id = target_user_id and status = 'archived' and deleted_at is not null
  ) then
    raise exception 'account_not_archived';
  end if;

  delete from private.login_aliases where user_id = target_user_id;
  delete from public.family_relationships where student_id = target_user_id or parent_id = target_user_id;
  delete from public.authorized_documents where student_id = target_user_id or uploaded_by = target_user_id;
  delete from public.teacher_documents where teacher_id = target_user_id or uploaded_by = target_user_id;

  update public.student_digital_files
  set guardian_name = null,
      guardian_phone = null,
      guardian_secondary_phone = null,
      can_leave_alone = false,
      identity_document_received = false,
      birth_certificate_received = false,
      guardian_identity_received = false,
      medical_or_accessibility_notes = null,
      payment_required = false,
      monthly_fee = null
  where student_id = target_user_id;

  update public.student_profiles
  set student_number = null,
      date_of_birth = null,
      gender = null,
      accessibility_notes = null
  where user_id = target_user_id;

  update public.teacher_profiles
  set employee_number = null,
      phone = null,
      email = null,
      monthly_salary = null
  where user_id = target_user_id;

  update public.parent_profiles set phone = null where user_id = target_user_id;
  update public.profiles
  set display_name = 'Compte supprimé',
      first_name = null,
      last_name = null,
      locale = 'ar',
      status = 'archived',
      archived_at = coalesce(archived_at, now()),
      deleted_at = coalesce(deleted_at, now()),
      suspension_reason = null
  where id = target_user_id;

  insert into public.audit_logs(actor_id, school_id, action, entity_type, entity_id, metadata)
  values (actor, target_school_id, 'account.permanently_anonymized', 'profile', target_user_id, '{}'::jsonb);
end;
$$;

revoke all on function public.admin_permanently_anonymize_archived_account(uuid, uuid) from public, anon;
grant execute on function public.admin_permanently_anonymize_archived_account(uuid, uuid) to authenticated;

commit;
