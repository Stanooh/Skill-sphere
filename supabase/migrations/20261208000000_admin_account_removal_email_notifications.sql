BEGIN;

CREATE TABLE public.account_removal_email_outbox (
  target_user_id uuid PRIMARY KEY,
  recipient_email text,
  recipient_name text,
  status text NOT NULL CHECK (status IN ('pending', 'queued', 'failed')),
  failure_code text,
  provider_message_id text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

ALTER TABLE public.account_removal_email_outbox ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.account_removal_email_outbox FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.admin_remove_user(p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_recipient_email text;
  v_recipient_name text;
BEGIN
  IF NOT public.is_admin() OR auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Administrator access required' USING ERRCODE = '42501';
  END IF;

  SELECT NULLIF(btrim(account.email), ''), profile.full_name
  INTO v_recipient_email, v_recipient_name
  FROM public.profiles AS profile
  JOIN auth.users AS account ON account.id = profile.id
  WHERE profile.id = p_user_id AND profile.role IN ('learner', 'mentor')
  FOR UPDATE OF profile;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only an existing non-administrator account can be removed';
  END IF;

  INSERT INTO public.account_removal_email_outbox (
    target_user_id,
    recipient_email,
    recipient_name,
    status,
    failure_code
  )
  VALUES (
    p_user_id,
    v_recipient_email,
    v_recipient_name,
    CASE WHEN v_recipient_email IS NULL THEN 'failed' ELSE 'pending' END,
    CASE WHEN v_recipient_email IS NULL THEN 'missing_recipient' ELSE NULL END
  );

  DELETE FROM auth.users WHERE id = p_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Account could not be removed';
  END IF;

  INSERT INTO public.admin_action_logs(admin_id, action, target_id, target_type)
  VALUES (auth.uid(), 'Removed user account', p_user_id::text, 'user');
END;
$$;

REVOKE ALL ON FUNCTION public.admin_remove_user(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_remove_user(uuid) TO authenticated;

CREATE FUNCTION public.admin_get_account_removal_email(p_user_id uuid)
RETURNS TABLE (
  target_user_id uuid,
  recipient_email text,
  recipient_name text,
  status text,
  failure_code text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Administrator access required' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT outbox.target_user_id, outbox.recipient_email, outbox.recipient_name,
    outbox.status, outbox.failure_code
  FROM public.account_removal_email_outbox AS outbox
  WHERE outbox.target_user_id = p_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_account_removal_email(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_account_removal_email(uuid) TO authenticated;

CREATE FUNCTION public.admin_update_account_removal_email(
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
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Administrator access required' USING ERRCODE = '42501';
  END IF;
  IF p_status NOT IN ('queued', 'failed') THEN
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
      WHEN p_status = 'failed' AND p_failure_code ~ '^[a-z0-9_]{1,64}$'
        THEN p_failure_code
      WHEN p_status = 'failed' THEN 'provider_error'
      ELSE NULL
    END,
    updated_at = clock_timestamp()
  WHERE target_user_id = p_user_id AND status <> 'queued';

  IF NOT FOUND AND NOT EXISTS (
    SELECT 1 FROM public.account_removal_email_outbox WHERE target_user_id = p_user_id
  ) THEN
    RAISE EXCEPTION 'Account-removal notification record not found';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_account_removal_email(uuid, text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_account_removal_email(uuid, text, text, text)
  TO authenticated;

COMMIT;
