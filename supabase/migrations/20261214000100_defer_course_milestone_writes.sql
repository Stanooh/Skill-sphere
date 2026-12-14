BEGIN;

DROP POLICY IF EXISTS "Approved course owners can create milestones"
  ON public.course_milestones;
DROP POLICY IF EXISTS "Approved course owners can update milestones"
  ON public.course_milestones;
DROP POLICY IF EXISTS "Approved course owners can delete milestones"
  ON public.course_milestones;

REVOKE INSERT, UPDATE, DELETE ON public.course_milestones
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.course_milestones TO authenticated;

COMMIT;
