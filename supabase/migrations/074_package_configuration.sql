-- 072 snapshots the entire package row with to_jsonb(plan). New terms
-- include these objects automatically. Leave all existing terms untouched.
CREATE OR REPLACE FUNCTION public.valid_package_configuration(section text, config jsonb)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE STRICT SET search_path = ''
AS $$
DECLARE
  k text;
  v jsonb;
  n numeric;
BEGIN
  IF jsonb_typeof(config) <> 'object' THEN RETURN false; END IF;
  FOR k, v IN SELECT * FROM jsonb_each(config) LOOP
    IF section = 'capacity_limits' AND k IN (
      'max_users','max_contacts','max_pipelines','max_automations','max_flows',
      'max_api_keys','max_webhook_endpoints','storage_mb'
    ) OR section = 'monthly_limits' AND k IN (
      'broadcasts','messages','ai_requests','api_requests'
    ) THEN
      IF v = 'null'::jsonb THEN CONTINUE; END IF;
      IF jsonb_typeof(v) <> 'number' THEN RETURN false; END IF;
      n := v::numeric;
      IF n <> trunc(n) OR n < 0 OR n > 9007199254740991 THEN RETURN false; END IF;
    ELSIF section = 'feature_permissions' AND k IN (
      'broadcasts','automations','flows','ai_assistant','ai_auto_reply',
      'knowledge_base','public_api','webhooks','contact_import','contact_export','advanced_reports'
    ) THEN
      IF jsonb_typeof(v) <> 'boolean' THEN RETURN false; END IF;
    ELSIF section = 'commercial_policies' THEN
      CASE
        WHEN k IN ('trial_days','grace_period_days') THEN
          IF jsonb_typeof(v) <> 'number' THEN RETURN false; END IF;
          n := v::numeric;
          IF n <> trunc(n) OR n < 0 OR n > 9007199254740991 THEN RETURN false; END IF;
        WHEN k IN ('allow_early_renewal','allow_upgrade','allow_downgrade') THEN
          IF jsonb_typeof(v) <> 'boolean' THEN RETURN false; END IF;
        WHEN k = 'expiry_action' THEN
          IF v NOT IN ('"continue"','"read_only"','"suspend"') THEN RETURN false; END IF;
        WHEN k = 'support_level' THEN
          IF v NOT IN ('"standard"','"priority"','"dedicated"') THEN RETURN false; END IF;
        ELSE RETURN false;
      END CASE;
    ELSE RETURN false;
    END IF;
  END LOOP;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.valid_package_configuration(text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.valid_package_configuration(text,jsonb) TO service_role;

ALTER TABLE public.subscription_packages
  ADD COLUMN IF NOT EXISTS capacity_limits jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (public.valid_package_configuration('capacity_limits', capacity_limits)),
  ADD COLUMN IF NOT EXISTS monthly_limits jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (public.valid_package_configuration('monthly_limits', monthly_limits)),
  ADD COLUMN IF NOT EXISTS feature_permissions jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (public.valid_package_configuration('feature_permissions', feature_permissions)),
  ADD COLUMN IF NOT EXISTS commercial_policies jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (public.valid_package_configuration('commercial_policies', commercial_policies));

NOTIFY pgrst, 'reload schema';
