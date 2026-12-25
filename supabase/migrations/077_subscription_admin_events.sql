-- One append-only history per workspace. The most recent event carries the
-- administrative state independently of purchased coverage.
CREATE TABLE IF NOT EXISTS public.subscription_admin_events (
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  version integer NOT NULL CHECK (version > 0),
  action text NOT NULL CHECK (action IN ('suspend','reactivate','note')),
  suspended boolean NOT NULL,
  reason text,
  notes text,
  -- Preserve attribution if the operator's Auth identity is later removed.
  actor_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (account_id, version),
  CHECK (CASE WHEN suspended THEN reason IS NOT NULL AND length(btrim(reason)) BETWEEN 1 AND 500
              ELSE reason IS NULL END),
  CHECK (notes IS NULL OR length(btrim(notes)) BETWEEN 1 AND 2000),
  CHECK ((action = 'note' AND notes IS NOT NULL) OR
         (action = 'suspend' AND suspended) OR (action = 'reactivate' AND NOT suspended))
);

ALTER TABLE public.subscription_admin_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.subscription_admin_events FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.subscription_admin_events TO service_role;

CREATE OR REPLACE VIEW public.subscription_admin_state WITH (security_invoker = true) AS
  SELECT DISTINCT ON (account_id) account_id, version, suspended, reason
  FROM public.subscription_admin_events ORDER BY account_id, version DESC;
REVOKE ALL ON public.subscription_admin_state FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.subscription_admin_state TO service_role;

CREATE OR REPLACE FUNCTION public.record_subscription_admin_event(
  p_account_id uuid, p_actor_id uuid, p_expected_version integer,
  p_action text, p_reason text, p_notes text
) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  prior public.subscription_admin_events%ROWTYPE;
  next_suspended boolean;
  next_reason text := nullif(btrim(p_reason), '');
  note text := nullif(btrim(p_notes), '');
BEGIN
  -- Only the verified server operation supplies the configured product owner.
  PERFORM 1 FROM public.accounts a
    WHERE a.id = p_account_id AND a.owner_user_id <> p_actor_id
      AND EXISTS (SELECT 1 FROM auth.users WHERE id = p_actor_id)
    FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invalid workspace or actor'; END IF;

  SELECT * INTO prior FROM public.subscription_admin_events
    WHERE account_id = p_account_id ORDER BY version DESC LIMIT 1;
  IF p_expected_version IS DISTINCT FROM coalesce(prior.version, 0) THEN
    RAISE EXCEPTION 'Administrative state changed' USING ERRCODE = 'P7701';
  END IF;

  next_suspended := coalesce(prior.suspended, false);
  IF p_action = 'suspend' AND NOT next_suspended AND next_reason IS NOT NULL THEN
    next_suspended := true;
  ELSIF p_action = 'reactivate' AND next_suspended AND next_reason IS NULL THEN
    next_suspended := false;
  ELSIF p_action = 'note' AND note IS NOT NULL AND next_reason IS NULL THEN
    next_reason := prior.reason;
  ELSE
    RAISE EXCEPTION 'Invalid administrative action' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.subscription_admin_events
    (account_id, version, action, suspended, reason, notes, actor_id)
  VALUES (p_account_id, p_expected_version + 1, p_action, next_suspended, next_reason, note, p_actor_id);
  RETURN p_expected_version + 1;
END;
$$;
REVOKE ALL ON FUNCTION public.record_subscription_admin_event(uuid,uuid,integer,text,text,text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_subscription_admin_event(uuid,uuid,integer,text,text,text)
  TO service_role;

-- Preserve 073's checks and protect administrative history on invitation redemption.
CREATE OR REPLACE FUNCTION public.redeem_invitation(
  p_token_hash TEXT
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_inv account_invitations%ROWTYPE;
  v_old_account_id UUID;
  v_old_account_owner UUID;
  v_has_other_members BOOLEAN;
  v_has_data BOOLEAN;
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_inv
  FROM account_invitations
  WHERE token_hash = p_token_hash
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invitation not found' USING ERRCODE = '22023';
  END IF;
  IF v_inv.accepted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Invitation has already been redeemed'
      USING ERRCODE = '22023';
  END IF;
  IF v_inv.expires_at <= NOW() THEN
    RAISE EXCEPTION 'Invitation has expired' USING ERRCODE = '22023';
  END IF;

  SELECT p.account_id, a.owner_user_id
  INTO v_old_account_id, v_old_account_owner
  FROM profiles p
  JOIN accounts a ON a.id = p.account_id
  WHERE p.user_id = v_caller_id
  FOR UPDATE OF p, a;

  IF v_old_account_id IS NULL THEN
    RAISE EXCEPTION 'Caller has no profile' USING ERRCODE = '42501';
  END IF;

  IF v_old_account_id = v_inv.account_id THEN
    RAISE EXCEPTION 'You are already a member of this account'
      USING ERRCODE = '23505';
  END IF;

  IF v_old_account_owner <> v_caller_id THEN
    RAISE EXCEPTION 'You are already in a shared account; sign up with a different email to join this one'
      USING ERRCODE = '23505';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE account_id = v_old_account_id
      AND user_id <> v_caller_id
  ) INTO v_has_other_members;

  IF v_has_other_members THEN
    RAISE EXCEPTION 'Your account has other members; remove them or transfer ownership before joining another account'
      USING ERRCODE = '23505';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM contacts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM conversations WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM broadcasts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automations WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automation_logs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automation_pending_executions WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM flows WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM flow_runs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM pipelines WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM deals WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM message_templates WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM tags WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM custom_fields WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM contact_notes WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM whatsapp_config WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM api_keys WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM webhook_endpoints WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM subscription_terms WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM subscription_admin_events WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM quick_replies WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM notifications WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_configs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_knowledge_documents WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_knowledge_chunks WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_usage_log WHERE account_id = v_old_account_id
    LIMIT 1
  ) INTO v_has_data;

  IF v_has_data THEN
    RAISE EXCEPTION 'Your account already contains data; sign up with a different email to join this one'
      USING ERRCODE = '23505';
  END IF;

  UPDATE profiles
  SET account_id = v_inv.account_id,
      account_role = v_inv.role
  WHERE user_id = v_caller_id;

  UPDATE account_invitations
  SET accepted_at = NOW(),
      accepted_by_user_id = v_caller_id
  WHERE id = v_inv.id;

  DELETE FROM accounts WHERE id = v_old_account_id;

  RETURN v_inv.account_id;
END;
$$;

ALTER FUNCTION public.redeem_invitation(TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.redeem_invitation(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.redeem_invitation(TEXT) TO authenticated;
NOTIFY pgrst, 'reload schema';
