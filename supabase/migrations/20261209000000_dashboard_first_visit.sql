ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS first_dashboard_at timestamptz;

UPDATE public.profiles
SET first_dashboard_at = COALESCE(created_at, pg_catalog.clock_timestamp())
WHERE first_dashboard_at IS NULL;

CREATE OR REPLACE FUNCTION public.claim_first_dashboard_visit(p_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  first_visit boolean;
BEGIN
  IF p_user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Cannot claim another user dashboard visit';
  END IF;

  UPDATE public.profiles
  SET first_dashboard_at = pg_catalog.clock_timestamp()
  WHERE id = auth.uid()
    AND first_dashboard_at IS NULL
  RETURNING true INTO first_visit;

  RETURN COALESCE(first_visit, false);
END;
$$;

REVOKE ALL ON FUNCTION public.claim_first_dashboard_visit(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_first_dashboard_visit(uuid)
  TO authenticated;