-- Extensions
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- Shared updated_at trigger
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- ── accounts ──────────────────────────────────────────────────────────────
CREATE TABLE public.accounts (
  user_id uuid PRIMARY KEY,
  username text NOT NULL,
  email text,
  provider text NOT NULL DEFAULT 'password',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX accounts_username_key ON public.accounts (lower(username));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.accounts TO authenticated;
GRANT ALL ON public.accounts TO service_role;
ALTER TABLE public.accounts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "accounts_select_own" ON public.accounts
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "accounts_insert_own" ON public.accounts
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "accounts_update_own" ON public.accounts
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "accounts_delete_own" ON public.accounts
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE TRIGGER accounts_set_updated_at BEFORE UPDATE ON public.accounts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ── watch_profiles ────────────────────────────────────────────────────────
CREATE TABLE public.watch_profiles (
  user_id uuid NOT NULL,
  id text NOT NULL,
  name text NOT NULL,
  avatar text NOT NULL DEFAULT '',
  kids boolean NOT NULL DEFAULT false,
  has_pin boolean NOT NULL DEFAULT false,
  pin_hash text,
  pin_salt text,
  created_at_ms bigint NOT NULL DEFAULT (extract(epoch from now()) * 1000)::bigint,
  updated_at_ms bigint NOT NULL DEFAULT (extract(epoch from now()) * 1000)::bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, id)
);

-- PIN secrets are deliberately excluded from client column privileges.
GRANT SELECT (user_id, id, name, avatar, kids, has_pin, created_at_ms, updated_at_ms, created_at, updated_at)
  ON public.watch_profiles TO authenticated;
GRANT INSERT (user_id, id, name, avatar, kids, has_pin, created_at_ms, updated_at_ms)
  ON public.watch_profiles TO authenticated;
GRANT UPDATE (name, avatar, kids, updated_at_ms)
  ON public.watch_profiles TO authenticated;
GRANT DELETE ON public.watch_profiles TO authenticated;
GRANT ALL ON public.watch_profiles TO service_role;
ALTER TABLE public.watch_profiles ENABLE ROW LEVEL SECURITY;

CREATE POLICY "watch_profiles_select_own" ON public.watch_profiles
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "watch_profiles_insert_own" ON public.watch_profiles
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "watch_profiles_update_own" ON public.watch_profiles
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "watch_profiles_delete_own" ON public.watch_profiles
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE TRIGGER watch_profiles_set_updated_at BEFORE UPDATE ON public.watch_profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ── title_states ──────────────────────────────────────────────────────────
CREATE TABLE public.title_states (
  user_id uuid NOT NULL,
  profile_id text NOT NULL,
  doc_id text NOT NULL,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, profile_id, doc_id)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.title_states TO authenticated;
GRANT ALL ON public.title_states TO service_role;
ALTER TABLE public.title_states ENABLE ROW LEVEL SECURITY;

CREATE POLICY "title_states_select_own" ON public.title_states
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "title_states_insert_own" ON public.title_states
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "title_states_update_own" ON public.title_states
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "title_states_delete_own" ON public.title_states
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE TRIGGER title_states_set_updated_at BEFORE UPDATE ON public.title_states
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.title_states REPLICA IDENTITY FULL;
ALTER PUBLICATION supabase_realtime ADD TABLE public.title_states;

-- ── list_items ────────────────────────────────────────────────────────────
CREATE TABLE public.list_items (
  user_id uuid NOT NULL,
  profile_id text NOT NULL,
  list text NOT NULL,
  doc_id text NOT NULL,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, profile_id, list, doc_id)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.list_items TO authenticated;
GRANT ALL ON public.list_items TO service_role;
ALTER TABLE public.list_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY "list_items_select_own" ON public.list_items
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "list_items_insert_own" ON public.list_items
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "list_items_update_own" ON public.list_items
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "list_items_delete_own" ON public.list_items
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE TRIGGER list_items_set_updated_at BEFORE UPDATE ON public.list_items
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ── Username availability ────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.username_available(candidate text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT candidate ~ '^[a-z0-9_]{3,20}$'
     AND NOT EXISTS (
       SELECT 1 FROM public.accounts a WHERE lower(a.username) = lower(candidate)
     );
$$;

REVOKE ALL ON FUNCTION public.username_available(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.username_available(text) TO anon, authenticated, service_role;

-- ── Profile PIN handling ─────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.set_profile_pin(p_profile_id text, p_pin text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_salt text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_pin IS NULL OR p_pin = '' THEN
    UPDATE public.watch_profiles
       SET pin_hash = NULL, pin_salt = NULL, has_pin = false,
           updated_at_ms = (extract(epoch from now()) * 1000)::bigint
     WHERE user_id = auth.uid() AND id = p_profile_id;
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
   WHERE user_id = auth.uid() AND id = p_profile_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profile not found';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.set_profile_pin(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_profile_pin(text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.verify_profile_pin(p_profile_id text, p_pin text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_hash text;
  v_salt text;
  v_has boolean;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN false;
  END IF;

  SELECT pin_hash, pin_salt, has_pin
    INTO v_hash, v_salt, v_has
    FROM public.watch_profiles
   WHERE user_id = auth.uid() AND id = p_profile_id;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF NOT v_has OR v_hash IS NULL OR v_salt IS NULL THEN
    RETURN true;
  END IF;

  RETURN v_hash = encode(extensions.digest(v_salt || ':' || coalesce(p_pin, ''), 'sha256'), 'hex');
END;
$$;

REVOKE ALL ON FUNCTION public.verify_profile_pin(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_profile_pin(text, text) TO authenticated, service_role;