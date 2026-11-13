CREATE TABLE IF NOT EXISTS public.simkl_connections (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  access_token_encrypted text NOT NULL,
  needs_reconnect boolean NOT NULL DEFAULT false,
  scrobble_plays boolean NOT NULL DEFAULT false,
  import_watch_history boolean NOT NULL DEFAULT false,
  sync_watchlist boolean NOT NULL DEFAULT false,
  last_activities jsonb,
  sync_cache jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.simkl_connections ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.simkl_pin_codes (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  user_code_hash text NOT NULL,
  interval_seconds integer NOT NULL,
  expires_at timestamptz NOT NULL,
  last_polled_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.simkl_pin_codes ENABLE ROW LEVEL SECURITY;
