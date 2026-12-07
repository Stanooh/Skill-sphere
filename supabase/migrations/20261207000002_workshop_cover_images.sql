INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'workshop-covers',
  'workshop-covers',
  true,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE OR REPLACE FUNCTION public.can_delete_unreferenced_workshop_cover(p_path text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  current_user_id uuid := auth.uid();
BEGIN
  IF p_path IS NULL
    OR current_user_id IS NULL
    OR cardinality(string_to_array(p_path, '/')) <> 2
    OR split_part(p_path, '/', 1) <> current_user_id::text
    OR split_part(p_path, '/', 2) !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$' THEN
    RETURN false;
  END IF;

  RETURN NOT EXISTS (
    SELECT 1
    FROM public.workshops w
    WHERE w.cover_image = p_path
      OR position('/storage/v1/object/public/workshop-covers/' || p_path IN coalesce(w.cover_image, '')) > 0
  );
END;
$$;

REVOKE ALL ON FUNCTION public.can_delete_unreferenced_workshop_cover(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_delete_unreferenced_workshop_cover(text) TO authenticated;

DROP POLICY IF EXISTS "Approved mentors can upload workshop covers" ON storage.objects;
CREATE POLICY "Approved mentors can upload workshop covers"
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'workshop-covers'
  AND cardinality(storage.foldername(name)) = 1
  AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  AND storage.filename(name) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$'
  AND public.is_approved_mentor((SELECT auth.uid()))
);

DROP POLICY IF EXISTS "Owners can delete unreferenced workshop covers" ON storage.objects;
CREATE POLICY "Owners can delete unreferenced workshop covers"
ON storage.objects
FOR DELETE
TO authenticated
USING (
  bucket_id = 'workshop-covers'
  AND public.can_delete_unreferenced_workshop_cover(name)
);

CREATE OR REPLACE FUNCTION public.require_published_workshop_cover()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  image_path text;
BEGIN
  IF NEW.status <> 'published' THEN
    RETURN NEW;
  END IF;

  IF nullif(btrim(NEW.cover_image), '') IS NULL THEN
    RAISE EXCEPTION 'A published workshop requires a valid cover image.'
      USING ERRCODE = '23514', CONSTRAINT = 'workshops_published_cover_image_required';
  END IF;

  IF left(NEW.cover_image, 1) = '/' THEN
    IF left(NEW.cover_image, 2) = '//'
      OR position(chr(92) IN NEW.cover_image) > 0
      OR NEW.cover_image ~ '[[:space:][:cntrl:]]' THEN
      RAISE EXCEPTION 'A published workshop requires a valid cover image.'
        USING ERRCODE = '23514', CONSTRAINT = 'workshops_published_cover_image_required';
    END IF;
  ELSIF NOT coalesce(public.is_valid_mentor_evidence_url(NEW.cover_image), false) THEN
    RAISE EXCEPTION 'A published workshop requires a valid cover image.'
      USING ERRCODE = '23514', CONSTRAINT = 'workshops_published_cover_image_required';
  END IF;

  image_path := substring(NEW.cover_image FROM '/storage/v1/object/public/workshop-covers/(.*)$');
  IF image_path IS NOT NULL THEN
    image_path := regexp_replace(image_path, '[?#].*$', '');
    IF image_path !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$'
      OR split_part(image_path, '/', 1) <> NEW.mentor_id::text
      OR NOT EXISTS (
        SELECT 1
        FROM storage.objects o
        WHERE o.bucket_id = 'workshop-covers'
          AND o.name = image_path
          AND o.metadata ->> 'mimetype' IN ('image/jpeg', 'image/png', 'image/webp')
          AND CASE
            WHEN o.metadata ->> 'size' ~ '^[0-9]{1,8}$'
              THEN (o.metadata ->> 'size')::integer BETWEEN 1 AND 5242880
            ELSE false
          END
          AND (
            (o.name ~ '\.jpg$' AND o.metadata ->> 'mimetype' = 'image/jpeg')
            OR (o.name ~ '\.png$' AND o.metadata ->> 'mimetype' = 'image/png')
            OR (o.name ~ '\.webp$' AND o.metadata ->> 'mimetype' = 'image/webp')
          )
      ) THEN
      RAISE EXCEPTION 'A published workshop requires a valid cover image.'
        USING ERRCODE = '23514', CONSTRAINT = 'workshops_published_cover_image_required';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.require_published_workshop_cover() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS require_published_workshop_cover ON public.workshops;
CREATE TRIGGER require_published_workshop_cover
BEFORE INSERT OR UPDATE OF status, cover_image, mentor_id
ON public.workshops
FOR EACH ROW
EXECUTE FUNCTION public.require_published_workshop_cover();
