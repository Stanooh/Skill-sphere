BEGIN;

CREATE OR REPLACE FUNCTION public.update_admin_display_name(p_name text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE saved text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Administrator access required' USING ERRCODE = '42501';
  END IF;
  IF p_name IS NULL OR length(trim(p_name)) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'Enter a display name of 1 to 100 characters' USING ERRCODE = '22023';
  END IF;
  UPDATE public.profiles SET full_name = trim(p_name), updated_at = clock_timestamp()
    WHERE id = auth.uid() AND role = 'admin' RETURNING full_name INTO STRICT saved;
  RETURN saved;
END;
$$;
REVOKE ALL ON FUNCTION public.update_admin_display_name(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_admin_display_name(text) TO authenticated;

-- The existing Admin Users removal action and its audit record succeed or roll back together.
CREATE OR REPLACE FUNCTION public.admin_remove_user(p_user_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.is_admin() OR auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Administrator access required' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.profiles WHERE id = p_user_id AND role IN ('learner','mentor') FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Only an existing non-administrator account can be removed'; END IF;
  DELETE FROM auth.users WHERE id = p_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Account could not be removed'; END IF;
  INSERT INTO public.admin_action_logs(admin_id, action, target_id, target_type)
  VALUES (auth.uid(), 'Removed user account', p_user_id::text, 'user');
END;
$$;
REVOKE ALL ON FUNCTION public.admin_remove_user(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_remove_user(uuid) TO authenticated;

COMMIT;
