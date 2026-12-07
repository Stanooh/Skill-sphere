BEGIN;

ALTER TABLE public.account_removal_email_outbox
  ADD COLUMN account_status text NOT NULL DEFAULT 'removed'
    CHECK (account_status IN ('removed', 'indeterminate'));

ALTER TABLE public.account_removal_email_outbox
  DROP CONSTRAINT IF EXISTS account_removal_email_outbox_status_check;

ALTER TABLE public.account_removal_email_outbox
  ADD CONSTRAINT account_removal_email_outbox_status_check
    CHECK (status IN ('pending', 'sending', 'queued', 'failed', 'indeterminate'));

CREATE FUNCTION public.admin_remove_user_with_notification(p_user_id uuid)
RETURNS TABLE (
  account_status text,
  already_removed boolean,
  notification_status text,
  recipient_email text,
  recipient_name text,
  failure_code text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_role text;
  v_recipient_email text;
  v_recipient_name text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Administrator access required' USING ERRCODE = '42501';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(p_user_id::text));

  RETURN QUERY
  SELECT outbox.account_status, true, outbox.status, outbox.recipient_email,
    outbox.recipient_name, outbox.failure_code
  FROM public.account_removal_email_outbox AS outbox
  WHERE outbox.target_user_id = p_user_id;
  IF FOUND THEN
    RETURN;
  END IF;

  SELECT profile.role, NULLIF(btrim(account.email), ''), profile.full_name
  INTO v_role, v_recipient_email, v_recipient_name
  FROM public.profiles AS profile
  JOIN auth.users AS account ON account.id = profile.id
  WHERE profile.id = p_user_id
  FOR UPDATE OF profile;

  IF NOT FOUND THEN
    INSERT INTO public.account_removal_email_outbox (
      target_user_id, status, failure_code, account_status
    )
    VALUES (p_user_id, 'failed', 'account_not_found', 'indeterminate');

    RETURN QUERY
    SELECT outbox.account_status, false, outbox.status, outbox.recipient_email,
      outbox.recipient_name, outbox.failure_code
    FROM public.account_removal_email_outbox AS outbox
    WHERE outbox.target_user_id = p_user_id;
    RETURN;
  END IF;

  IF v_role NOT IN ('learner', 'mentor') THEN
    RETURN QUERY
    SELECT 'not_removed'::text, false, 'not_sent'::text, NULL::text, NULL::text,
      'account_protected'::text;
    RETURN;
  END IF;

  INSERT INTO public.account_removal_email_outbox (
    target_user_id,
    recipient_email,
    recipient_name,
    status,
    failure_code,
    account_status
  )
  VALUES (
    p_user_id,
    v_recipient_email,
    v_recipient_name,
    CASE WHEN v_recipient_email IS NULL THEN 'failed' ELSE 'pending' END,
    CASE WHEN v_recipient_email IS NULL THEN 'missing_recipient' ELSE NULL END,
    'removed'
  );

  DELETE FROM auth.users WHERE id = p_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Account removal could not be committed';
  END IF;

  INSERT INTO public.admin_action_logs(admin_id, action, target_id, target_type)
  VALUES (auth.uid(), 'Removed user account', p_user_id::text, 'user');

  RETURN QUERY
  SELECT outbox.account_status, false, outbox.status, outbox.recipient_email,
    outbox.recipient_name, outbox.failure_code
  FROM public.account_removal_email_outbox AS outbox
  WHERE outbox.target_user_id = p_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_remove_user_with_notification(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_remove_user_with_notification(uuid)
  TO authenticated;

CREATE FUNCTION public.admin_reconcile_account_removal(p_user_id uuid)
RETURNS TABLE (
  account_status text,
  already_removed boolean,
  notification_status text,
  recipient_email text,
  recipient_name text,
  failure_code text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_role text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Administrator access required' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT outbox.account_status, true, outbox.status, outbox.recipient_email,
    outbox.recipient_name, outbox.failure_code
  FROM public.account_removal_email_outbox AS outbox
  WHERE outbox.target_user_id = p_user_id;
  IF FOUND THEN
    RETURN;
  END IF;

  SELECT profile.role
  INTO v_role
  FROM public.profiles AS profile
  JOIN auth.users AS account ON account.id = profile.id
  WHERE profile.id = p_user_id;

  IF FOUND AND v_role IN ('learner', 'mentor') THEN
    RETURN QUERY
    SELECT 'not_removed'::text, false, 'not_sent'::text, NULL::text, NULL::text, NULL::text;
    RETURN;
  END IF;

  IF FOUND AND v_role = 'admin' THEN
    RETURN QUERY
    SELECT 'not_removed'::text, false, 'not_sent'::text, NULL::text, NULL::text,
      'account_protected'::text;
    RETURN;
  END IF;

  RETURN QUERY
  SELECT 'indeterminate'::text, false, 'not_sent'::text, NULL::text, NULL::text,
    'account_state_unavailable'::text;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_reconcile_account_removal(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_reconcile_account_removal(uuid)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_update_account_removal_email(
  p_user_id uuid,
  p_status text,
  p_provider_message_id text DEFAULT NULL,
  p_failure_code text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_current_status text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Administrator access required' USING ERRCODE = '42501';
  END IF;
  IF p_status NOT IN ('sending', 'queued', 'failed', 'indeterminate') THEN
    RAISE EXCEPTION 'Invalid notification status' USING ERRCODE = '22023';
  END IF;

  UPDATE public.account_removal_email_outbox
  SET status = p_status,
    recipient_email = CASE WHEN p_status = 'queued' THEN NULL ELSE recipient_email END,
    recipient_name = CASE WHEN p_status = 'queued' THEN NULL ELSE recipient_name END,
    provider_message_id = CASE
      WHEN p_status = 'queued' THEN left(p_provider_message_id, 255)
      ELSE provider_message_id
    END,
    failure_code = CASE
      WHEN p_status IN ('failed', 'indeterminate') AND p_failure_code ~ '^[a-z0-9_]{1,64}$'
        THEN p_failure_code
      WHEN p_status IN ('failed', 'indeterminate') THEN 'provider_error'
      ELSE NULL
    END,
    updated_at = clock_timestamp()
  WHERE target_user_id = p_user_id
    AND (
      (p_status = 'sending' AND status IN ('pending', 'failed'))
      OR (p_status = 'queued' AND status = 'sending')
      OR (p_status IN ('failed', 'indeterminate') AND status = 'sending')
    );

  IF FOUND THEN
    RETURN;
  END IF;

  SELECT outbox.status INTO v_current_status
  FROM public.account_removal_email_outbox AS outbox
  WHERE outbox.target_user_id = p_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Account-removal notification record not found';
  END IF;
  IF v_current_status = p_status THEN
    RETURN;
  END IF;
  RAISE EXCEPTION 'Invalid account-removal notification state transition';
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_account_removal_email(uuid, text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_account_removal_email(uuid, text, text, text)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_remove_user(p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_account_status text;
BEGIN
  SELECT result.account_status
  INTO v_account_status
  FROM public.admin_remove_user_with_notification(p_user_id) AS result;

  IF v_account_status <> 'removed' THEN
    RAISE EXCEPTION 'Account was not confirmed as removed';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_remove_user(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_remove_user(uuid) TO authenticated;

COMMIT;
