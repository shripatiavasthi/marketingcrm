-- Private product catalog. A workspace's terms retain the agreed details
-- even when the catalog changes. Dates are UTC, with exclusive end dates.
CREATE TABLE IF NOT EXISTS public.subscription_packages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  revision uuid NOT NULL DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  description text NOT NULL DEFAULT '' CHECK (length(description) <= 300),
  months integer NOT NULL CHECK (months BETWEEN 1 AND 120),
  price numeric(12,2) NOT NULL CHECK (price >= 0 AND price <> 'NaN'),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  features text[] NOT NULL CHECK (cardinality(features) BETWEEN 1 AND 40),
  available boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS subscription_packages_name_term
  ON public.subscription_packages (lower(name), months, currency);

CREATE TABLE IF NOT EXISTS public.subscription_terms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  package_id uuid NOT NULL REFERENCES public.subscription_packages(id),
  snapshot jsonb NOT NULL,
  starts_on date NOT NULL,
  expires_on date NOT NULL CHECK (expires_on > starts_on),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, expires_on)
);
ALTER TABLE public.subscription_packages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_terms ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.subscription_packages, public.subscription_terms FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON public.subscription_packages TO service_role;
GRANT SELECT ON public.subscription_terms TO service_role;

CREATE OR REPLACE FUNCTION public.add_subscription_term(
  workspace uuid, selected_package uuid, expected_revision uuid,
  previous_term uuid, product_owner uuid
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
  INSERT INTO public.subscription_terms(account_id, package_id, snapshot, starts_on, expires_on)
    VALUES (workspace, plan.id, to_jsonb(plan), start_date, end_date);
  RETURN end_date;
END;
$$;
REVOKE ALL ON FUNCTION public.add_subscription_term(uuid,uuid,uuid,uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.add_subscription_term(uuid,uuid,uuid,uuid,uuid) TO service_role;
NOTIFY pgrst, 'reload schema';
