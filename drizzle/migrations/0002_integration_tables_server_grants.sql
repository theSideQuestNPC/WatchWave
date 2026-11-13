-- Integration token tables are only read and written by trusted server code.
-- No authenticated/anon grants or policies: browsers never touch these rows.
GRANT ALL ON public.trakt_connections TO service_role;
GRANT ALL ON public.trakt_oauth_states TO service_role;
GRANT ALL ON public.simkl_connections TO service_role;
GRANT ALL ON public.simkl_pin_codes TO service_role;
