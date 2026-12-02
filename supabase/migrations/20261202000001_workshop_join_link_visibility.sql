BEGIN;

REVOKE SELECT (meeting_link) ON public.workshops FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.workshop_join_links(p_workshop_ids uuid[])
RETURNS TABLE (workshop_id uuid, meeting_link text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT w.id, w.meeting_link FROM public.workshops w
  WHERE w.id = ANY(p_workshop_ids) AND w.meeting_link IS NOT NULL AND (
    w.mentor_id = (SELECT auth.uid()) OR public.is_admin()
    OR (w.status IN ('published', 'completed') AND EXISTS (
      SELECT 1 FROM public.workshop_registrations r
      WHERE r.workshop_id = w.id AND r.learner_id = (SELECT auth.uid())
    ))
  );
$$;
REVOKE ALL ON FUNCTION public.workshop_join_links(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.workshop_join_links(uuid[]) TO authenticated;

COMMIT;
