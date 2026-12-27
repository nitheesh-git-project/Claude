-- A payment to a hospital lands whole, answers its request, cannot be made
-- twice and cannot be rewritten (settle_hospital_payout, end of schema.sql).
--
-- Both halves, like payout-atomicity-sql-checks.sql: the payment that must
-- land beside the ones that must leave nothing behind. Builds its own rows on
-- any hospital and patient profile. One transaction, ends in ROLLBACK.
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/hospital-payout-sql-checks.sql
begin;

do $$
declare
  v_hospital uuid;
  v_patient uuid;
  v_a1 uuid;
  v_a2 uuid;
  v_before bigint;
  v_batches integer;
  v_batch uuid;
  v_raised boolean;
begin
  select id into v_hospital from profiles where role = 'hospital' limit 1;
  select id into v_patient from profiles where role = 'patient' limit 1;
  if v_hospital is null or v_patient is null then
    raise exception 'need a hospital and a patient profile to build a fixture on';
  end if;

  insert into appointments (patient_id, slot_time, concern, status, payment_status, amount_paid_paise)
  values (v_patient, now() - interval '400 days', 'hospital payout check', 'completed', 'paid', 200000)
  returning id into v_a1;
  insert into appointments (patient_id, slot_time, concern, status, payment_status, amount_paid_paise)
  values (v_patient, now() - interval '401 days', 'hospital payout check', 'completed', 'paid', 150000)
  returning id into v_a2;

  delete from hospital_payout_requests where hospital_id = v_hospital and status = 'pending';
  insert into hospital_payout_requests (hospital_id, requested_amount_paise) values (v_hospital, 35000);
  select coalesce(sum(amount_paise), 0) into v_before from hospital_payout_lines where hospital_id = v_hospital;

  -- HALF ONE: the payment lands, with its sessions, and closes the request.
  v_batch := settle_hospital_payout(v_hospital, 'online', 'check', null, v_before, jsonb_build_array(
    jsonb_build_object('appointment_id', v_a1, 'amount_paise', 20000),
    jsonb_build_object('appointment_id', v_a2, 'amount_paise', 15000)
  ));
  if v_batch is null then raise exception 'FAILED: an ordinary payment was refused'; end if;
  if (select amount_paise from hospital_payout_batches where id = v_batch) <> 35000
     or (select count(*) from hospital_payout_lines where batch_id = v_batch) <> 2 then
    raise exception 'FAILED: the payment and its sessions do not add up';
  end if;
  if (select count(*) from hospital_payout_requests
       where hospital_id = v_hospital and payout_batch_id = v_batch and status = 'completed') <> 1 then
    raise exception 'FAILED: the open request was not answered';
  end if;

  -- HALF TWO: a second admin, who read the balance before that, pays nothing.
  select count(*) into v_batches from hospital_payout_batches where hospital_id = v_hospital;
  if settle_hospital_payout(v_hospital, 'cash', null, null, v_before, jsonb_build_array(
       jsonb_build_object('appointment_id', v_a1, 'amount_paise', 20000))) is not null then
    raise exception 'FAILED: the same money was paid twice';
  end if;

  -- One bad session takes the whole payment with it.
  v_raised := false;
  begin
    perform settle_hospital_payout(v_hospital, 'cash', null, null, v_before + 35000, jsonb_build_array(
      jsonb_build_object('appointment_id', v_a1, 'amount_paise', 500),
      jsonb_build_object('appointment_id', gen_random_uuid(), 'amount_paise', 500)));
  exception when others then v_raised := true;
  end;
  if not v_raised then raise exception 'FAILED: a payment naming no real session was accepted'; end if;

  -- A payment is never zero or less.
  v_raised := false;
  begin
    perform settle_hospital_payout(v_hospital, 'cash', null, null, v_before + 35000, jsonb_build_array(
      jsonb_build_object('appointment_id', v_a1, 'amount_paise', -500)));
  exception when others then v_raised := true;
  end;
  if not v_raised then raise exception 'FAILED: a negative payment was accepted'; end if;
  if (select count(*) from hospital_payout_batches where hospital_id = v_hospital) <> v_batches then
    raise exception 'FAILED: a refused payment left a row behind';
  end if;

  -- And what was recorded stays as it was.
  v_raised := false;
  begin
    update hospital_payout_batches set amount_paise = 1 where id = v_batch;
  exception when others then v_raised := true;
  end;
  if not v_raised then raise exception 'FAILED: a recorded payment was rewritten'; end if;
  v_raised := false;
  begin
    update hospital_payout_lines set amount_paise = 1 where batch_id = v_batch;
  exception when others then v_raised := true;
  end;
  if not v_raised then raise exception 'FAILED: a recorded session line was rewritten'; end if;

  -- Nobody signed in can call it.
  if has_function_privilege('authenticated', 'public.settle_hospital_payout(uuid, text, text, uuid, bigint, jsonb)', 'execute')
     or has_function_privilege('anon', 'public.settle_hospital_payout(uuid, text, text, uuid, bigint, jsonb)', 'execute') then
    raise exception 'FAILED: settle_hospital_payout is callable from a browser session';
  end if;

  raise notice 'hospital payout checks passed';
end $$;

rollback;
