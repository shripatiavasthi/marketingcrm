BEGIN;
DO $$
DECLARE
  customer uuid := gen_random_uuid();
  other_customer uuid := gen_random_uuid();
  plan public.subscription_packages%ROWTYPE;
  client text;
BEGIN
  FOREACH client IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF has_function_privilege(client,'public.assign_subscription_trial(uuid,uuid,uuid,uuid,uuid)','EXECUTE')
    THEN RAISE EXCEPTION 'Unexpected trial access for %',client; END IF;
  END LOOP;
  INSERT INTO auth.users(id,email) VALUES
    (customer,customer::text || '@example.invalid'),(other_customer,other_customer::text || '@example.invalid');
  INSERT INTO public.subscription_packages(name,price,currency,months,features)
    VALUES (gen_random_uuid()::text, 3199.50,'INR',6,ARRAY['Inbox']) RETURNING * INTO plan;
  PERFORM set_config('ci.plan',plan.id::text,true);
  PERFORM set_config('ci.first',(SELECT account_id::text FROM public.profiles WHERE user_id=customer),true);
  PERFORM set_config('ci.second',(SELECT account_id::text FROM public.profiles WHERE user_id=other_customer),true);
  INSERT INTO public.subscription_terms(account_id,package_id,starts_on,expires_on,snapshot)
    VALUES (current_setting('ci.first')::uuid,plan.id,(now() AT TIME ZONE 'UTC')::date - 30,
            (now() AT TIME ZONE 'UTC')::date,to_jsonb(plan));
END $$;

SET LOCAL ROLE service_role;
DO $$
DECLARE
  workspace uuid := current_setting('ci.first')::uuid;
  second_workspace uuid := current_setting('ci.second')::uuid;
  actor uuid := gen_random_uuid();
  today date := (now() AT TIME ZONE 'UTC')::date;
  plan public.subscription_packages%ROWTYPE;
  original public.subscription_terms%ROWTYPE;
  trial public.subscription_terms%ROWTYPE;
  paid public.subscription_terms%ROWTYPE;
  policy jsonb;
BEGIN
  SELECT * INTO STRICT plan FROM public.subscription_packages WHERE id=current_setting('ci.plan')::uuid;
  SELECT * INTO STRICT original FROM public.subscription_terms WHERE account_id=workspace;
  IF original.is_trial OR EXISTS(SELECT 1 FROM public.subscription_terms WHERE account_id=second_workspace)
  THEN RAISE EXCEPTION 'Implicit trial or booking'; END IF;

  FOREACH policy IN ARRAY ARRAY['{}'::jsonb,'{"trial_days":0}','{"trial_days":9007199254740991}'] LOOP
    UPDATE public.subscription_packages SET commercial_policies=policy,revision=gen_random_uuid()
      WHERE id=plan.id RETURNING * INTO plan;
    BEGIN
      PERFORM public.assign_subscription_trial(workspace,plan.id,plan.revision,original.id,actor);
      RAISE EXCEPTION 'Invalid trial duration accepted';
    EXCEPTION WHEN SQLSTATE 'P7803' THEN NULL;
    END;
  END LOOP;
  UPDATE public.subscription_packages SET commercial_policies='{"trial_days":14}',revision=gen_random_uuid(),
    capacity_limits='{"max_users":3}',feature_permissions='{"shared_inbox":true}',available=false
    WHERE id=plan.id RETURNING * INTO plan;
  BEGIN
    PERFORM public.assign_subscription_trial(workspace,plan.id,plan.revision,original.id,actor);
    RAISE EXCEPTION 'Unavailable package accepted';
  EXCEPTION WHEN SQLSTATE 'P7202' THEN NULL;
  END;
  UPDATE public.subscription_packages SET available=true,revision=gen_random_uuid()
    WHERE id=plan.id RETURNING * INTO plan;
  BEGIN
    PERFORM public.assign_subscription_trial(workspace,plan.id,gen_random_uuid(),original.id,actor);
    RAISE EXCEPTION 'Stale revision accepted';
  EXCEPTION WHEN SQLSTATE 'P7202' THEN NULL;
  END;

  PERFORM public.assign_subscription_trial(workspace,plan.id,plan.revision,original.id,actor);
  SELECT * INTO STRICT trial FROM public.subscription_terms WHERE account_id=workspace AND is_trial;
  IF trial.starts_on <> today OR trial.expires_on <> today+14 OR trial.snapshot IS DISTINCT FROM to_jsonb(plan)
  THEN RAISE EXCEPTION 'Trial dates or snapshot incorrect'; END IF;
  BEGIN
    PERFORM public.add_subscription_term(workspace,plan.id,plan.revision,original.id,actor);
    RAISE EXCEPTION 'Stale paid assignment accepted';
  EXCEPTION WHEN SQLSTATE 'P7201' THEN NULL;
  END;
  UPDATE public.subscription_packages SET commercial_policies='{"trial_days":7}',revision=gen_random_uuid()
    WHERE id=plan.id RETURNING * INTO plan;
  PERFORM public.add_subscription_term(workspace,plan.id,plan.revision,trial.id,actor);
  SELECT * INTO STRICT paid FROM public.subscription_terms WHERE account_id=workspace AND starts_on=trial.expires_on;
  IF paid.is_trial OR paid.snapshot IS DISTINCT FROM to_jsonb(plan)
     OR NOT EXISTS (SELECT 1 FROM public.subscription_terms t WHERE t=original)
     OR NOT EXISTS (SELECT 1 FROM public.subscription_terms t WHERE t=trial)
  THEN RAISE EXCEPTION 'Conversion altered booked terms'; END IF;
  BEGIN
    PERFORM public.assign_subscription_trial(workspace,plan.id,plan.revision,paid.id,actor);
    RAISE EXCEPTION 'Repeat trial accepted';
  EXCEPTION WHEN SQLSTATE 'P7801' THEN NULL;
  END;

  PERFORM public.add_subscription_term(second_workspace,plan.id,plan.revision,NULL,actor);
  SELECT * INTO STRICT paid FROM public.subscription_terms WHERE account_id=second_workspace;
  BEGIN
    PERFORM public.assign_subscription_trial(second_workspace,plan.id,plan.revision,paid.id,actor);
    RAISE EXCEPTION 'Overlapping trial accepted';
  EXCEPTION WHEN SQLSTATE 'P7802' THEN NULL;
  END;
END $$;
ROLLBACK;
