-- Attach metadata to the original booking, without backfilling historical facts.
ALTER TABLE public.subscription_terms
  ADD COLUMN IF NOT EXISTS actor_id uuid,
  ADD COLUMN IF NOT EXISTS reason text CHECK (length(btrim(reason)) BETWEEN 1 AND 500);

-- Preserve the booking checks from 072 and 078. The five-argument entry
-- points below delegate to the same implementation for older clients.
CREATE OR REPLACE FUNCTION public.add_subscription_term(
  workspace uuid, selected_package uuid, expected_revision uuid,
  previous_term uuid, product_owner uuid, booking_reason text
) RETURNS date LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  plan public.subscription_packages%ROWTYPE;
  last_term public.subscription_terms%ROWTYPE;
  start_date date;
  end_date date;
BEGIN
  -- Serialize renewals and reject stale forms, including double submissions.
  PERFORM 1 FROM public.accounts a
    WHERE a.id = workspace AND a.owner_user_id <> product_owner
      AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = a.owner_user_id
        AND p.account_id = workspace AND p.account_role = 'owner')
    FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invalid workspace'; END IF;

  SELECT * INTO last_term FROM public.subscription_terms
    WHERE account_id = workspace ORDER BY expires_on DESC LIMIT 1;
  IF last_term.id IS DISTINCT FROM previous_term THEN
    RAISE EXCEPTION 'Subscription has changed' USING ERRCODE = 'P7201';
  END IF;
  SELECT * INTO plan FROM public.subscription_packages
    WHERE id = selected_package AND revision = expected_revision AND available FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Package has changed' USING ERRCODE = 'P7202'; END IF;

  start_date := greatest((now() AT TIME ZONE 'UTC')::date, last_term.expires_on);
  end_date := (start_date + make_interval(months => plan.months))::date;
  INSERT INTO public.subscription_terms(account_id, package_id, snapshot, starts_on, expires_on, actor_id, reason, created_at)
    VALUES (workspace, plan.id, to_jsonb(plan), start_date, end_date, product_owner, nullif(btrim(booking_reason), ''), clock_timestamp());
  RETURN end_date;
END;
$$;
REVOKE ALL ON FUNCTION public.add_subscription_term(uuid,uuid,uuid,uuid,uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.add_subscription_term(uuid,uuid,uuid,uuid,uuid,text) TO service_role;

CREATE OR REPLACE FUNCTION public.add_subscription_term(
  workspace uuid, selected_package uuid, expected_revision uuid,
  previous_term uuid, product_owner uuid
) RETURNS date LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $$
  SELECT public.add_subscription_term($1,$2,$3,$4,$5,NULL::text);
$$;
REVOKE ALL ON FUNCTION public.add_subscription_term(uuid,uuid,uuid,uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.add_subscription_term(uuid,uuid,uuid,uuid,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.assign_subscription_trial(
  workspace uuid, selected_package uuid, expected_revision uuid,
  previous_term uuid, product_owner uuid, booking_reason text
) RETURNS date LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  plan public.subscription_packages%ROWTYPE;
  last_term public.subscription_terms%ROWTYPE;
  start_date date := (now() AT TIME ZONE 'UTC')::date;
  end_date date;
  days numeric;
BEGIN
  -- Serialize with add_subscription_term in both booking orders.
  PERFORM 1 FROM public.accounts a
    WHERE a.id = workspace AND a.owner_user_id <> product_owner
      AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = a.owner_user_id
        AND p.account_id = workspace AND p.account_role = 'owner')
    FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invalid workspace'; END IF;

  IF EXISTS (SELECT 1 FROM public.subscription_terms WHERE account_id = workspace AND is_trial) THEN
    RAISE EXCEPTION 'Trial already used' USING ERRCODE = 'P7801';
  END IF;
  SELECT * INTO last_term FROM public.subscription_terms
    WHERE account_id = workspace ORDER BY expires_on DESC LIMIT 1;
  IF last_term.id IS DISTINCT FROM previous_term THEN
    RAISE EXCEPTION 'Subscription has changed' USING ERRCODE = 'P7201';
  END IF;
  IF last_term.expires_on > start_date THEN
    RAISE EXCEPTION 'Existing or scheduled coverage' USING ERRCODE = 'P7802';
  END IF;

  SELECT * INTO plan FROM public.subscription_packages
    WHERE id = selected_package AND revision = expected_revision AND available FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Package has changed' USING ERRCODE = 'P7202'; END IF;

  -- The package validator guarantees whole days. Keep UTC dates representable
  -- in the YYYY-MM-DD format used for subscription comparisons.
  days := (plan.commercial_policies->>'trial_days')::numeric;
  IF days IS NULL OR days <= 0 OR days > DATE '9999-12-31' - start_date THEN
    RAISE EXCEPTION 'Invalid trial duration' USING ERRCODE = 'P7803';
  END IF;
  end_date := start_date + days::integer;
  INSERT INTO public.subscription_terms(account_id, package_id, snapshot, starts_on, expires_on, is_trial, actor_id, reason, created_at)
    VALUES (workspace, plan.id, to_jsonb(plan), start_date, end_date, true, product_owner, nullif(btrim(booking_reason), ''), clock_timestamp());
  RETURN end_date;
END;
$$;
REVOKE ALL ON FUNCTION public.assign_subscription_trial(uuid,uuid,uuid,uuid,uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assign_subscription_trial(uuid,uuid,uuid,uuid,uuid,text) TO service_role;

CREATE OR REPLACE FUNCTION public.assign_subscription_trial(
  workspace uuid, selected_package uuid, expected_revision uuid,
  previous_term uuid, product_owner uuid
) RETURNS date LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $$
  SELECT public.assign_subscription_trial($1,$2,$3,$4,$5,NULL::text);
$$;
REVOKE ALL ON FUNCTION public.assign_subscription_trial(uuid,uuid,uuid,uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assign_subscription_trial(uuid,uuid,uuid,uuid,uuid) TO service_role;

-- The account lock already held by record_subscription_admin_event serializes
-- changes with bookings. Capture the relevant term at insert time, including
-- lapsed coverage but excluding prepaid terms that have not started.
ALTER TABLE public.subscription_admin_events
  ADD COLUMN IF NOT EXISTS subscription_term_id uuid REFERENCES public.subscription_terms(id);

CREATE OR REPLACE FUNCTION public.link_subscription_admin_term()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  SELECT id INTO NEW.subscription_term_id FROM public.subscription_terms
    WHERE account_id = NEW.account_id
      AND starts_on <= (NEW.created_at AT TIME ZONE 'UTC')::date
    ORDER BY expires_on DESC LIMIT 1;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.link_subscription_admin_term() FROM PUBLIC, anon, authenticated, service_role;
DROP TRIGGER IF EXISTS link_subscription_admin_term ON public.subscription_admin_events;
CREATE TRIGGER link_subscription_admin_term BEFORE INSERT ON public.subscription_admin_events
  FOR EACH ROW EXECUTE FUNCTION public.link_subscription_admin_term();

-- The first ordinary booking and conversion from a trial are assignments.
-- Administrative notes retain the standing suspension reason in the state
-- table, but it is not the reason for submitting an unrelated note.
CREATE OR REPLACE VIEW public.subscription_activity WITH (security_invoker = true) AS
SELECT t.account_id, 'term:' || t.id::text AS event_id, t.id AS subscription_term_id,
  CASE WHEN t.is_trial THEN 'trial'
       WHEN lag(t.is_trial) OVER (PARTITION BY t.account_id ORDER BY t.expires_on) IS FALSE
       THEN 'renewal' ELSE 'assignment' END AS action,
  t.actor_id, t.created_at, t.reason, NULL::text AS notes,
  t.snapshot->>'name' AS package_name, t.starts_on, t.expires_on
FROM public.subscription_terms t
UNION ALL
SELECT e.account_id, 'admin:' || e.account_id::text || ':' || e.version::text,
  e.subscription_term_id, e.action, e.actor_id, e.created_at,
  CASE WHEN e.action = 'suspend' THEN e.reason ELSE e.notes END,
  CASE WHEN e.action = 'suspend' THEN e.notes END,
  t.snapshot->>'name', t.starts_on, t.expires_on
FROM public.subscription_admin_events e
LEFT JOIN public.subscription_terms t ON t.account_id = e.account_id AND t.id = e.subscription_term_id;

REVOKE ALL ON public.subscription_activity FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.subscription_activity TO service_role;
NOTIFY pgrst, 'reload schema';
