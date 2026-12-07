BEGIN;

ALTER TABLE public.workshop_registrations
  ADD COLUMN IF NOT EXISTS completed_at timestamptz;

CREATE OR REPLACE FUNCTION public.complete_workshop_registration(p_workshop_id uuid)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  learner_user_id uuid := (SELECT auth.uid());
  registration_completed_at timestamptz;
BEGIN
  IF learner_user_id IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = learner_user_id
      AND p.role = 'learner'
  ) THEN
    RAISE EXCEPTION 'Learner access required' USING ERRCODE = '42501';
  END IF;

  IF p_workshop_id IS NULL THEN
    RAISE EXCEPTION 'A workshop must be selected' USING ERRCODE = '22023';
  END IF;

  UPDATE public.workshop_registrations r
  SET completed_at = COALESCE(r.completed_at, pg_catalog.clock_timestamp())
  WHERE r.workshop_id = p_workshop_id
    AND r.learner_id = learner_user_id
  RETURNING r.completed_at INTO registration_completed_at;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No registration found for this workshop' USING ERRCODE = 'P0002';
  END IF;

  RETURN registration_completed_at;
END;
$$;

REVOKE ALL ON FUNCTION public.complete_workshop_registration(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.complete_workshop_registration(uuid) TO authenticated;

COMMIT;
