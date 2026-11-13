-- Recreate PIN functions to take the owner explicitly (called only by trusted server code)
DROP FUNCTION IF EXISTS public.set_profile_pin(text, text);
DROP FUNCTION IF EXISTS public.verify_profile_pin(text, text);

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
       SET pin_hash = NULL, pin_salt = NULL, has_pin = false,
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
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_hash text;
  v_salt text;
  v_has boolean;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN false;
  END IF;

  SELECT pin_hash, pin_salt, has_pin
    INTO v_hash, v_salt, v_has
    FROM public.watch_profiles
   WHERE user_id = p_user_id AND id = p_profile_id;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF NOT v_has OR v_hash IS NULL OR v_salt IS NULL THEN
    RETURN true;
  END IF;

  RETURN v_hash = encode(extensions.digest(v_salt || ':' || coalesce(p_pin, ''), 'sha256'), 'hex');
END;
$function$;

-- Only trusted server-side code may execute these SECURITY DEFINER functions
REVOKE ALL ON FUNCTION public.set_profile_pin(uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.verify_profile_pin(uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.username_available(text) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.set_profile_pin(uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.verify_profile_pin(uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.username_available(text) TO service_role;