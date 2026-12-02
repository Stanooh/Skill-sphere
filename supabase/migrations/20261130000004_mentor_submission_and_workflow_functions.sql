BEGIN;

-- Repair the transactional submission RPC exercised by the application.
CREATE OR REPLACE FUNCTION public.submit_mentor_application_with_skills(
  application_id uuid,
  selected_skills jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  selected_count integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles AS p
    WHERE p.id = auth.uid()
      AND p.role = 'mentor'
  ) THEN
    RAISE EXCEPTION 'Only mentor accounts can submit mentor applications';
  END IF;

  IF selected_skills IS NULL
    OR jsonb_typeof(selected_skills) <> 'array'
    OR jsonb_array_length(selected_skills) = 0 THEN
    RAISE EXCEPTION 'At least one skill must be selected';
  END IF;

  SELECT count(*)
  INTO selected_count
  FROM jsonb_array_elements(selected_skills) AS skill
  WHERE nullif(trim(COALESCE(skill ->> 'skillId', '')), '') IS NOT NULL
    AND nullif(trim(COALESCE(skill ->> 'skillName', '')), '') IS NOT NULL;

  IF selected_count <> jsonb_array_length(selected_skills) THEN
    RAISE EXCEPTION 'Selected skills contain invalid skill data';
  END IF;

  IF (
    SELECT count(DISTINCT skill ->> 'skillId')
    FROM jsonb_array_elements(selected_skills) AS skill
  ) <> jsonb_array_length(selected_skills) THEN
    RAISE EXCEPTION 'Selected skills contain duplicate skill IDs';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.mentor_applications AS ma
    WHERE ma.id = submit_mentor_application_with_skills.application_id
      AND ma.user_id = auth.uid()
      AND ma.status IN ('not_applied', 'verification_failed')
    FOR UPDATE
  ) THEN
    RAISE EXCEPTION 'Application not found or cannot be submitted';
  END IF;

  DELETE FROM public.mentor_application_skills AS mas
  WHERE mas.application_id = submit_mentor_application_with_skills.application_id
    AND mas.status <> 'verified'
    AND NOT EXISTS (
      SELECT 1
      FROM jsonb_array_elements(selected_skills) AS skill
      WHERE skill ->> 'skillId' = mas.skill_id
    );

  INSERT INTO public.mentor_application_skills (
    application_id,
    skill_id,
    skill_name,
    evidence_data,
    status,
    feedback,
    reviewed_at
  )
  SELECT
    submit_mentor_application_with_skills.application_id,
    trim(skill ->> 'skillId'),
    trim(skill ->> 'skillName'),
    '[]'::jsonb,
    'pending',
    NULL,
    NULL
  FROM jsonb_array_elements(selected_skills) AS skill
  ON CONFLICT ON CONSTRAINT mentor_application_skills_application_id_skill_id_key
  DO UPDATE
  SET
    skill_name = EXCLUDED.skill_name,
    status = CASE
      WHEN public.mentor_application_skills.status = 'verified'
        THEN public.mentor_application_skills.status
      ELSE 'pending'
    END
  WHERE public.mentor_application_skills.status <> 'verified';

  UPDATE public.mentor_applications AS ma
  SET status = 'pending_verification',
      identity_verified = false,
      competency_verified = false,
      admin_approved = false,
      rejection_reason = NULL,
      submitted_at = pg_catalog.timezone('utc'::text, pg_catalog.now()),
      updated_at = pg_catalog.timezone('utc'::text, pg_catalog.now())
  WHERE ma.id = submit_mentor_application_with_skills.application_id
    AND ma.user_id = auth.uid();
END;
$$;

REVOKE ALL ON FUNCTION public.submit_mentor_application_with_skills(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_mentor_application_with_skills(uuid, jsonb) TO authenticated;


CREATE OR REPLACE FUNCTION public.protect_mentor_application_changes()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF public.is_admin() THEN RETURN NEW; END IF;
  -- Only the owner-checked submission functions run with the table owner's privileges.
  IF current_user NOT IN ('authenticated', 'anon') AND auth.uid() = OLD.user_id
     AND OLD.status IN ('not_applied','verification_failed') AND NEW.status = 'pending_verification'
     AND NEW.user_id = OLD.user_id AND NOT NEW.admin_approved AND NOT NEW.identity_verified
     AND NOT NEW.competency_verified AND NEW.submitted_at IS NOT NULL THEN RETURN NEW; END IF;
  IF (to_jsonb(NEW) - ARRAY['professional_headline','biography','location','linkedin_url','github_url','portfolio_url','updated_at'])
     IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['professional_headline','biography','location','linkedin_url','github_url','portfolio_url','updated_at'])
     OR OLD.status NOT IN ('not_applied','verification_failed') THEN
    RAISE EXCEPTION 'This mentor application or its review fields cannot be changed' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.handle_new_message() SET search_path = '';
ALTER FUNCTION public.get_skills_with_mentor_counts() SET search_path = '';
ALTER FUNCTION public.delete_user_account() SET search_path = '';
ALTER FUNCTION public.can_learner_rate_mentor(uuid, uuid) SET search_path = '';
ALTER FUNCTION public.recalculate_mentor_rating() SET search_path = '';
ALTER FUNCTION public.get_mentor_rating_summary(uuid) SET search_path = '';
REVOKE ALL ON FUNCTION public.delete_user_account() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_user_account() TO authenticated;
REVOKE ALL ON FUNCTION public.handle_new_message(), public.recalculate_mentor_rating(),
  public.notify_on_session_change(), public.notify_on_new_message(), public.notify_on_contact_request(),
  public.notify_on_contact_reply(), public.notify_on_student_recommendation() FROM PUBLIC, anon, authenticated;

-- Only database events create participant notifications. The client cannot impersonate an event.
REVOKE ALL ON FUNCTION public.create_notification(uuid,text,text,text,text),
  public.create_notification(uuid,text,text,text,text,text) FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE FUNCTION public.notify_on_mentor_review()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO public.notifications(user_id,notification_type,title,message,related_entity_id,event_key)
  VALUES (NEW.mentor_id,'mentor_review_received','New Rating & Review','A learner left you a ' || NEW.rating || '-star review.',
    NEW.id,'review:' || NEW.id::text) ON CONFLICT (user_id,event_key) DO NOTHING;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.notify_on_mentor_review() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS notify_on_mentor_review ON public.mentor_reviews;
CREATE TRIGGER notify_on_mentor_review AFTER INSERT OR UPDATE OF rating, review ON public.mentor_reviews
FOR EACH ROW EXECUTE FUNCTION public.notify_on_mentor_review();

COMMIT;
