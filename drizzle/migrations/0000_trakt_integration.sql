CREATE TABLE IF NOT EXISTS public.trakt_connections (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  access_token_encrypted text NOT NULL,
  refresh_token_encrypted text NOT NULL,
  expires_at timestamptz NOT NULL,
  username text,
  needs_reconnect boolean NOT NULL DEFAULT false,
  scrobble_plays boolean NOT NULL DEFAULT true,
  import_watch_history boolean NOT NULL DEFAULT false,
  sync_watchlist boolean NOT NULL DEFAULT false,
  last_activities jsonb,
  sync_cache jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.trakt_connections ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.trakt_oauth_states (
  state_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  verifier_encrypted text NOT NULL,
  expires_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.trakt_oauth_states ENABLE ROW LEVEL SECURITY;
