-- Throwaway account, catalog entry and two terms. Run after migration 076.
BEGIN;
DO $$
DECLARE
  owner_id uuid := gen_random_uuid();
  client_role text;
BEGIN
  FOREACH client_role IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF has_table_privilege(client_role,'public.subscription_packages','SELECT,INSERT,UPDATE,DELETE')
       OR has_table_privilege(client_role,'public.subscription_terms','SELECT,INSERT,UPDATE,DELETE')
       OR has_function_privilege(client_role,'public.add_subscription_term(uuid,uuid,uuid,uuid,uuid)','EXECUTE')
    THEN RAISE EXCEPTION 'Unexpected package access for %', client_role; END IF;
  END LOOP;
  IF has_table_privilege('service_role','public.subscription_terms','INSERT,UPDATE,DELETE,TRUNCATE')
     OR has_table_privilege('service_role','public.subscription_packages','DELETE,TRUNCATE')
  THEN RAISE EXCEPTION 'Unexpected service role write access'; END IF;
  INSERT INTO auth.users(id, email) VALUES (owner_id, owner_id::text || '@example.invalid');
  PERFORM set_config('ci.package_account',
    (SELECT account_id::text FROM public.profiles WHERE user_id = owner_id), true);
END $$;

SET LOCAL ROLE service_role;
DO $$
DECLARE
  workspace uuid := current_setting('ci.package_account')::uuid;
  platform uuid := gen_random_uuid();
  plan public.subscription_packages%ROWTYPE;
  first_term public.subscription_terms%ROWTYPE;
  renewal public.subscription_terms%ROWTYPE;
  invalid record;
BEGIN
  INSERT INTO public.subscription_packages(name, description, months, currency, price, features)
    VALUES (gen_random_uuid()::text, 'Original description', 6, 'INR', 2999.25, ARRAY['Original feature'])
    RETURNING * INTO plan;
  IF plan.capacity_limits <> '{}' OR plan.monthly_limits <> '{}'
     OR plan.feature_permissions <> '{}' OR plan.commercial_policies <> '{}' THEN
    RAISE EXCEPTION 'Expected empty configuration defaults';
  END IF;
  FOR invalid IN SELECT * FROM (VALUES
    ('capacity_limits','[]'), ('capacity_limits','{"max_users":-1}'),
    ('capacity_limits','{"max_whatsapp_numbers":-2}'), ('monthly_limits','{"ai_credits":-1}'),
    ('monthly_limits','{"messages":1.2}'), ('monthly_limits','{"messages":"5"}'),
    ('feature_permissions','{"mcp_access":"true"}'), ('feature_permissions','{"branding":1}'),
    ('feature_permissions','{"flows":null}'), ('feature_permissions','{"unknown":true}'),
    ('commercial_policies','{"expiry_action":"invalid"}'), ('commercial_policies','{"trial_days":false}')
  ) AS cases(section, value) LOOP
    BEGIN
      EXECUTE format('UPDATE public.subscription_packages SET %I=$1 WHERE id=$2',invalid.section)
        USING invalid.value::jsonb, plan.id;
      RAISE EXCEPTION 'Accepted invalid %',invalid.section;
    EXCEPTION WHEN check_violation THEN NULL;
    END;
  END LOOP;

  UPDATE public.subscription_packages SET
    capacity_limits='{"max_users":0,"storage_mb":null,"max_whatsapp_numbers":1,
      "max_contacts":100,"max_pipelines":2,"max_active_automations":3}',
    monthly_limits='{"broadcasts":3,"messages":100,"broadcast_recipients":400,
      "automation_executions":500,"api_requests":1000,"ai_credits":null,"webhook_deliveries":0}',
    feature_permissions='{"flows":false,"mcp_access":true,"branding":false,"shared_inbox":true,
      "scheduled_campaigns":false,"analytics":true,"broadcast_import":true,"broadcast_export":false}',
    commercial_policies='{"allow_early_renewal":false,"grace_period_days":5,"expiry_action":"read_only"}',
    revision=gen_random_uuid()
    WHERE id=plan.id RETURNING * INTO plan;
  PERFORM public.add_subscription_term(workspace,plan.id,plan.revision,NULL,platform);
  SELECT * INTO STRICT first_term FROM public.subscription_terms WHERE account_id=workspace;
  IF first_term.snapshot IS DISTINCT FROM to_jsonb(plan) THEN RAISE EXCEPTION 'Assignment lost configuration'; END IF;

  UPDATE public.subscription_packages SET
    capacity_limits='{"max_users":10}', monthly_limits='{"broadcasts":null}',
    feature_permissions='{"flows":true}', commercial_policies='{"support_level":"priority"}',
    revision=gen_random_uuid()
    WHERE id=plan.id RETURNING * INTO plan;
  BEGIN
    PERFORM public.add_subscription_term(workspace,plan.id,(first_term.snapshot->>'revision')::uuid,first_term.id,platform);
    RAISE EXCEPTION 'Accepted a stale package revision';
  EXCEPTION WHEN SQLSTATE 'P7202' THEN NULL;
  END;
  PERFORM public.add_subscription_term(workspace,plan.id,plan.revision,first_term.id,platform);
  SELECT * INTO STRICT renewal FROM public.subscription_terms WHERE account_id=workspace AND id<>first_term.id;
  IF renewal.snapshot IS DISTINCT FROM to_jsonb(plan) OR renewal.starts_on <> first_term.expires_on
     OR (SELECT snapshot FROM public.subscription_terms WHERE id=first_term.id) IS DISTINCT FROM first_term.snapshot
  THEN RAISE EXCEPTION 'Renewal changed the previous term or lost its own snapshot'; END IF;
  BEGIN
    PERFORM public.add_subscription_term(workspace,plan.id,plan.revision,first_term.id,platform);
    RAISE EXCEPTION 'Accepted a duplicate renewal';
  EXCEPTION WHEN SQLSTATE 'P7201' THEN NULL;
  END;

  UPDATE public.subscription_packages SET available=false, revision=gen_random_uuid()
    WHERE id=plan.id RETURNING * INTO plan;
  BEGIN
    PERFORM public.add_subscription_term(workspace,plan.id,plan.revision,renewal.id,platform);
    RAISE EXCEPTION 'Accepted a retired package';
  EXCEPTION WHEN SQLSTATE 'P7202' THEN NULL;
  END;
  IF (SELECT snapshot FROM public.subscription_terms WHERE id=first_term.id) IS DISTINCT FROM first_term.snapshot
     OR (SELECT snapshot FROM public.subscription_terms WHERE id=renewal.id) IS DISTINCT FROM renewal.snapshot
  THEN RAISE EXCEPTION 'Retirement changed booked terms'; END IF;
END $$;
ROLLBACK;
