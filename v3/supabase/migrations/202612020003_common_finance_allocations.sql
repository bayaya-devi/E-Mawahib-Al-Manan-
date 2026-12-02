begin;

create or replace function public.finance_allocate_common_charge()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  class_count integer;
  base_amount numeric(12,2);
  remainder_cents integer;
  position integer := 0;
  classroom record;
begin
  if new.allocation_kind <> 'common' then return new; end if;
  select count(*) into class_count from public.classes where school_id = new.school_id and status = 'active';
  if class_count = 0 then raise exception 'common_charge_requires_active_class'; end if;
  base_amount := trunc(new.amount / class_count, 2);
  remainder_cents := round((new.amount - (base_amount * class_count)) * 100)::integer;
  for classroom in select id from public.classes where school_id = new.school_id and status = 'active' order by id loop
    position := position + 1;
    insert into public.finance_class_allocations(transaction_id,class_id,amount)
    values(new.id,classroom.id,base_amount + case when position <= remainder_cents then 0.01 else 0 end);
  end loop;
  return new;
end;
$$;

drop trigger if exists finance_transactions_allocate_common_charge on public.finance_transactions;
create trigger finance_transactions_allocate_common_charge
after insert on public.finance_transactions
for each row execute function public.finance_allocate_common_charge();

create or replace function public.admin_record_manual_finance(
  target_school_id uuid,target_direction public.finance_direction,target_category text,target_amount numeric,
  target_occurred_on date,target_description text,target_class_id uuid,target_payment_method text,
  target_allocation_kind text,target_idempotency_key uuid
) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare actor uuid := (select auth.uid()); transaction_id uuid;
begin
  perform public.require_administration_aal2();
  if not public.can_manage_school(target_school_id) then raise exception 'finance_scope_denied'; end if;
  if target_amount <= 0 or char_length(trim(target_category)) not between 2 and 80 then raise exception 'invalid_finance_input'; end if;
  if target_payment_method not in ('cash','bank','card','other') then raise exception 'invalid_payment_method'; end if;
  if target_allocation_kind not in ('direct','common','unassigned') then raise exception 'invalid_allocation_kind'; end if;
  if target_allocation_kind='direct' and target_class_id is null then raise exception 'direct_class_required'; end if;
  if target_allocation_kind='common' and target_class_id is not null then raise exception 'common_charge_must_not_target_one_class'; end if;
  if target_class_id is not null and not exists(select 1 from public.classes where id=target_class_id and school_id=target_school_id) then raise exception 'class_scope_denied'; end if;
  select id into transaction_id from public.finance_transactions where school_id=target_school_id and idempotency_key=target_idempotency_key;
  if transaction_id is not null then return transaction_id; end if;
  insert into public.finance_transactions(school_id,direction,category,amount,currency,occurred_on,description,class_id,payment_method,allocation_kind,transaction_status,idempotency_key,created_by,source_type,reference_code)
  values(target_school_id,target_direction,trim(target_category),target_amount,'MAD',target_occurred_on,nullif(trim(target_description),''),target_class_id,target_payment_method,target_allocation_kind,'posted',target_idempotency_key,actor,'manual','manual:'||target_idempotency_key)
  returning id into transaction_id;
  if target_allocation_kind='direct' then insert into public.finance_class_allocations(transaction_id,class_id,amount) values(transaction_id,target_class_id,target_amount); end if;
  insert into public.audit_logs(actor_id,school_id,action,entity_type,entity_id,metadata) values(actor,target_school_id,'finance.manual_recorded','finance_transaction',transaction_id,jsonb_build_object('direction',target_direction,'amount',target_amount,'class_id',target_class_id,'allocation_kind',target_allocation_kind));
  return transaction_id;
end;
$$;

revoke all on function public.finance_allocate_common_charge() from public, anon;
grant execute on function public.admin_record_manual_finance(uuid,public.finance_direction,text,numeric,date,text,uuid,text,text,uuid) to authenticated;

commit;
