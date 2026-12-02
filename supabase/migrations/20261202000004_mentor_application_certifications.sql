BEGIN;

ALTER TABLE public.mentor_applications
  ADD COLUMN certifications jsonb NOT NULL DEFAULT '[]'::jsonb
  CHECK (jsonb_typeof(certifications) = 'array');
REVOKE INSERT (certifications), UPDATE (certifications) ON public.mentor_applications
  FROM PUBLIC, anon, authenticated;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('mentor-certifications', 'mentor-certifications', false, 10485760,
  ARRAY['application/pdf', 'image/jpeg', 'image/png']);

CREATE POLICY mentor_certifications_read ON storage.objects
FOR SELECT TO authenticated
USING (
  bucket_id = 'mentor-certifications'
  AND ((SELECT public.is_admin()) OR (
    (storage.foldername(name))[1] = (SELECT auth.uid())::text
    AND EXISTS (
      SELECT 1 FROM public.mentor_applications a
      WHERE a.id::text = (storage.foldername(name))[2] AND a.user_id = (SELECT auth.uid())
    )
  ))
);

CREATE POLICY mentor_certifications_upload ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'mentor-certifications'
  AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  AND cardinality(storage.foldername(name)) = 2
  AND storage.filename(name) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpe?g|png)$'
  AND EXISTS (
    SELECT 1 FROM public.mentor_applications a
    WHERE a.id::text = (storage.foldername(name))[2] AND a.user_id = (SELECT auth.uid())
      AND a.status IN ('not_applied', 'verification_failed')
  )
);

-- Serializes Storage deletes with attachment and submission. Attached documents
-- cannot be removed or overwritten through the Storage API.
CREATE FUNCTION public.can_delete_unattached_mentor_certificate(p_path text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  owner_id uuid := auth.uid();
  documents jsonb;
BEGIN
  IF owner_id IS NULL OR split_part(p_path, '/', 1) IS DISTINCT FROM owner_id::text THEN
    RETURN false;
  END IF;

  SELECT a.certifications INTO documents
  FROM public.mentor_applications a
  WHERE a.user_id = owner_id AND a.id::text = split_part(p_path, '/', 2)
  FOR UPDATE;

  RETURN FOUND AND NOT (documents @> jsonb_build_array(jsonb_build_object('filePath', p_path)));
END;
$$;
REVOKE ALL ON FUNCTION public.can_delete_unattached_mentor_certificate(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_delete_unattached_mentor_certificate(text) TO authenticated;

CREATE POLICY mentor_certifications_delete_unattached ON storage.objects
FOR DELETE TO authenticated
USING (
  bucket_id = 'mentor-certifications'
  AND public.can_delete_unattached_mentor_certificate(name)
);

CREATE FUNCTION public.trim_mentor_evidence_text(p_value text)
RETURNS text LANGUAGE sql IMMUTABLE STRICT SET search_path = '' AS $$
  SELECT btrim(p_value, U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF');
$$;
REVOKE ALL ON FUNCTION public.trim_mentor_evidence_text(text) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.is_valid_mentor_evidence_url(p_url text, p_required_hostname text DEFAULT '')
RETURNS boolean LANGUAGE plpgsql IMMUTABLE STRICT SET search_path = '' AS $$
DECLARE
  url text := public.trim_mentor_evidence_text(p_url);
  parts text[];
  host text;
  normalized_host text;
BEGIN
  IF url ~ '[[:space:][:cntrl:]]'
    OR url ~ U&'[\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]'
    OR strpos(url, chr(92)) > 0 THEN
    RETURN false;
  END IF;
  parts := regexp_match(url, '^https?://(\[[0-9a-f:.]+\]|[a-z0-9.-]+)(?::([0-9]{1,5}))?(?:[/?#].*)?$', 'i');
  IF parts IS NULL OR coalesce(parts[2]::integer, 0) > 65535 THEN
    RETURN false;
  END IF;

  host := parts[1];
  normalized_host := rtrim(lower(host), '.');
  IF p_required_hostname <> '' AND normalized_host <> p_required_hostname
    AND NOT ends_with(normalized_host, '.' || p_required_hostname) THEN
    RETURN false;
  END IF;
  IF left(host, 1) = '[' THEN
    RETURN family(trim(both '[]' FROM host)::inet) = 6;
  END IF;
  IF host ~* '(^|[.])(?:[0-9]+|0x[0-9a-f]*)[.]?$' THEN
    RETURN host ~ '^(0|[1-9][0-9]{0,2})([.](0|[1-9][0-9]{0,2})){3}$' AND family(host::inet) = 4;
  END IF;
  RETURN length(host) <= 253
    AND host ~* '^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?[.])*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?[.]?$';
EXCEPTION WHEN invalid_text_representation THEN
  RETURN false;
END;
$$;
REVOKE ALL ON FUNCTION public.is_valid_mentor_evidence_url(text, text) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.mentor_certificate_document_exists(p_path text, p_mime_type text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM storage.objects o
    WHERE o.bucket_id = 'mentor-certifications' AND o.name = p_path
      AND p_mime_type IN ('application/pdf', 'image/jpeg', 'image/png')
      AND o.metadata ->> 'mimetype' = p_mime_type
      AND CASE WHEN o.metadata ->> 'size' ~ '^[0-9]{1,8}$'
        THEN (o.metadata ->> 'size')::integer BETWEEN 1 AND 10485760
        ELSE false END
  );
$$;
REVOKE ALL ON FUNCTION public.mentor_certificate_document_exists(text, text) FROM PUBLIC, anon, authenticated;

-- Keep the existing application protection and allow its dedicated owner RPCs
-- to change only the certification list and timestamp on an editable draft.
CREATE OR REPLACE FUNCTION public.protect_mentor_application_changes()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF public.is_admin() THEN RETURN NEW; END IF;
  IF current_user NOT IN ('authenticated', 'anon') AND auth.uid() = OLD.user_id
     AND OLD.status IN ('not_applied','verification_failed') AND NEW.status = 'pending_verification'
     AND NEW.user_id = OLD.user_id AND NOT NEW.admin_approved AND NOT NEW.identity_verified
     AND NOT NEW.competency_verified AND NEW.submitted_at IS NOT NULL THEN RETURN NEW; END IF;
  IF current_user NOT IN ('authenticated', 'anon') AND auth.uid() = OLD.user_id
     AND OLD.status IN ('not_applied','verification_failed')
     AND (to_jsonb(NEW) - ARRAY['certifications','updated_at'])
       IS NOT DISTINCT FROM (to_jsonb(OLD) - ARRAY['certifications','updated_at']) THEN RETURN NEW; END IF;
  IF (to_jsonb(NEW) - ARRAY['professional_headline','biography','location','linkedin_url','github_url','portfolio_url','updated_at'])
     IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['professional_headline','biography','location','linkedin_url','github_url','portfolio_url','updated_at'])
     OR OLD.status NOT IN ('not_applied','verification_failed') THEN
    RAISE EXCEPTION 'This mentor application or its review fields cannot be changed' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.protect_mentor_application_changes() FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.add_mentor_application_certification(
  p_application_id uuid,
  p_certification_id uuid,
  p_name text,
  p_institution text,
  p_file_name text,
  p_verification_url text DEFAULT NULL,
  p_credential_id text DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  application public.mentor_applications%ROWTYPE;
  certificate_name text := public.trim_mentor_evidence_text(p_name);
  institution text := public.trim_mentor_evidence_text(p_institution);
  verification_url text := nullif(public.trim_mentor_evidence_text(p_verification_url), '');
  credential_id text := nullif(public.trim_mentor_evidence_text(p_credential_id), '');
  file_extension text := substring(lower(p_file_name) FROM '\.(pdf|jpe?g|png)$');
  mime_type text;
  file_path text;
  certification jsonb;
  existing jsonb;
  saved jsonb;
BEGIN
  SELECT * INTO application FROM public.mentor_applications a
  WHERE a.id = p_application_id AND a.user_id = auth.uid()
    AND a.status IN ('not_applied', 'verification_failed')
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This application is not available for editing.' USING ERRCODE = '42501';
  END IF;
  IF p_certification_id IS NULL OR coalesce(certificate_name, '') = '' OR coalesce(institution, '') = '' THEN
    RAISE EXCEPTION 'Enter the certification name and issuing institution.' USING ERRCODE = '22023';
  END IF;
  IF file_extension IS NULL OR p_file_name ~ '[/[:cntrl:]]' OR strpos(p_file_name, chr(92)) > 0 THEN
    RAISE EXCEPTION 'Upload a certificate as a PDF, JPG, JPEG or PNG file.' USING ERRCODE = '22023';
  END IF;
  IF verification_url IS NOT NULL AND NOT public.is_valid_mentor_evidence_url(verification_url) THEN
    RAISE EXCEPTION 'Enter a valid verification URL or leave it blank.' USING ERRCODE = '22023';
  END IF;

  mime_type := CASE file_extension
    WHEN 'pdf' THEN 'application/pdf' WHEN 'png' THEN 'image/png' ELSE 'image/jpeg' END;
  file_path := format('%s/%s/%s.%s', application.user_id, application.id, p_certification_id, file_extension);
  IF NOT public.mentor_certificate_document_exists(file_path, mime_type) THEN
    RAISE EXCEPTION 'Upload the certificate before saving its details.' USING ERRCODE = '22023';
  END IF;

  certification := jsonb_strip_nulls(jsonb_build_object(
    'id', p_certification_id, 'name', certificate_name, 'institution', institution,
    'filePath', file_path, 'fileName', p_file_name, 'mimeType', mime_type,
    'verificationUrl', verification_url, 'credentialId', credential_id, 'status', 'pending'
  ));
  SELECT item INTO existing FROM jsonb_array_elements(application.certifications) item
  WHERE item ->> 'id' = p_certification_id::text;
  IF FOUND THEN
    IF (existing - ARRAY['status','feedback','reviewedAt','reviewedBy']) = (certification - 'status') THEN
      RETURN application.certifications;
    END IF;
    RAISE EXCEPTION 'This certificate upload is already attached to the application.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.mentor_applications
  SET certifications = application.certifications || jsonb_build_array(certification), updated_at = now()
  WHERE id = p_application_id RETURNING certifications INTO saved;
  RETURN saved;
END;
$$;
REVOKE ALL ON FUNCTION public.add_mentor_application_certification(uuid, uuid, text, text, text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.add_mentor_application_certification(uuid, uuid, text, text, text, text, text)
  TO authenticated;

CREATE FUNCTION public.remove_mentor_application_certification(p_application_id uuid, p_certification_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  documents jsonb;
BEGIN
  SELECT a.certifications INTO documents FROM public.mentor_applications a
  WHERE a.id = p_application_id AND a.user_id = auth.uid()
    AND a.status IN ('not_applied', 'verification_failed')
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This application is not available for editing.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.mentor_applications
  SET certifications = (
    SELECT coalesce(jsonb_agg(item ORDER BY ord), '[]'::jsonb)
    FROM jsonb_array_elements(documents) WITH ORDINALITY AS entry(item, ord)
    WHERE item ->> 'id' IS DISTINCT FROM p_certification_id::text
  ), updated_at = now()
  WHERE id = p_application_id RETURNING certifications INTO documents;
  RETURN documents;
END;
$$;
REVOKE ALL ON FUNCTION public.remove_mentor_application_certification(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.remove_mentor_application_certification(uuid, uuid) TO authenticated;

CREATE FUNCTION public.review_mentor_application_certification(
  p_application_id uuid, p_certification_id uuid, p_decision text, p_feedback text DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  documents jsonb;
  feedback text := nullif(public.trim_mentor_evidence_text(p_feedback), '');
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Administrator access required.' USING ERRCODE = '42501';
  END IF;
  IF p_decision IS NULL OR p_decision NOT IN ('approved', 'rejected', 'needs_clarification') THEN
    RAISE EXCEPTION 'Select a valid certification decision.' USING ERRCODE = '22023';
  END IF;
  IF p_decision <> 'approved' AND feedback IS NULL THEN
    RAISE EXCEPTION 'Enter feedback explaining what the mentor needs to address.' USING ERRCODE = '22023';
  END IF;

  SELECT a.certifications INTO documents FROM public.mentor_applications a
  WHERE a.id = p_application_id AND a.submitted_at IS NOT NULL
  FOR UPDATE;
  IF NOT FOUND OR p_certification_id IS NULL
    OR NOT (documents @> jsonb_build_array(jsonb_build_object('id', p_certification_id))) THEN
    RAISE EXCEPTION 'This certification is not available for review.' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.mentor_applications
  SET certifications = (
    SELECT jsonb_agg(
      CASE WHEN item ->> 'id' = p_certification_id::text THEN
        jsonb_strip_nulls(item || jsonb_build_object(
          'status', p_decision, 'feedback', feedback, 'reviewedAt', now(), 'reviewedBy', auth.uid()
        ))
      ELSE item END ORDER BY ord
    )
    FROM jsonb_array_elements(documents) WITH ORDINALITY AS entry(item, ord)
  ), updated_at = now()
  WHERE id = p_application_id RETURNING certifications INTO documents;
  RETURN documents;
END;
$$;
REVOKE ALL ON FUNCTION public.review_mentor_application_certification(uuid, uuid, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.review_mentor_application_certification(uuid, uuid, text, text) TO authenticated;

-- Both submission RPCs use this status transition. In-flight and historical
-- reviews are unaffected until a new submission occurs.
CREATE FUNCTION public.require_mentor_application_evidence()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.status <> 'pending_verification' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.status = NEW.status THEN RETURN NEW; END IF;
  END IF;
  IF coalesce(public.is_valid_mentor_evidence_url(NEW.github_url, 'github.com'), false)
    OR coalesce(public.is_valid_mentor_evidence_url(NEW.linkedin_url, 'linkedin.com'), false)
    OR coalesce(public.is_valid_mentor_evidence_url(NEW.portfolio_url), false)
    OR EXISTS (
      SELECT 1 FROM jsonb_array_elements(NEW.certifications) item
      WHERE item ->> 'status' IN ('pending', 'approved')
        AND nullif(public.trim_mentor_evidence_text(item ->> 'name'), '') IS NOT NULL
        AND nullif(public.trim_mentor_evidence_text(item ->> 'institution'), '') IS NOT NULL
        AND starts_with(item ->> 'filePath', NEW.user_id::text || '/' || NEW.id::text || '/')
        AND public.mentor_certificate_document_exists(item ->> 'filePath', item ->> 'mimeType')
    ) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Add at least one valid GitHub, LinkedIn or portfolio URL, or upload a certificate with its name and issuing institution.'
    USING ERRCODE = '22023';
END;
$$;
REVOKE ALL ON FUNCTION public.require_mentor_application_evidence() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER require_mentor_application_evidence BEFORE INSERT OR UPDATE OF status
ON public.mentor_applications FOR EACH ROW EXECUTE FUNCTION public.require_mentor_application_evidence();

NOTIFY pgrst, 'reload schema';
COMMIT;
