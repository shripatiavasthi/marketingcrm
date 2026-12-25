BEGIN;
DO $$
DECLARE
  actor uuid := gen_random_uuid();
  customer uuid := gen_random_uuid();
  client text;
  other uuid := gen_random_uuid();
BEGIN
  FOREACH client IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF has_table_privilege(client,'public.subscription_activity','SELECT,INSERT,UPDATE,DELETE')
       OR has_function_privilege(client,'public.add_subscription_term(uuid,uuid,uuid,uuid,uuid,text)','EXECUTE')
       OR has_function_privilege(client,'public.assign_subscription_trial(uuid,uuid,uuid,uuid,uuid,text)','EXECUTE')
    THEN RAISE EXCEPTION 'Unauthorized activity access for %',client; END IF;
  END LOOP;
  INSERT INTO auth.users(id,email) VALUES
    (actor,actor::text || '@example.invalid'),(customer,customer::text || '@example.invalid'),
    (other,other::text || '@example.invalid');
  PERFORM set_config('ci.actor',actor::text,true);
  PERFORM set_config('ci.workspace',(SELECT account_id::text FROM public.profiles WHERE user_id=customer),true);
  PERFORM set_config('ci.other',(SELECT account_id::text FROM public.profiles WHERE user_id=other),true);
END $$;

SET LOCAL ROLE service_role;
DO $$
DECLARE
  actor uuid := current_setting('ci.actor')::uuid;
  workspace uuid := current_setting('ci.workspace')::uuid;
  other uuid := current_setting('ci.other')::uuid;
  plan public.subscription_packages%ROWTYPE;
  trial_id uuid;
  paid_id uuid;
BEGIN
  INSERT INTO public.subscription_packages(name,price,months,currency,features,commercial_policies)
    VALUES (gen_random_uuid()::text,100,6,'INR',ARRAY['Inbox'],'{"trial_days":14}') RETURNING * INTO plan;
  PERFORM public.record_subscription_admin_event(workspace,actor,0,'note',NULL,'Before booking');
  PERFORM public.assign_subscription_trial(workspace,plan.id,plan.revision,NULL,actor,'Evaluate');
  SELECT id INTO STRICT trial_id FROM public.subscription_terms WHERE account_id=workspace AND is_trial;
  PERFORM public.add_subscription_term(workspace,plan.id,plan.revision,trial_id,actor,'Convert');
  SELECT id INTO STRICT paid_id FROM public.subscription_terms WHERE account_id=workspace AND NOT is_trial;
  PERFORM public.add_subscription_term(workspace,plan.id,plan.revision,paid_id,actor,'Extend');
  PERFORM public.record_subscription_admin_event(workspace,actor,1,'suspend','Review','Contact owner');
  PERFORM public.record_subscription_admin_event(workspace,actor,2,'note',NULL,'Confirmed');
  PERFORM public.record_subscription_admin_event(workspace,actor,3,'reactivate',NULL,'Resolved');
  PERFORM public.add_subscription_term(other,plan.id,plan.revision,NULL,actor);
  UPDATE public.subscription_packages SET name=gen_random_uuid()::text WHERE id=plan.id;

  IF (SELECT count(*) FROM public.subscription_activity WHERE account_id=workspace) <> 7
     OR (SELECT count(DISTINCT event_id) FROM public.subscription_activity WHERE account_id=workspace) <> 7
     OR EXISTS (SELECT 1 FROM public.subscription_activity WHERE account_id=workspace
       AND (actor_id IS DISTINCT FROM actor OR created_at IS NULL
         OR (subscription_term_id IS NOT NULL AND package_name IS DISTINCT FROM plan.name)))
     OR NOT EXISTS (SELECT 1 FROM public.subscription_activity WHERE account_id=other
       AND action='assignment' AND actor_id=actor AND reason IS NULL)
  THEN RAISE EXCEPTION 'Activity count, actor, snapshot or isolation mismatch'; END IF;

  IF EXISTS (
    SELECT * FROM (VALUES
      ('note','Before booking',NULL::uuid,NULL::text),
      ('trial','Evaluate',trial_id,NULL),
      ('assignment','Convert',paid_id,NULL),
      ('suspend','Review',trial_id,'Contact owner'),
      ('note','Confirmed',trial_id,NULL),
      ('reactivate','Resolved',trial_id,NULL)
    ) expected
    EXCEPT SELECT action,reason,subscription_term_id,notes FROM public.subscription_activity WHERE account_id=workspace
  ) OR NOT EXISTS (SELECT 1 FROM public.subscription_activity WHERE account_id=workspace AND action='renewal'
                    AND reason='Extend' AND subscription_term_id NOT IN (trial_id,paid_id))
  THEN RAISE EXCEPTION 'Incorrect activity or term reference'; END IF;

  BEGIN
    PERFORM public.record_subscription_admin_event(workspace,actor,4,'note',NULL,'Rolled back');
    RAISE EXCEPTION 'Simulated rollback' USING ERRCODE='P7901';
  EXCEPTION WHEN SQLSTATE 'P7901' THEN NULL;
  END;
  IF EXISTS (SELECT 1 FROM public.subscription_activity WHERE account_id=workspace AND reason='Rolled back')
     OR (SELECT version FROM public.subscription_admin_state WHERE account_id=workspace) <> 4
  THEN RAISE EXCEPTION 'Partial administrative change'; END IF;
END $$;
ROLLBACK;
