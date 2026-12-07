REVOKE ALL ON public.accounts, public.watch_profiles, public.list_items, public.title_states FROM anon;
REVOKE ALL ON public.trakt_connections, public.trakt_oauth_states, public.simkl_connections, public.simkl_pin_codes FROM anon, authenticated;
GRANT ALL ON public.accounts, public.watch_profiles, public.list_items, public.title_states, public.trakt_connections, public.trakt_oauth_states, public.simkl_connections, public.simkl_pin_codes TO service_role;

CREATE OR REPLACE FUNCTION public.import_watchwave_data(p_profiles jsonb, p_list_items jsonb, p_title_states jsonb, p_mode text)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public AS $$
DECLARE
  owner_id uuid := auth.uid();
BEGIN
  IF owner_id IS NULL THEN RAISE EXCEPTION 'Sign in to import your data'; END IF;
  IF p_mode IS NULL OR p_mode NOT IN ('merge', 'replace') THEN RAISE EXCEPTION 'Invalid import mode'; END IF;
  IF p_profiles IS NULL OR p_list_items IS NULL OR p_title_states IS NULL OR jsonb_typeof(p_profiles) <> 'array' OR jsonb_typeof(p_list_items) <> 'array' OR jsonb_typeof(p_title_states) <> 'array' THEN
    RAISE EXCEPTION 'Invalid backup arrays';
  END IF;
  IF octet_length(p_profiles::text) + octet_length(p_list_items::text) + octet_length(p_title_states::text) > 26214400 OR jsonb_array_length(p_profiles) > 5 OR jsonb_array_length(p_list_items) + jsonb_array_length(p_title_states) > 100000 THEN
    RAISE EXCEPTION 'Backup is too large';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(owner_id::text, 0));
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_profiles) r WHERE jsonb_typeof(r) <> 'object' OR coalesce(r->>'id', '') !~ '^[A-Za-z0-9_-]{1,80}$' OR length(coalesce(r->>'name', '')) NOT BETWEEN 1 AND 60 OR length(coalesce(r->>'avatar', '')) > 2000) THEN
    RAISE EXCEPTION 'Invalid backup profile';
  END IF;
  INSERT INTO public.watch_profiles (user_id, id, name, avatar, kids, has_pin, created_at_ms, updated_at_ms)
    SELECT owner_id, r.id, r.name, coalesce(r.avatar, ''), coalesce(r.kids, false), false, coalesce(r."createdAt", (extract(epoch FROM now()) * 1000)::bigint), (extract(epoch FROM now()) * 1000)::bigint
    FROM jsonb_to_recordset(p_profiles) AS r(id text, name text, avatar text, kids boolean, "createdAt" bigint)
    ON CONFLICT (user_id, id) DO NOTHING;
  IF (SELECT count(*) FROM public.watch_profiles WHERE user_id = owner_id) > 5 THEN RAISE EXCEPTION 'Maximum of 5 profiles'; END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_list_items || p_title_states) r
    WHERE jsonb_typeof(r) <> 'object' OR coalesce(jsonb_typeof(r->'data'), '') <> 'object' OR length(coalesce(r->>'docId', '')) NOT BETWEEN 1 AND 200
      OR NOT EXISTS (SELECT 1 FROM public.watch_profiles p WHERE p.user_id = owner_id AND p.id = r->>'profileId')
  ) OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_list_items) r WHERE coalesce(r->>'list', '') NOT IN ('list', 'continue', 'history', 'liked', 'progress', 'collections')) THEN
    RAISE EXCEPTION 'Invalid backup row';
  END IF;
  IF p_mode = 'replace' THEN
    DELETE FROM public.list_items WHERE user_id = owner_id;
    DELETE FROM public.title_states WHERE user_id = owner_id;
  END IF;
  INSERT INTO public.list_items (user_id, profile_id, list, doc_id, data)
    SELECT owner_id, r."profileId", r.list, r."docId", r.data
    FROM jsonb_to_recordset(p_list_items) AS r("profileId" text, list text, "docId" text, data jsonb)
    ON CONFLICT (user_id, profile_id, list, doc_id) DO NOTHING;
  INSERT INTO public.title_states (user_id, profile_id, doc_id, data)
    SELECT owner_id, r."profileId", r."docId", r.data
    FROM jsonb_to_recordset(p_title_states) AS r("profileId" text, "docId" text, data jsonb)
    ON CONFLICT (user_id, profile_id, doc_id) DO NOTHING;
END;
$$;
REVOKE ALL ON FUNCTION public.import_watchwave_data(jsonb, jsonb, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.import_watchwave_data(jsonb, jsonb, jsonb, text) TO authenticated;