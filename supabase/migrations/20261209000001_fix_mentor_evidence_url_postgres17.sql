CREATE OR REPLACE FUNCTION public.is_valid_mentor_evidence_url(
  p_url text,
  p_required_hostname text DEFAULT ''
)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
STRICT
SET search_path = ''
AS $$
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
    AND right(normalized_host, length(p_required_hostname) + 1) <> ('.' || p_required_hostname) THEN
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

REVOKE ALL ON FUNCTION public.is_valid_mentor_evidence_url(text, text)
  FROM PUBLIC, anon, authenticated;