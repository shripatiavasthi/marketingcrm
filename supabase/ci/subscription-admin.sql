BEGIN;
DO $$
DECLARE
  actor uuid := gen_random_uuid();
  customer uuid := gen_random_uuid();
  client text;
BEGIN
  FOREACH client IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF has_table_privilege(client,'public.subscription_admin_events','SELECT,INSERT,UPDATE,DELETE')
       OR has_table_privilege(client,'public.subscription_admin_state','SELECT,INSERT,UPDATE,DELETE')
       OR has_function_privilege(client,'public.record_subscription_admin_event(uuid,uuid,integer,text,text,text)','EXECUTE')
    THEN RAISE EXCEPTION 'Unauthorized subscription controls for %', client; END IF;
  END LOOP;
  IF has_table_privilege('service_role','public.subscription_admin_events','INSERT,UPDATE,DELETE,TRUNCATE')
  THEN RAISE EXCEPTION 'History can be edited directly'; END IF;
  INSERT INTO auth.users(id,email) VALUES
    (actor,actor::text || '@example.invalid'),(customer,customer::text || '@example.invalid');
  INSERT INTO public.account_invitations(account_id,token_hash,role,expires_at)
    SELECT account_id,actor::text,'agent',now()+interval '1 day' FROM public.profiles WHERE user_id=actor;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',customer,'role','authenticated')::text,true);
  PERFORM set_config('ci.actor',actor::text,true);
  PERFORM set_config('ci.workspace',(SELECT account_id::text FROM public.profiles WHERE user_id=customer),true);
  PERFORM set_config('ci.personal',(SELECT account_id::text FROM public.profiles WHERE user_id=actor),true);
END $$;

SET LOCAL ROLE service_role;
DO $$
DECLARE
  workspace uuid := current_setting('ci.workspace')::uuid;
  actor uuid := current_setting('ci.actor')::uuid;
  personal uuid := current_setting('ci.personal')::uuid;
BEGIN
  BEGIN
    PERFORM public.record_subscription_admin_event(personal,actor,0,'suspend','reason',NULL);
    RAISE EXCEPTION 'Accepted product owner workspace' USING ERRCODE='P7799';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN NULL;
  END;
  BEGIN
    PERFORM public.record_subscription_admin_event(workspace,actor,0,'suspend','  ',NULL);
    RAISE EXCEPTION 'Missing reason accepted';
  EXCEPTION WHEN SQLSTATE '22023' THEN NULL;
  END;
  PERFORM public.record_subscription_admin_event(workspace,actor,0,'note',NULL,'before assignment');
END $$;

SET LOCAL ROLE authenticated;
DO $$
BEGIN
  BEGIN
    PERFORM public.redeem_invitation(current_setting('ci.actor'));
    RAISE EXCEPTION 'Invitation discarded administrative history';
  EXCEPTION WHEN unique_violation THEN
    IF SQLERRM NOT LIKE 'Your account already contains data%' THEN RAISE; END IF;
  END;
END $$;

SET LOCAL ROLE service_role;
DO $$
DECLARE
  workspace uuid := current_setting('ci.workspace')::uuid;
  actor uuid := current_setting('ci.actor')::uuid;
  personal uuid := current_setting('ci.personal')::uuid;
  plan public.subscription_packages%ROWTYPE;
  booked public.subscription_terms%ROWTYPE;
BEGIN
  INSERT INTO public.subscription_packages(name,months,currency,price,features)
    VALUES (gen_random_uuid()::text,6,'INR',99,ARRAY['Inbox']) RETURNING * INTO plan;
  PERFORM public.add_subscription_term(workspace,plan.id,plan.revision,NULL,actor);
  SELECT * INTO STRICT booked FROM public.subscription_terms WHERE account_id=workspace;
  PERFORM public.record_subscription_admin_event(workspace,actor,1,'suspend','review','initial');
  BEGIN
    PERFORM public.record_subscription_admin_event(workspace,actor,1,'reactivate',NULL,NULL);
    RAISE EXCEPTION 'Stale change accepted';
  EXCEPTION WHEN SQLSTATE 'P7701' THEN NULL;
  END;
  PERFORM public.record_subscription_admin_event(workspace,actor,2,'note',NULL,'follow up');
  PERFORM public.add_subscription_term(workspace,plan.id,plan.revision,booked.id,actor);
  IF NOT EXISTS (SELECT 1 FROM public.subscription_admin_state
    WHERE account_id=workspace AND version=3 AND suspended AND reason='review')
  THEN RAISE EXCEPTION 'Note or renewal cleared suspension'; END IF;
  PERFORM public.record_subscription_admin_event(workspace,actor,3,'reactivate',NULL,'resolved');
  IF NOT EXISTS (SELECT 1 FROM public.subscription_admin_state
    WHERE account_id=workspace AND version=4 AND NOT suspended AND reason IS NULL)
    OR EXISTS (SELECT 1 FROM public.subscription_admin_state WHERE account_id=personal)
    OR (SELECT count(*) FROM public.subscription_admin_events WHERE account_id=workspace AND actor_id=actor AND created_at IS NOT NULL) <> 4
    OR NOT EXISTS (SELECT 1 FROM public.subscription_admin_events WHERE account_id=workspace AND version=2 AND reason='review' AND notes='initial')
  THEN RAISE EXCEPTION 'Incorrect state or audit trail'; END IF;
  IF (SELECT count(*) FROM public.subscription_terms WHERE account_id=workspace) <> 2
    OR NOT EXISTS (SELECT 1 FROM public.subscription_terms t WHERE t = booked)
  THEN RAISE EXCEPTION 'Administrative operation changed coverage'; END IF;
END $$;
ROLLBACK;
