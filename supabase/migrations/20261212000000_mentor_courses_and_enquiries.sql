CREATE TABLE public.mentor_courses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mentor_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 2 AND 120),
  description text NOT NULL CHECK (char_length(btrim(description)) BETWEEN 20 AND 5000),
  category text NOT NULL CHECK (char_length(btrim(category)) BETWEEN 2 AND 80),
  skills text[] NOT NULL CHECK (
    cardinality(skills) BETWEEN 1 AND 20
    AND array_position(skills, '') IS NULL
  ),
  price_amount numeric(12, 2) NOT NULL CHECK (
    price_amount > 0
    AND price_amount <> 'NaN'::numeric
  ),
  currency text NOT NULL DEFAULT 'KES' CHECK (currency = 'KES'),
  pricing_type text NOT NULL CHECK (pricing_type IN ('fixed', 'hourly')),
  duration text NOT NULL CHECK (char_length(btrim(duration)) BETWEEN 1 AND 80),
  delivery_method text NOT NULL CHECK (delivery_method IN ('online', 'in_person', 'hybrid')),
  cover_image text CHECK (
    cover_image IS NULL
    OR (
      char_length(cover_image) <= 2048
      AND (
        cover_image ~* '^https?://[^[:space:]]+$'
        OR (cover_image LIKE '/%' AND left(cover_image, 2) <> '//')
      )
    )
  ),
  is_published boolean NOT NULL DEFAULT false,
  is_available boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX mentor_courses_owner_created_idx
  ON public.mentor_courses (mentor_id, created_at DESC);
CREATE INDEX mentor_courses_public_idx
  ON public.mentor_courses (mentor_id, created_at DESC)
  WHERE is_published = true;

ALTER TABLE public.mentor_courses ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Public can view courses from visible mentors"
  ON public.mentor_courses
  FOR SELECT
  TO anon, authenticated
  USING (is_published AND public.is_public_mentor_profile(mentor_id));

CREATE POLICY "Mentors can view their own courses"
  ON public.mentor_courses
  FOR SELECT
  TO authenticated
  USING (mentor_id = (SELECT auth.uid()));

CREATE POLICY "Approved mentors can create their own courses"
  ON public.mentor_courses
  FOR INSERT
  TO authenticated
  WITH CHECK (
    mentor_id = (SELECT auth.uid())
    AND public.is_approved_mentor((SELECT auth.uid()))
    AND (NOT is_published OR public.is_public_mentor_profile(mentor_id))
  );

CREATE POLICY "Approved mentors can update their own courses"
  ON public.mentor_courses
  FOR UPDATE
  TO authenticated
  USING (
    mentor_id = (SELECT auth.uid())
    AND public.is_approved_mentor((SELECT auth.uid()))
  )
  WITH CHECK (
    mentor_id = (SELECT auth.uid())
    AND public.is_approved_mentor((SELECT auth.uid()))
    AND (NOT is_published OR public.is_public_mentor_profile(mentor_id))
  );

CREATE POLICY "Approved mentors can delete their own courses"
  ON public.mentor_courses
  FOR DELETE
  TO authenticated
  USING (
    mentor_id = (SELECT auth.uid())
    AND public.is_approved_mentor((SELECT auth.uid()))
  );

REVOKE ALL ON public.mentor_courses FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.mentor_courses TO anon, authenticated;
GRANT INSERT (
  mentor_id, title, description, category, skills, price_amount, currency,
  pricing_type, duration, delivery_method, cover_image, is_published, is_available
) ON public.mentor_courses TO authenticated;
GRANT UPDATE (
  title, description, category, skills, price_amount, currency, pricing_type,
  duration, delivery_method, cover_image, is_published, is_available, updated_at
) ON public.mentor_courses TO authenticated;
GRANT DELETE ON public.mentor_courses TO authenticated;

CREATE OR REPLACE FUNCTION public.get_public_mentor_courses(p_mentor_id uuid)
RETURNS SETOF public.mentor_courses
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT course.*
  FROM public.mentor_courses AS course
  WHERE course.mentor_id = p_mentor_id
    AND course.is_published
    AND public.is_public_mentor_profile(course.mentor_id);
$$;

REVOKE ALL ON FUNCTION public.get_public_mentor_courses(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_mentor_courses(uuid) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.validate_mentor_course_skills()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF cardinality(NEW.skills) NOT BETWEEN 1 AND 20
    OR EXISTS (
      SELECT 1
      FROM pg_catalog.unnest(NEW.skills) AS skill(value)
      WHERE skill.value IS NULL
        OR char_length(btrim(skill.value)) NOT BETWEEN 1 AND 80
    ) THEN
    RAISE EXCEPTION 'A course must include between 1 and 20 valid skills.'
      USING ERRCODE = '23514';
  END IF;

  SELECT array_agg(btrim(skill.value))
    INTO NEW.skills
    FROM pg_catalog.unnest(NEW.skills) AS skill(value);
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.validate_mentor_course_skills() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER validate_mentor_course_skills
  BEFORE INSERT OR UPDATE OF skills ON public.mentor_courses
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_mentor_course_skills();

CREATE TABLE public.course_enquiries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  learner_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  mentor_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  course_id uuid REFERENCES public.mentor_courses(id) ON DELETE SET NULL,
  course_title_snapshot text NOT NULL CHECK (char_length(course_title_snapshot) BETWEEN 2 AND 120),
  message text CHECK (message IS NULL OR char_length(message) <= 2000),
  mentor_response text CHECK (mentor_response IS NULL OR char_length(mentor_response) <= 2000),
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'responded', 'closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'responded' OR (
    mentor_response IS NOT NULL AND char_length(btrim(mentor_response)) > 0
  ))
);

CREATE INDEX course_enquiries_mentor_created_idx
  ON public.course_enquiries (mentor_id, created_at DESC);
CREATE INDEX course_enquiries_learner_created_idx
  ON public.course_enquiries (learner_id, created_at DESC);
CREATE UNIQUE INDEX course_enquiries_one_active_per_course_idx
  ON public.course_enquiries (learner_id, course_id)
  WHERE course_id IS NOT NULL AND status IN ('new', 'responded');

ALTER TABLE public.course_enquiries ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Learners can view their own course enquiries"
  ON public.course_enquiries
  FOR SELECT
  TO authenticated
  USING (learner_id = (SELECT auth.uid()));

CREATE POLICY "Mentors can view course enquiries addressed to them"
  ON public.course_enquiries
  FOR SELECT
  TO authenticated
  USING (
    mentor_id = (SELECT auth.uid())
    AND public.is_approved_mentor((SELECT auth.uid()))
  );

CREATE POLICY "Learners can enquire as themselves about public courses"
  ON public.course_enquiries
  FOR INSERT
  TO authenticated
  WITH CHECK (
    learner_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.profiles AS learner
      WHERE learner.id = (SELECT auth.uid())
        AND learner.role = 'learner'
    )
    AND learner_id <> mentor_id
  );

CREATE POLICY "Mentors can respond to their course enquiries"
  ON public.course_enquiries
  FOR UPDATE
  TO authenticated
  USING (
    mentor_id = (SELECT auth.uid())
    AND public.is_approved_mentor((SELECT auth.uid()))
  )
  WITH CHECK (
    mentor_id = (SELECT auth.uid())
    AND public.is_approved_mentor((SELECT auth.uid()))
    AND status IN ('responded', 'closed')
  );

REVOKE ALL ON public.course_enquiries FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.course_enquiries TO authenticated;
GRANT INSERT (learner_id, mentor_id, course_id, message)
  ON public.course_enquiries TO authenticated;
GRANT UPDATE (mentor_response, status, updated_at)
  ON public.course_enquiries TO authenticated;

CREATE OR REPLACE FUNCTION public.prepare_course_enquiry()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  course_row record;
BEGIN
  IF NEW.learner_id <> auth.uid() OR NEW.learner_id = NEW.mentor_id THEN
    RAISE EXCEPTION 'You can only send a course enquiry for yourself.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles AS learner
    WHERE learner.id = NEW.learner_id
      AND learner.role = 'learner'
  ) THEN
    RAISE EXCEPTION 'Only learners can enquire about courses.'
      USING ERRCODE = '42501';
  END IF;

  SELECT course.id, course.mentor_id, course.title
    INTO course_row
    FROM public.mentor_courses AS course
   WHERE course.id = NEW.course_id
     AND course.mentor_id = NEW.mentor_id
     AND course.is_published
     AND course.is_available
     AND public.is_public_mentor_profile(course.mentor_id);

  IF NOT FOUND THEN
    RAISE EXCEPTION 'This course is no longer available for enquiries.'
      USING ERRCODE = '23514';
  END IF;

  NEW.course_title_snapshot := course_row.title;
  NEW.mentor_response := NULL;
  NEW.status := 'new';
  NEW.created_at := now();
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.prepare_course_enquiry() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER prepare_course_enquiry
  BEFORE INSERT ON public.course_enquiries
  FOR EACH ROW
  EXECUTE FUNCTION public.prepare_course_enquiry();

CREATE OR REPLACE FUNCTION public.notify_course_enquiry_participants()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  BEGIN
    IF TG_OP = 'INSERT' THEN
      INSERT INTO public.notifications (
        user_id, notification_type, title, message, related_entity_id, event_key
      )
      VALUES (
        NEW.mentor_id,
        'course_enquiry',
        'New course enquiry',
        'A learner enquired about "' || NEW.course_title_snapshot || '".',
        NEW.id,
        'course-enquiry:' || NEW.id::text
      )
      ON CONFLICT (user_id, event_key) DO NOTHING;
    ELSIF NEW.status = 'responded'
      AND (OLD.status IS DISTINCT FROM NEW.status OR OLD.mentor_response IS DISTINCT FROM NEW.mentor_response) THEN
      INSERT INTO public.notifications (
        user_id, notification_type, title, message, related_entity_id, event_key
      )
      VALUES (
        NEW.learner_id,
        'course_enquiry_response',
        'Course enquiry response',
        'The mentor responded to your enquiry about "' || NEW.course_title_snapshot || '".',
        NEW.id,
        'course-enquiry-response:' || NEW.id::text || ':' || NEW.updated_at::text
      )
      ON CONFLICT (user_id, event_key) DO NOTHING;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'Course enquiry notification failed for enquiry % (SQLSTATE %): %',
      NEW.id, SQLSTATE, SQLERRM;
  END;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.notify_course_enquiry_participants() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER notify_course_enquiry_participants
  AFTER INSERT OR UPDATE OF status, mentor_response ON public.course_enquiries
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_course_enquiry_participants();

CREATE OR REPLACE FUNCTION public.set_course_record_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.set_course_record_updated_at() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER set_mentor_courses_updated_at
  BEFORE UPDATE ON public.mentor_courses
  FOR EACH ROW
  EXECUTE FUNCTION public.set_course_record_updated_at();

CREATE TRIGGER set_course_enquiries_updated_at
  BEFORE UPDATE ON public.course_enquiries
  FOR EACH ROW
  EXECUTE FUNCTION public.set_course_record_updated_at();
