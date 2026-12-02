begin;

alter table public.student_digital_files
  add column if not exists financial_sibling_rank smallint
  check (financial_sibling_rank between 1 and 4);

create or replace function public.admin_set_student_financial_sibling_rank(target_student_id uuid, target_rank smallint)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare school uuid; actor uuid := (select auth.uid()); fee numeric(12,2);
begin
  perform public.require_administration_aal2();
  select school_id into school from public.student_digital_files where student_id=target_student_id for update;
  if school is null or not public.can_manage_school(school) then raise exception 'student_scope_denied'; end if;
  if target_rank is not null and target_rank not between 1 and 4 then raise exception 'invalid_financial_sibling_rank'; end if;
  if target_rank is not null then fee := case when target_rank <= 2 then 100.00 else 50.00 end; end if;
  update public.student_digital_files set financial_sibling_rank=target_rank,
    monthly_fee=coalesce(fee,monthly_fee), payment_required=case when target_rank is null then payment_required else true end, updated_by=actor
  where student_id=target_student_id;
  insert into public.audit_logs(actor_id,school_id,action,entity_type,entity_id,metadata)
  values(actor,school,'finance.student_sibling_rank_updated','student',target_student_id,jsonb_build_object('rank',target_rank,'future_fee',fee));
end; $$;

create or replace function public.admin_record_teacher_salary_with_allocations(
  target_teacher_id uuid, target_period_month date, target_amount numeric, target_paid_on date,
  target_note text default null, target_allocations jsonb default null
) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare school uuid; actor uuid := (select auth.uid()); salary uuid; finance_id uuid; month date := date_trunc('month',target_period_month)::date;
  assigned_count integer; allocation_total numeric(12,2) := 0; allocation jsonb; allocation_class uuid; allocation_amount numeric(12,2); allocation_classes uuid[] := array[]::uuid[];
begin
  perform public.require_administration_aal2();
  select school_id into school from public.school_memberships where user_id=target_teacher_id and status='active' limit 1;
  if school is null or not public.can_manage_school(school) or target_amount < 0 then raise exception 'salary_scope_or_amount_denied'; end if;
  select count(*) into assigned_count from public.class_teacher_assignments where teacher_id=target_teacher_id and status='active';
  if target_amount > 0 and assigned_count > 1 and (target_allocations is null or jsonb_array_length(target_allocations)=0) then raise exception 'salary_allocation_required'; end if;
  if target_allocations is not null and jsonb_typeof(target_allocations) <> 'array' then raise exception 'invalid_salary_allocations'; end if;
  if target_allocations is not null then
    for allocation in select value from jsonb_array_elements(target_allocations) loop
      allocation_class := nullif(allocation ->> 'classId','')::uuid;
      allocation_amount := nullif(allocation ->> 'amount','')::numeric;
      if allocation_class is null or allocation_amount is null or allocation_amount <= 0 then raise exception 'invalid_salary_allocations'; end if;
      if allocation_class = any(allocation_classes) then raise exception 'invalid_salary_allocations'; end if;
      if not exists(select 1 from public.class_teacher_assignments a where a.teacher_id=target_teacher_id and a.class_id=allocation_class and a.status='active') then raise exception 'invalid_salary_allocations'; end if;
      allocation_classes := array_append(allocation_classes,allocation_class);
      allocation_total := allocation_total + allocation_amount;
    end loop;
    if round(allocation_total,2) <> round(target_amount,2) then raise exception 'salary_allocation_total_mismatch'; end if;
  end if;
  insert into public.teacher_salary_records(school_id,teacher_id,period_month,gross_amount,deductions,status,paid_at,note)
  values(school,target_teacher_id,month,target_amount,0,'paid',target_paid_on::timestamptz,target_note)
  on conflict(teacher_id,period_month) do update set gross_amount=excluded.gross_amount,deductions=0,status='paid',paid_at=excluded.paid_at,note=excluded.note,updated_at=now()
  returning id,finance_transaction_id into salary,finance_id;
  if target_amount=0 then
    if finance_id is not null then delete from public.finance_class_allocations where transaction_id=finance_id; delete from public.finance_transactions where id=finance_id; end if;
    update public.teacher_salary_records set finance_transaction_id=null where id=salary;
  else
    insert into public.finance_transactions(school_id,direction,category,amount,currency,occurred_on,description,teacher_id,created_by,source_type,source_id,reference_code)
    values(school,'expense','teacher_salary',target_amount,'MAD',target_paid_on,target_note,target_teacher_id,actor,'teacher_salary',salary,'salary:'||salary)
    on conflict(school_id,source_type,source_id) where source_id is not null do update set amount=excluded.amount,occurred_on=excluded.occurred_on,description=excluded.description
    returning id into finance_id;
    delete from public.finance_class_allocations where transaction_id=finance_id;
    if target_allocations is null and assigned_count=1 then
      insert into public.finance_class_allocations(transaction_id,class_id,amount)
      select finance_id,class_id,target_amount from public.class_teacher_assignments where teacher_id=target_teacher_id and status='active';
    elsif target_allocations is not null then
      for allocation in select value from jsonb_array_elements(target_allocations) loop
        allocation_class := (allocation ->> 'classId')::uuid; allocation_amount := (allocation ->> 'amount')::numeric;
        insert into public.finance_class_allocations(transaction_id,class_id,amount) values(finance_id,allocation_class,allocation_amount);
      end loop;
    end if;
    update public.teacher_salary_records set finance_transaction_id=finance_id where id=salary;
  end if;
  insert into public.audit_logs(actor_id,school_id,action,entity_type,entity_id,metadata)
  values(actor,school,'finance.teacher_salary_allocated','teacher_salary',salary,jsonb_build_object('amount',target_amount));
  return salary;
end; $$;

revoke all on function public.admin_set_student_financial_sibling_rank(uuid,smallint), public.admin_record_teacher_salary_with_allocations(uuid,date,numeric,date,text,jsonb) from public, anon;
grant execute on function public.admin_set_student_financial_sibling_rank(uuid,smallint), public.admin_record_teacher_salary_with_allocations(uuid,date,numeric,date,text,jsonb) to authenticated;

commit;
