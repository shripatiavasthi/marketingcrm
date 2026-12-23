-- Only the server's service role can read sign-in addresses or delete users.
-- Profile email is user-editable, so never rely on it for identity checks.
CREATE OR REPLACE FUNCTION public.platform_profiles()
RETURNS TABLE(user_id uuid, full_name text, email text, account_id uuid, account_role text, confirmed boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT p.user_id, p.full_name, u.email::text, p.account_id, p.account_role::text,
         u.email_confirmed_at IS NOT NULL
  FROM public.profiles p JOIN auth.users u ON u.id = p.user_id
$$;
REVOKE ALL ON FUNCTION public.platform_profiles() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.platform_profiles() TO service_role;

-- Runs after on_auth_user_created. Only admin-controlled app_metadata
-- can request placement in an existing workspace. Never trust user_metadata.
CREATE OR REPLACE FUNCTION public.finish_platform_signup()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  personal uuid;
  target uuid := (NEW.raw_app_meta_data->>'initial_workspace_id')::uuid;
  member_role public.account_role_enum := NEW.raw_app_meta_data->>'initial_member_role';
BEGIN
  SELECT account_id INTO STRICT personal FROM public.profiles
    WHERE user_id = NEW.id AND account_role = 'owner';
  IF target IS NOT NULL THEN
    IF member_role IS NULL OR member_role NOT IN ('admin','agent','viewer') THEN
      RAISE EXCEPTION 'Invalid initial member role';
    END IF;
    -- Never move an existing account on a later metadata change.
    IF NOT EXISTS (SELECT 1 FROM public.accounts WHERE id = personal
        AND owner_user_id = NEW.id AND created_at = transaction_timestamp()) THEN
      RAISE EXCEPTION 'Expected a new personal workspace';
    END IF;
    UPDATE public.profiles SET account_id = target, account_role = member_role
      WHERE user_id = NEW.id;
    DELETE FROM public.accounts WHERE id = personal AND owner_user_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.finish_platform_signup() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS platform_signup ON auth.users;
CREATE TRIGGER platform_signup AFTER INSERT ON auth.users
  FOR EACH ROW WHEN (NEW.raw_app_meta_data->>'platform_created' = 'true')
  EXECUTE FUNCTION public.finish_platform_signup();

-- GoTrue can populate app_metadata in a second statement during signup.
DROP TRIGGER IF EXISTS platform_signup_metadata ON auth.users;
CREATE TRIGGER platform_signup_metadata AFTER UPDATE OF raw_app_meta_data ON auth.users
  FOR EACH ROW WHEN (NEW.raw_app_meta_data->>'platform_created' = 'true'
    AND OLD.raw_app_meta_data->>'platform_created' IS DISTINCT FROM 'true')
  EXECUTE FUNCTION public.finish_platform_signup();

CREATE OR REPLACE FUNCTION public.sync_profile_login_email()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  UPDATE public.profiles SET email = NEW.email WHERE user_id = NEW.id;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.sync_profile_login_email() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS sync_profile_login_email ON auth.users;
CREATE TRIGGER sync_profile_login_email AFTER UPDATE OF email ON auth.users
  FOR EACH ROW WHEN (NEW.email IS DISTINCT FROM OLD.email AND NEW.email IS NOT NULL)
  EXECUTE FUNCTION public.sync_profile_login_email();

CREATE OR REPLACE FUNCTION public.platform_delete_profile(
  target uuid, expected_account uuid, expected_role text, expected_email text
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  workspace_owner uuid;
  relation_name text;
BEGIN
  PERFORM 1 FROM auth.users WHERE id = target AND email = expected_email FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Identity changed'; END IF;
  SELECT owner_user_id INTO STRICT workspace_owner FROM public.accounts
    WHERE id = expected_account FOR UPDATE;
  PERFORM 1 FROM public.profiles WHERE user_id = target
    AND account_id = expected_account AND account_role::text = expected_role FOR UPDATE;
  IF NOT FOUND OR (target = workspace_owner) <> (expected_role = 'owner') THEN
    RAISE EXCEPTION 'Membership changed';
  END IF;
  IF EXISTS (SELECT 1 FROM storage.objects WHERE owner_id = target::text OR owner = target) THEN
    RAISE EXCEPTION 'Storage owned' USING ERRCODE = 'P7101';
  END IF;
  IF target = workspace_owner THEN
    IF EXISTS (SELECT 1 FROM public.profiles WHERE account_id = expected_account AND user_id <> target) THEN
      RAISE EXCEPTION 'Team still active' USING ERRCODE = 'P7102';
    END IF;
    DELETE FROM public.accounts WHERE id = expected_account;
  END IF;
  -- Legacy author FKs cascade on auth deletion, even in former workspaces.
  FOREACH relation_name IN ARRAY ARRAY[
    'contacts','tags','custom_fields','contact_notes','conversations','whatsapp_config',
    'message_templates','pipelines','deals','broadcasts','automations','automation_logs',
    'automation_pending_executions','flows','flow_runs','quick_replies'
  ] LOOP
    EXECUTE format('UPDATE public.%I AS r SET user_id = a.owner_user_id
      FROM public.accounts a WHERE r.account_id = a.id AND r.user_id = $1', relation_name)
      USING target;
  END LOOP;
  UPDATE public.conversations SET assigned_agent_id = NULL WHERE assigned_agent_id = target;
  DELETE FROM auth.users WHERE id = target;
END;
$$;
REVOKE ALL ON FUNCTION public.platform_delete_profile(uuid,uuid,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.platform_delete_profile(uuid,uuid,text,text) TO service_role;
