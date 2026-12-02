begin;

insert into public.feature_flags(key, enabled, allowed_roles, description) values
  ('admin_communications', true, array['admin','direction']::public.app_role[], 'Administrative communication centre'),
  ('admin_parent_feedback', true, array['admin','direction']::public.app_role[], 'Parent feedback workspace'),
  ('admin_monitoring', true, array['admin','direction']::public.app_role[], 'Administrative monitoring workspace'),
  ('admin_public_site', true, array['admin','direction']::public.app_role[], 'Public site administration workspace'),
  ('admin_governance', true, array['admin','direction']::public.app_role[], 'Governance workspace'),
  ('admin_operations', true, array['admin','direction']::public.app_role[], 'Operations workspace'),
  ('admin_resources', true, array['admin','direction']::public.app_role[], 'Resources workspace'),
  ('admin_workforce', true, array['admin','direction']::public.app_role[], 'Workforce workspace')
on conflict (key) do nothing;

create or replace function public.admin_set_module_enabled(target_key text, target_enabled boolean)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare actor uuid := (select auth.uid()); school uuid;
begin
  perform public.require_administration_aal2();
  if actor is null or not public.has_role('direction') then raise exception 'direction_required'; end if;
  if target_key not in ('admin_communications','admin_parent_feedback','admin_monitoring','admin_public_site','admin_governance','admin_operations','admin_resources','admin_workforce') then raise exception 'module_not_manageable'; end if;
  update public.feature_flags set enabled = target_enabled, updated_by = actor, updated_at = now() where key = target_key;
  if not found then raise exception 'module_not_found'; end if;
  select school_id into school from public.school_memberships where user_id = actor and status = 'active' limit 1;
  insert into public.audit_logs(actor_id, school_id, action, entity_type, metadata)
  values (actor, school, 'admin.module_updated', 'feature_flag', jsonb_build_object('key', target_key, 'enabled', target_enabled));
end;
$$;

revoke all on function public.admin_set_module_enabled(text, boolean) from public, anon;
grant execute on function public.admin_set_module_enabled(text, boolean) to authenticated;

commit;
