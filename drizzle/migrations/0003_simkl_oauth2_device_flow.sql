ALTER TABLE public.simkl_pin_codes ADD COLUMN IF NOT EXISTS device_code_encrypted text;
ALTER TABLE public.simkl_connections ADD COLUMN IF NOT EXISTS refresh_token_encrypted text;
ALTER TABLE public.simkl_connections ADD COLUMN IF NOT EXISTS access_token_expires_at timestamptz;