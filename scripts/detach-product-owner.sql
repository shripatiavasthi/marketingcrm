-- Run in a transaction as the database administrator after setting
-- SET LOCAL wacrm.product_owner_id = '<SUPER_ADMIN_USER_ID>';
-- This archives only the membership. The login and workspace remain intact.
CREATE SCHEMA IF NOT EXISTS wacrm_private;
REVOKE ALL ON SCHEMA wacrm_private FROM PUBLIC, anon, authenticated;
CREATE TABLE IF NOT EXISTS wacrm_private.archived_memberships (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  profile jsonb NOT NULL,
  archived_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON wacrm_private.archived_memberships FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  target uuid := current_setting('wacrm.product_owner_id')::uuid;
  workspace uuid;
  membership public.profiles%ROWTYPE;
BEGIN
  SELECT id INTO STRICT workspace FROM public.accounts
    WHERE owner_user_id = target FOR UPDATE;
  SELECT * INTO membership FROM public.profiles WHERE user_id = target FOR UPDATE;
  IF NOT FOUND AND EXISTS (
    SELECT FROM wacrm_private.archived_memberships WHERE user_id = target
  ) THEN RETURN; END IF;
  IF membership.account_id IS DISTINCT FROM workspace OR membership.account_role <> 'owner'
     OR EXISTS (SELECT FROM public.profiles WHERE account_id = workspace AND user_id <> target)
     OR EXISTS (SELECT FROM public.deals WHERE assigned_to = membership.id)
     OR EXISTS (SELECT FROM public.account_invitations WHERE account_id = workspace
                AND accepted_at IS NULL AND expires_at > now())
  THEN
    RAISE EXCEPTION 'Use a dedicated product owner login with no teammates, assignments or open invitations';
  END IF;
  INSERT INTO wacrm_private.archived_memberships(user_id, profile)
    VALUES (target, to_jsonb(membership));
  DELETE FROM public.profiles WHERE user_id = target AND account_id = workspace;
END $$;
