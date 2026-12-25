-- Ordinary bookings (including all existing terms) never consume a trial.
-- Keep the same account timeline and the renewal logic from 072.
ALTER TABLE public.subscription_terms
  ADD COLUMN IF NOT EXISTS is_trial boolean NOT NULL DEFAULT false;

CREATE UNIQUE INDEX IF NOT EXISTS subscription_terms_one_trial
  ON public.subscription_terms (account_id) WHERE is_trial;

CREATE OR REPLACE FUNCTION public.assign_subscription_trial(
  workspace uuid, selected_package uuid, expected_revision uuid,
  previous_term uuid, product_owner uuid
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
  INSERT INTO public.subscription_terms(account_id, package_id, snapshot, starts_on, expires_on, is_trial)
    VALUES (workspace, plan.id, to_jsonb(plan), start_date, end_date, true);
  RETURN end_date;
END;
$$;
REVOKE ALL ON FUNCTION public.assign_subscription_trial(uuid,uuid,uuid,uuid,uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assign_subscription_trial(uuid,uuid,uuid,uuid,uuid)
  TO service_role;
NOTIFY pgrst, 'reload schema';
