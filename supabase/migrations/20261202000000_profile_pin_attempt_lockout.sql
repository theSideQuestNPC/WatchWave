ALTER TABLE public.watch_profiles
  ADD COLUMN IF NOT EXISTS pin_failed_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS pin_locked_until timestamptz;

CREATE OR REPLACE FUNCTION public.set_profile_pin(p_user_id uuid, p_profile_id text, p_pin text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_salt text;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_pin IS NULL OR p_pin = '' THEN
    UPDATE public.watch_profiles
       SET pin_hash = NULL,
           pin_salt = NULL,
           has_pin = false,
           pin_failed_attempts = 0,
           pin_locked_until = NULL,
           updated_at_ms = (extract(epoch from now()) * 1000)::bigint
     WHERE user_id = p_user_id AND id = p_profile_id;
    RETURN;
  END IF;

  IF p_pin !~ '^[0-9]{4,12}$' THEN
    RAISE EXCEPTION 'PIN must be 4-12 digits';
  END IF;

  v_salt := encode(extensions.gen_random_bytes(12), 'hex');

  UPDATE public.watch_profiles
     SET pin_salt = v_salt,
         pin_hash = encode(extensions.digest(v_salt || ':' || p_pin, 'sha256'), 'hex'),
         has_pin = true,
         pin_failed_attempts = 0,
         pin_locked_until = NULL,
         updated_at_ms = (extract(epoch from now()) * 1000)::bigint
   WHERE user_id = p_user_id AND id = p_profile_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profile not found';
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.verify_profile_pin(p_user_id uuid, p_profile_id text, p_pin text)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_hash text;
  v_salt text;
  v_has boolean;
  v_failed_attempts integer;
  v_locked_until timestamptz;
  v_matches boolean;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN false;
  END IF;

  SELECT pin_hash, pin_salt, has_pin, pin_failed_attempts, pin_locked_until
    INTO v_hash, v_salt, v_has, v_failed_attempts, v_locked_until
    FROM public.watch_profiles
   WHERE user_id = p_user_id AND id = p_profile_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF NOT v_has OR v_hash IS NULL OR v_salt IS NULL THEN
    RETURN true;
  END IF;

  IF v_locked_until IS NOT NULL AND v_locked_until > now() THEN
    RETURN false;
  END IF;

  v_matches := v_hash = encode(extensions.digest(v_salt || ':' || coalesce(p_pin, ''), 'sha256'), 'hex');
  IF v_matches THEN
    UPDATE public.watch_profiles
       SET pin_failed_attempts = 0, pin_locked_until = NULL
     WHERE user_id = p_user_id AND id = p_profile_id;
    RETURN true;
  END IF;

  v_failed_attempts := CASE
    WHEN v_locked_until IS NOT NULL AND v_locked_until <= now() THEN 1
    ELSE v_failed_attempts + 1
  END;
  UPDATE public.watch_profiles
     SET pin_failed_attempts = v_failed_attempts,
         pin_locked_until = CASE
           WHEN v_failed_attempts >= 5 THEN now() + interval '15 minutes'
           ELSE NULL
         END
   WHERE user_id = p_user_id AND id = p_profile_id;
  RETURN false;
END;
$function$;

REVOKE ALL ON FUNCTION public.set_profile_pin(uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.verify_profile_pin(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_profile_pin(uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.verify_profile_pin(uuid, text, text) TO service_role;
