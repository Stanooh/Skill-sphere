BEGIN;

-- Run as one transaction. Writers wait while existing reservations are counted.
LOCK TABLE public.workshops, public.workshop_registrations IN SHARE ROW EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.workshops w JOIN public.workshop_registrations r ON r.workshop_id = w.id
    GROUP BY w.id HAVING count(*) > w.capacity) THEN
    RAISE EXCEPTION 'Existing workshops exceed capacity. Resolve their capacity with the organizer before applying this migration.';
  END IF;
END;
$$;
ALTER TABLE public.workshops ADD COLUMN IF NOT EXISTS registered_count integer NOT NULL DEFAULT 0;
UPDATE public.workshops w SET registered_count = totals.n
FROM (SELECT w0.id, count(r.id)::integer AS n FROM public.workshops w0
      LEFT JOIN public.workshop_registrations r ON r.workshop_id = w0.id GROUP BY w0.id) totals
WHERE w.id = totals.id AND w.registered_count <> totals.n;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.workshops'::regclass AND conname = 'workshops_registered_capacity') THEN
    ALTER TABLE public.workshops ADD CONSTRAINT workshops_registered_capacity CHECK (registered_count BETWEEN 0 AND capacity);
  END IF;
END;
$$;
-- Keep the existing form's optional fields across edits.
ALTER TABLE public.workshops ADD COLUMN IF NOT EXISTS location text,
  ADD COLUMN IF NOT EXISTS learning_objectives text[] NOT NULL DEFAULT '{}', ADD COLUMN IF NOT EXISTS prerequisites text;
REVOKE ALL ON public.workshops FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, mentor_id, title, description, skill_id, date, start_time, end_time,
  duration_minutes, capacity, registered_count, cover_image, format, location,
  learning_objectives, prerequisites, status, created_at, updated_at) ON public.workshops TO anon, authenticated;
GRANT DELETE, INSERT (mentor_id, title, description, skill_id, date, start_time, end_time, duration_minutes,
  capacity, cover_image, format, meeting_link, location, learning_objectives, prerequisites, status, updated_at),
  UPDATE (title, description, skill_id, date, start_time, end_time, duration_minutes, capacity, cover_image,
    format, meeting_link, location, learning_objectives, prerequisites, status, updated_at)
ON public.workshops TO authenticated;

CREATE OR REPLACE FUNCTION public.workshop_join_links(p_workshop_ids uuid[])
RETURNS TABLE (workshop_id uuid, meeting_link text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT w.id, w.meeting_link FROM public.workshops w
  WHERE w.id = ANY(p_workshop_ids) AND w.meeting_link IS NOT NULL AND (
    w.mentor_id = (SELECT auth.uid()) OR public.is_admin()
    OR EXISTS (SELECT 1 FROM public.workshop_registrations r
      WHERE r.workshop_id = w.id AND r.learner_id = (SELECT auth.uid()))
  );
$$;
REVOKE ALL ON FUNCTION public.workshop_join_links(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.workshop_join_links(uuid[]) TO authenticated;

REVOKE ALL ON public.workshop_registrations FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE, INSERT (workshop_id, learner_id) ON public.workshop_registrations TO authenticated;
DROP POLICY IF EXISTS "Learners can register for published workshops" ON public.workshop_registrations;
CREATE POLICY "Learners can register for published workshops" ON public.workshop_registrations FOR INSERT TO authenticated
WITH CHECK (learner_id = (SELECT auth.uid()) AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = (SELECT auth.uid()) AND p.role = 'learner')
  AND EXISTS (SELECT 1 FROM public.workshops w WHERE w.id = workshop_id AND w.status = 'published'));

CREATE OR REPLACE FUNCTION public.adjust_workshop_seats() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- UPDATE locks the parent and rechecks the predicate after concurrent transactions commit.
    UPDATE public.workshops SET registered_count = registered_count + 1
      WHERE id = NEW.workshop_id AND status = 'published' AND registered_count < capacity;
    IF NOT FOUND THEN RAISE EXCEPTION 'This workshop is full or no longer open for registration.' USING ERRCODE = '23514'; END IF;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE public.workshops SET registered_count = registered_count - 1 WHERE id = OLD.workshop_id;
  ELSIF NEW.workshop_id <> OLD.workshop_id OR NEW.learner_id <> OLD.learner_id THEN
    RAISE EXCEPTION 'Cancel and register to transfer a seat.' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.adjust_workshop_seats() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS adjust_workshop_seats ON public.workshop_registrations;
CREATE TRIGGER adjust_workshop_seats AFTER INSERT OR DELETE OR UPDATE OF workshop_id, learner_id ON public.workshop_registrations
FOR EACH ROW EXECUTE FUNCTION public.adjust_workshop_seats();

CREATE OR REPLACE FUNCTION public.register_for_workshop(p_workshop_id uuid)
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  INSERT INTO public.workshop_registrations(workshop_id, learner_id) VALUES (p_workshop_id, auth.uid())
  ON CONFLICT (workshop_id, learner_id) DO NOTHING;
$$;
REVOKE ALL ON FUNCTION public.register_for_workshop(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.register_for_workshop(uuid) TO authenticated;

COMMIT;
