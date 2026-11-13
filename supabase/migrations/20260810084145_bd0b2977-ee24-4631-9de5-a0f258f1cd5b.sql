-- Delta-sync indexes: fetch only rows changed since last sync
CREATE INDEX IF NOT EXISTS title_states_sync_idx
  ON public.title_states (user_id, profile_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS list_items_sync_idx
  ON public.list_items (user_id, profile_id, list, updated_at DESC);

CREATE INDEX IF NOT EXISTS watch_profiles_sync_idx
  ON public.watch_profiles (user_id, updated_at DESC);

-- Realtime for cross-device list/profile propagation
ALTER TABLE public.list_items REPLICA IDENTITY FULL;
ALTER TABLE public.watch_profiles REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'list_items'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.list_items;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'watch_profiles'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.watch_profiles;
  END IF;
END $$;