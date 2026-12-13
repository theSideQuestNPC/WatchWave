// Auth page with a full-bleed live poster mosaic behind the sign-in form.
// Netflix-style palette. Redirects to /onboarding for new users, /profiles otherwise.
import { useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useState, type CSSProperties, type FormEvent } from "react";
import { useAuth } from "@/lib/authContext";
import { friendlyError } from "@/lib/errors";
import { api } from "@/lib/api";
import { AppDownloadModal } from "@/components/AppDownloadModal";
import { WatchWaveLogo } from "@/components/WatchWaveLogo";
import { Download, UserRound, ArrowRight, Snowflake, Loader2 } from "lucide-react";
import { RECOVERY_EMAIL_KEY } from "@/lib/passwordRecovery";
import { Button } from "@/components/ui/button";
// HALLOWEEN

// Debounce delay for the live "username available?" check on the sign-up form.
const USERNAME_CHECK_MS = 400;
const AUTH_WALL_CACHE_KEY = "watchwave_auth_wall_assets_v4";
const AUTH_WALL_SEED_KEY = "watchwave_auth_wall_seed_v1";
const DEFAULT_WALL_SEED = 0x57a7c4e1;
const AUTH_WALL_ROW_COUNT = 8;
const AUTH_WALL_ROW_WIDTH = 2900;
const AUTH_WALL_GAP = 12;
const LOW_VISIBILITY_BACKDROPS = new Set(["3icyRAqgakNcQn6aDVz9libFmBA.jpg"]);

type WallAsset = {
  id: number;
  type: "movie" | "tv" | "anime";
  poster: string;
  backdrop?: string;
  backdropChecked?: boolean;
};

type WallTile = {
  id: string;
  landscape: boolean;
  src?: string;
};

type WallRow = {
  id: number;
  offset: number;
  tiles: WallTile[];
};

function seededRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleWithSeed<T>(items: T[], random: () => number): T[] {
  const shuffled = [...items];
  for (let index = shuffled.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [shuffled[index], shuffled[other]] = [shuffled[other], shuffled[index]];
  }
  return shuffled;
}

function resizeTmdbImage(url: string, size: "w342" | "w780") {
  return url.replace(/(\/t\/p\/)(?:w\d+|original)(\/)/, `$1${size}$2`);
}

let authWallBackdropRequest: Promise<WallAsset[]> | null = null;

function loadEnglishBackdrops(assets: WallAsset[]): Promise<WallAsset[]> {
  if (authWallBackdropRequest) return authWallBackdropRequest;
  authWallBackdropRequest = (async () => {
    const candidates = assets.filter((asset) => asset.type !== "anime" && !asset.backdropChecked);
    const selected = [
      ...candidates.filter((asset) => asset.type === "movie").slice(0, 6),
      ...candidates.filter((asset) => asset.type === "tv").slice(0, 6),
    ];
    const results = await Promise.all(
      selected.map(async (asset) => {
        try {
          const images = await api.cardArt(asset.type as "movie" | "tv", asset.id);
          const path = images.backdrops?.find(
            (backdrop: { iso_639_1?: string | null; file_path?: string }) =>
              backdrop.iso_639_1 === "en" &&
              backdrop.file_path &&
              !LOW_VISIBILITY_BACKDROPS.has(backdrop.file_path.split("/").pop() ?? ""),
          )?.file_path;
          return {
            ...asset,
            backdrop: path ? `https://image.tmdb.org/t/p/w780${path}` : undefined,
            backdropChecked: true,
          };
        } catch {
          return { ...asset, backdropChecked: true };
        }
      }),
    );
    const enriched = new Map(results.map((asset) => [`${asset.type}:${asset.id}`, asset]));
    return assets.map((asset) => {
      const result = enriched.get(`${asset.type}:${asset.id}`);
      return result ?? { ...asset, backdropChecked: true };
    });
  })();
  return authWallBackdropRequest;
}

let authWallRequest: Promise<WallAsset[]> | null = null;

function getAuthWallAssets(): Promise<WallAsset[]> {
  if (authWallRequest) return authWallRequest;
  authWallRequest = (async () => {
    try {
      const cached = sessionStorage.getItem(AUTH_WALL_CACHE_KEY);
      if (cached) {
        const parsed = JSON.parse(cached) as WallAsset[];
        if (Array.isArray(parsed) && parsed.length) return parsed;
      }
    } catch {
      // Storage may be unavailable; continue with the network request.
    }

    const items = await api.authWallMedia().catch(() => []);
    const assets: WallAsset[] = [];
    const seen = new Set<string>();
    for (const item of items) {
      if (!item.poster || seen.has(item.poster)) continue;
      seen.add(item.poster);
      assets.push({
        id: item.id,
        type: item.type,
        poster: resizeTmdbImage(item.poster, "w342"),
      });
    }
    try {
      sessionStorage.setItem(AUTH_WALL_CACHE_KEY, JSON.stringify(assets));
    } catch {
      // The wall still renders when session storage is unavailable.
    }
    return assets;
  })().catch(() => []);
  return authWallRequest;
}

function buildWallRows(seed: number, assets: WallAsset[]): WallRow[] {
  const random = seededRandom(seed);
  const posters = shuffleWithSeed(
    assets.filter((asset) => asset.poster),
    random,
  );
  const backdrops = shuffleWithSeed(
    assets.filter((asset) => asset.backdrop),
    random,
  );
  let posterIndex = 0;
  let backdropIndex = 0;
  let tileId = 0;
  const usedOffsets = new Set<number>();

  return Array.from({ length: AUTH_WALL_ROW_COUNT }, (_, rowIndex) => {
    const tiles: WallTile[] = [];
    let rowWidth = 0;
    let previousLandscape = false;
    while (rowWidth < AUTH_WALL_ROW_WIDTH) {
      const landscape: boolean = backdrops.length > 0 && random() < 0.54 && !previousLandscape;
      const width = landscape ? 400 : 150;
      const pool = landscape ? backdrops : posters;
      const asset = pool.length
        ? pool[(landscape ? backdropIndex++ : posterIndex++) % pool.length]
        : undefined;
      tiles.push({
        id: `wall-${rowIndex}-${tileId++}`,
        landscape,
        src: landscape ? asset?.backdrop : asset?.poster,
      });
      rowWidth += width + (tiles.length > 1 ? AUTH_WALL_GAP : 0);
      previousLandscape = landscape;
    }
    let offset = -Math.floor(random() * 381);
    while (usedOffsets.has(offset)) offset = -Math.floor(random() * 381);
    usedOffsets.add(offset);
    return {
      id: rowIndex,
      offset,
      tiles,
    };
  });
}

export function AuthPosterWall({
  step = 2,
  welcome = false,
}: {
  step?: number;
  welcome?: boolean;
}) {
  const [seed, setSeed] = useState(DEFAULT_WALL_SEED);
  const [rows, setRows] = useState(() => buildWallRows(DEFAULT_WALL_SEED, []));

  useEffect(() => {
    let active = true;
    let wallSeed = DEFAULT_WALL_SEED;
    try {
      const cachedSeed = Number(sessionStorage.getItem(AUTH_WALL_SEED_KEY));
      if (Number.isFinite(cachedSeed) && cachedSeed > 0) {
        wallSeed = cachedSeed;
      } else {
        wallSeed = Math.floor(Math.random() * 0x7fffffff) + 1;
        sessionStorage.setItem(AUTH_WALL_SEED_KEY, String(wallSeed));
      }
    } catch {
      // Use the deterministic default when session storage is unavailable.
    }
    setSeed(wallSeed);
    setRows(buildWallRows(wallSeed, []));
    void getAuthWallAssets().then((assets) => {
      if (!active) return;
      setRows(buildWallRows(wallSeed, assets));
      void loadEnglishBackdrops(assets).then((enriched) => {
        if (!active) return;
        setRows(buildWallRows(wallSeed, enriched));
        try {
          sessionStorage.setItem(AUTH_WALL_CACHE_KEY, JSON.stringify(enriched));
        } catch {
          // The wall remains usable when session storage is unavailable.
        }
      });
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div
      className={`auth-bg ${welcome ? "is-welcome" : ""}`}
      aria-hidden="true"
      style={{ "--wall-sx": `${welcome ? -70 : -40 * step}px` } as CSSProperties}
    >
      <div className="auth-wall" data-wall-seed={seed}>
        {rows.map((row) => (
          <div className="auth-wall-row" key={row.id} style={{ marginLeft: row.offset }}>
            {row.tiles.map((tile) => (
              <div
                className={`auth-wall-tile ${tile.landscape ? "is-landscape" : "is-portrait"}`}
                key={tile.id}
              >
                {tile.src && (
                  <img
                    src={tile.src}
                    alt=""
                    aria-hidden="true"
                    width={tile.landscape ? 400 : 150}
                    height={225}
                    loading="lazy"
                    decoding="async"
                    onError={(event) => {
                      event.currentTarget.style.display = "none";
                    }}
                  />
                )}
              </div>
            ))}
          </div>
        ))}
      </div>
      <div className={`auth-vignette ${welcome ? "is-welcome" : ""}`} />
    </div>
  );
}

export function AuthPage() {
  const {
    signUp,
    signIn,
    continueAsGuest,
    rememberMe,
    setRememberMe,
    sendPasswordReset,
    checkUsernameAvailable,
  } = useAuth();
  const navigate = useNavigate();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [identifier, setIdentifier] = useState(""); // email OR username on sign-in; email only on sign-up
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [username, setUsername] = useState("");
  const [remember, setRemember] = useState(rememberMe);
  const [errField, setErrField] = useState<
    "email" | "password" | "confirmPassword" | "username" | "form" | null
  >(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [guestStarting, setGuestStarting] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [appDownloadsOpen, setAppDownloadsOpen] = useState(false);

  // Live username availability state — only meaningful in "signup" mode.
  type UStatus = "idle" | "checking" | "invalid" | "taken" | "available";
  const [usernameStatus, setUsernameStatus] = useState<UStatus>("idle");

  // Forgot-password modal state.
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotIdentifier, setForgotIdentifier] = useState("");
  const [forgotBusy, setForgotBusy] = useState(false);
  const [forgotMsg, setForgotMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    if (!forgotOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !forgotBusy) {
        event.preventDefault();
        setForgotOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [forgotBusy, forgotOpen]);

  // Restore remembered identifier from previous sessions. `remember` itself
  // is seeded from the auth context so it reflects the live preference.
  useEffect(() => {
    try {
      const savedId =
        localStorage.getItem("pf_remember_identifier") ?? localStorage.getItem("pf_remember_email");
      if (savedId) setIdentifier(savedId);
      // Google sign-in via redirect fallback with no linked account leaves a
      // one-shot hint in sessionStorage — surface it and switch to sign-up.
      const noAcct = sessionStorage.getItem("pf_google_no_account");
      if (noAcct !== null) {
        sessionStorage.removeItem("pf_google_no_account");
        setMode("signup");
        if (noAcct) setIdentifier(noAcct);
        setErr(
          "No WatchWave account is linked to that Google email. Finish signing up below to create one.",
        );
        setErrField("form");
      }
    } catch {
      /* storage blocked */
    }
  }, []);

  // Keep the local checkbox in sync with the context's remembered preference
  // (context hydrates from localStorage in its own useEffect, which resolves
  // after this component's initial render).
  useEffect(() => {
    setRemember(rememberMe);
  }, [rememberMe]);

  // Toggling "Remember me" applies immediately — even before the user submits
  // — so the current auth session's persistence is switched right away.
  const toggleRemember = (next: boolean) => {
    setRemember(next);
    void setRememberMe(next);
    try {
      if (!next) localStorage.removeItem("pf_remember_identifier");
    } catch {
      /* ignore */
    }
  };

  // Debounced live username availability check (sign-up mode only).
  useEffect(() => {
    if (mode !== "signup") {
      setUsernameStatus("idle");
      return;
    }
    const raw = username.trim();
    if (!raw) {
      setUsernameStatus("idle");
      return;
    }
    const normalized = raw.toLowerCase();
    if (!/^[a-z0-9_]{3,20}$/.test(normalized)) {
      setUsernameStatus("invalid");
      return;
    }
    setUsernameStatus("checking");
    let cancelled = false;
    const t = window.setTimeout(async () => {
      try {
        const ok = await checkUsernameAvailable(normalized);
        if (!cancelled) setUsernameStatus(ok ? "available" : "taken");
      } catch {
        if (!cancelled) setUsernameStatus("idle");
      }
    }, USERNAME_CHECK_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [username, mode, checkUsernameAvailable]);

  const goAfterAuth = (isNew: boolean) => navigate({ to: isNew ? "/onboarding" : "/profiles" });
  const clearErr = () => {
    setErr(null);
    setErrField(null);
  };
  const validEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());

  /** Rejects weak passwords: short, repeated chars, obvious sequences, or
   *  anything that contains the user's username / email local-part. */
  function validatePasswordStrength(pw: string, uname: string, email: string): string | null {
    if (pw.length < 8) return "Password must be at least 8 characters.";
    // Repetition: 3+ identical characters in a row (e.g. "aaa", "111").
    if (/(.)\1{2,}/.test(pw)) return "Password can't repeat the same character 3+ times in a row.";
    // Sequential runs of 4+ (abcd, 1234, qwer, and their reverses).
    const seqs = ["abcdefghijklmnopqrstuvwxyz", "0123456789", "qwertyuiop", "asdfghjkl", "zxcvbnm"];
    const low = pw.toLowerCase();
    for (const s of seqs) {
      const rev = s.split("").reverse().join("");
      for (let i = 0; i <= s.length - 4; i++) {
        if (low.includes(s.slice(i, i + 4)))
          return 'Password can\'t contain simple sequences like "1234" or "abcd".';
        if (low.includes(rev.slice(i, i + 4)))
          return 'Password can\'t contain simple sequences like "1234" or "abcd".';
      }
    }
    // Short repeating patterns like "abab", "abcabc".
    if (/^(.{1,3})\1+$/.test(pw)) return "Password can't be a repeating pattern.";
    // Must not contain the username or the email local-part (min 3 chars to avoid false positives).
    const uLow = uname.trim().toLowerCase();
    if (uLow.length >= 3 && low.includes(uLow)) return "Password can't contain your username.";
    const emailLocal = email.split("@")[0]?.trim().toLowerCase() ?? "";
    if (emailLocal.length >= 3 && low.includes(emailLocal))
      return "Password can't contain your email name.";
    return null;
  }

  const openForgot = () => {
    setForgotIdentifier(identifier.trim());
    setForgotMsg(null);
    setForgotOpen(true);
  };
  const submitForgot = async (e: FormEvent) => {
    e.preventDefault();
    setForgotMsg(null);
    if (!forgotIdentifier.trim()) {
      setForgotMsg({ kind: "err", text: "Enter your email address." });
      return;
    }
    setForgotBusy(true);
    try {
      await sendPasswordReset(forgotIdentifier.trim());
      try {
        sessionStorage.setItem(RECOVERY_EMAIL_KEY, forgotIdentifier.trim().toLowerCase());
      } catch {
        /* optional convenience */
      }
      setForgotOpen(false);
      await navigate({ to: "/reset-password" });
    } catch (e) {
      setForgotMsg({ kind: "err", text: friendlyError(e) });
    } finally {
      setForgotBusy(false);
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    clearErr();
    const id = identifier.trim();
    if (mode === "signup") {
      if (!validEmail(id)) {
        setErr("Enter a valid email address.");
        setErrField("email");
        return;
      }
      if (!username.trim()) {
        setErr("Please enter a username.");
        setErrField("username");
        return;
      }
      if (usernameStatus === "invalid") {
        setErr("Username must be 3–20 lowercase letters, numbers or underscores.");
        setErrField("username");
        return;
      }
      if (usernameStatus === "taken") {
        setErr("That username is already taken. Try another.");
        setErrField("username");
        return;
      }
      if (!agreed) {
        setErr("Please agree to the Terms of Use and Privacy Policy to continue.");
        setErrField("form");
        return;
      }
    } else if (!id) {
      setErr("Enter your email address.");
      setErrField("email");
      return;
    }
    if (mode === "signup") {
      const strengthErr = validatePasswordStrength(password, username, id);
      if (strengthErr) {
        setErr(strengthErr);
        setErrField("password");
        return;
      }
      if (password !== confirmPassword) {
        setErr("Passwords don't match.");
        setErrField("confirmPassword");
        return;
      }
    } else if (password.length < 6) {
      setErr("Password must be at least 6 characters.");
      setErrField("password");
      return;
    }

    setBusy(true);
    try {
      try {
        if (remember) localStorage.setItem("pf_remember_identifier", id);
        else localStorage.removeItem("pf_remember_identifier");
      } catch {
        /* ignore */
      }
      if (mode === "signup") {
        await signUp(id, password, username.trim(), remember);
        goAfterAuth(true);
      } else {
        await signIn(id, password, remember);
        goAfterAuth(false);
      }
      // Keep `busy` true through navigation — the button label stays
      // "Signing in…" / "Creating account…" until this page unmounts.
      return;
    } catch (e: unknown) {
      const msg = friendlyError(e);
      setErr(msg);
      const code = (e as { code?: string })?.code;
      if (code === "pf/username-taken") setErrField("username");
      else if (code === "pf/invalid-username") setErrField("username");
      else if (
        code === "email_exists" ||
        code === "user_already_exists" ||
        code === "pf/unknown-username" ||
        code === "pf/invalid-identifier" ||
        code === "pf/email-required" ||
        code === "email_not_confirmed" ||
        code?.includes("email")
      )
        setErrField("email");
      else if (
        code === "invalid_credentials" ||
        code === "invalid_grant" ||
        code === "weak_password" ||
        code?.includes("password") ||
        code === "auth/invalid-credential" ||
        code === "auth/wrong-password"
      )
        setErrField("password");
      else setErrField("form");

      setBusy(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="absolute top-4 right-4 z-30 flex items-center gap-2">
        <button
          type="button"
          onClick={() => setAppDownloadsOpen(true)}
          aria-label="Download WatchWave apps"
          title="Download WatchWave apps"
          className="flex items-center gap-2 pr-4 text-white hover:text-white/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white text-sm font-medium"
        >
          <Download size={16} />
          Download our apps
        </button>
      </div>
      <AuthPosterWall />
      <div className="auth-content relative z-[1] flex min-h-screen w-full flex-col px-6 py-8 sm:px-10 md:px-14 lg:px-16 lg:py-10">
        {/* LEFT — form column */}
        <div className="relative flex min-h-[calc(100vh-4rem)] w-full flex-col lg:min-h-[calc(100vh-5rem)]">
          <Link
            to="/"
            aria-label="WatchWave home"
            className="relative z-10 inline-flex items-center"
          >
            <WatchWaveLogo
              alt="WATCHWAVE"
              className="watchwave-wordmark-image auth-wordmark-image pointer-events-none"
            />
          </Link>

          <div className="relative z-10 flex flex-1 flex-col justify-center max-w-[640px] w-full mx-auto py-10">
            <div className="auth-card rounded-md px-6 py-8 sm:px-10 sm:py-12 shadow-[0_20px_60px_rgba(0,0,0,0.7)]">
              <h1 className="text-[clamp(2rem,3vw,2.75rem)] leading-[1.15] font-display font-bold tracking-wide">
                {mode === "signin" ? "Sign In" : "Sign Up"}
              </h1>
              <p className="mt-3 text-base text-white/60 max-w-md">
                {mode === "signin"
                  ? "Keep watching movies, TV shows, and anime, plus enjoy live TV and sports across your devices."
                  : "Save your list, sync progress everywhere, and jump back in on any screen."}
              </p>

              <div className="guest-seasonal-card mt-5 rounded-xl border p-3">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy || guestStarting}
                  aria-busy={guestStarting}
                  className="h-auto min-h-12 w-full justify-between gap-2 py-3 text-sm font-semibold transition-[transform,background-color] active:scale-[0.985] disabled:opacity-100 sm:text-base"
                  onClick={async () => {
                    if (guestStarting) return;
                    setGuestStarting(true);
                    try {
                      continueAsGuest();
                      // Let the browser paint the loading state so the tap visibly registers.
                      await new Promise((resolve) =>
                        requestAnimationFrame(() => requestAnimationFrame(resolve)),
                      );
                      await navigate({ to: "/" });
                    } catch {
                      setErr("Guest mode needs browser storage. Please allow it and try again.");
                      setErrField("form");
                    } finally {
                      setGuestStarting(false);
                    }
                  }}
                >
                  <span className="inline-flex min-w-0 items-center gap-2">
                    {guestStarting ? (
                      <Loader2 size={19} className="shrink-0 animate-spin" aria-hidden="true" />
                    ) : (
                      <UserRound size={19} className="shrink-0" />
                    )}
                    {guestStarting ? "Opening guest mode…" : "Continue as guest"}
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-2"><Snowflake size={16} className="guest-seasonal-mark" aria-hidden="true" /><ArrowRight size={18} /></span>
                </Button>
                <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                  No account needed. Progress stays on this device only. Collections,
                  likes/dislikes, match percentages and Christmas mode require an account.
                </p>
              </div>

              <div className="mt-5 flex items-center gap-3 text-xs uppercase tracking-wider text-white/40"><span className="h-px flex-1 bg-white/15" />or<span className="h-px flex-1 bg-white/15" /></div>
              <form onSubmit={submit} className="mt-5 space-y-3">
                {mode === "signup" && (
                  <div>
                    <Field
                      value={username}
                      onChange={(v) => {
                        setUsername(v);
                        if (errField === "username") clearErr();
                      }}
                      placeholder="Username"
                      autoComplete="username"
                      error={errField === "username" ? err : null}
                    />
                    <UsernameHint status={usernameStatus} value={username.trim()} />
                  </div>
                )}
                <Field
                  type={mode === "signup" ? "email" : "text"}
                  value={identifier}
                  onChange={(v) => {
                    setIdentifier(v);
                    if (errField === "email") clearErr();
                  }}
                  placeholder="you@email.com"
                  autoComplete="email"
                  error={errField === "email" ? err : null}
                />
                <div className="relative">
                  <Field
                    type={showPw ? "text" : "password"}
                    value={password}
                    onChange={(v) => {
                      setPassword(v);
                      if (errField === "password") clearErr();
                    }}
                    placeholder="Password"
                    autoComplete={mode === "signup" ? "new-password" : "current-password"}
                    error={errField === "password" ? err : null}
                  />
                  <button
                    type="button"
                    aria-label={showPw ? "Hide password" : "Show password"}
                    onClick={() => setShowPw((s) => !s)}
                    className="absolute right-3 top-[18px] text-white/50 hover:text-white p-1"
                  >
                    <EyeIcon open={showPw} />
                  </button>
                </div>
                {mode === "signup" && (
                  <>
                    <div className="relative">
                      <Field
                        type={showConfirmPw ? "text" : "password"}
                        value={confirmPassword}
                        onChange={(v) => {
                          setConfirmPassword(v);
                          if (errField === "confirmPassword") clearErr();
                        }}
                        placeholder="Confirm password"
                        autoComplete="new-password"
                        error={errField === "confirmPassword" ? err : null}
                      />
                      <button
                        type="button"
                        aria-label={showConfirmPw ? "Hide password" : "Show password"}
                        onClick={() => setShowConfirmPw((s) => !s)}
                        className="absolute right-3 top-[18px] text-white/50 hover:text-white p-1"
                      >
                        <EyeIcon open={showConfirmPw} />
                      </button>
                    </div>
                    <p className="text-[11px] text-white/50 leading-relaxed ml-1">
                      Use at least 8 characters. Avoid repeated characters, obvious sequences like
                      "1234", or anything containing your username or email.
                    </p>
                  </>
                )}

                {mode === "signin" && (
                  <div className="flex items-center justify-between text-sm pt-1">
                    <label className="inline-flex items-center gap-2 text-white/70 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={remember}
                        onChange={(e) => toggleRemember(e.target.checked)}
                        className="w-4 h-4 rounded bg-white/10 border border-white/20 accent-[#E50914]"
                      />
                      Remember me
                    </label>
                    <button
                      type="button"
                      onClick={openForgot}
                      className="text-white/70 hover:text-white font-medium"
                    >
                      Forgot password?
                    </button>
                  </div>
                )}

                {mode === "signup" && (
                  <label className="flex items-start gap-2 text-xs text-white/70 pt-1 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={agreed}
                      onChange={(e) => {
                        setAgreed(e.target.checked);
                        if (errField === "form") clearErr();
                      }}
                      className="mt-0.5 w-4 h-4 rounded bg-white/10 border border-white/20 accent-[#E50914] shrink-0"
                    />
                    <span>
                      I agree to the{" "}
                      <Link
                        to="/terms"
                        target="_blank"
                        className="text-white underline hover:text-[var(--brand)]"
                      >
                        Terms of Use
                      </Link>{" "}
                      and{" "}
                      <Link
                        to="/privacy"
                        target="_blank"
                        className="text-white underline hover:text-[var(--brand)]"
                      >
                        Privacy Policy
                      </Link>
                      .
                    </span>
                  </label>
                )}

                {err && errField === "form" && (
                  <div
                    role="alert"
                    className="text-sm text-[#ffb020] bg-[#ffb020]/10 border-l-2 border-[#ffb020] px-3 py-2 rounded-sm"
                  >
                    {err}
                  </div>
                )}

                <button
                  disabled={busy}
                  type="submit"
                  className="mt-2 w-full bg-[#E50914] hover:bg-[#f6121d] disabled:opacity-60 rounded-md py-3 font-bold text-base tracking-wide transition inline-flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  {busy && (
                    <span className="w-4 h-4 border-2 border-white/60 border-t-transparent rounded-full animate-spin" />
                  )}
                  {busy
                    ? mode === "signin"
                      ? "Signing in…"
                      : "Creating account…"
                    : mode === "signin"
                      ? "Sign In"
                      : "Sign Up"}
                </button>
              </form>

              <p className="text-[11px] text-white/50 mt-4 leading-relaxed">
                By {mode === "signin" ? "signing in" : "signing up"}, you agree to WatchWave's{" "}
                <Link
                  to="/terms"
                  target="_blank"
                  className="text-white/80 underline hover:text-[var(--brand)]"
                >
                  Terms of Use
                </Link>{" "}
                and{" "}
                <Link
                  to="/privacy"
                  target="_blank"
                  className="text-white/80 underline hover:text-[var(--brand)]"
                >
                  Privacy Policy
                </Link>
                .
              </p>

              <p className="text-white/70 text-sm mt-8 tracking-wide">
                {mode === "signin" ? "New to WatchWave?" : "Already a member?"}{" "}
                <button
                  type="button"
                  onClick={() => {
                    clearErr();
                    if (mode === "signin")
                      navigate({ to: "/signup/$step", params: { step: "welcome" } });
                    else setMode("signin");
                  }}
                  className="text-white font-semibold hover:underline tracking-wide"
                >
                  {mode === "signin" ? "Create new account" : "Sign in"}
                </button>
              </p>
            </div>
          </div>

          <p className="relative z-10 text-[11px] text-white/70 mt-auto">
            © {new Date().getFullYear()} WatchWave. All rights reserved.
          </p>
        </div>
      </div>

      {/* ── Forgot-password modal ──────────────────────────── */}
      <AppDownloadModal open={appDownloadsOpen} onClose={() => setAppDownloadsOpen(false)} />

      {forgotOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pf-forgot-title"
          className="fixed inset-0 z-[400] bg-black/85 grid place-items-center p-4"
          onClick={() => !forgotBusy && setForgotOpen(false)}
        >
          <form
            onSubmit={submitForgot}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-zinc-950 border border-white/10 rounded-xl p-6 text-white shadow-2xl"
          >
            <h2 id="pf-forgot-title" className="text-xl font-bold">
              Reset your password
            </h2>
            <p className="mt-2 text-sm text-white/70 leading-relaxed">
              Enter the email address on your account to receive a password reset code.
            </p>
            <div className="mt-4">
              <Field
                value={forgotIdentifier}
                onChange={(v) => {
                  setForgotIdentifier(v);
                  setForgotMsg(null);
                }}
                placeholder="you@email.com"
                autoComplete="email"
              />
            </div>
            {forgotMsg && (
              <div
                role="alert"
                className={`mt-3 text-sm px-3 py-2 rounded-sm border-l-2 ${
                  forgotMsg.kind === "ok"
                    ? "text-emerald-300 bg-emerald-500/10 border-emerald-400"
                    : "text-[#ffb020] bg-[#ffb020]/10 border-[#ffb020]"
                }`}
              >
                {forgotMsg.text}
              </div>
            )}
            <div className="mt-5 flex flex-col-reverse sm:flex-row gap-2">
              <Button
                type="button"
                onClick={() => setForgotOpen(false)}
                disabled={forgotBusy}
                variant="secondary"
                className="flex-1"
              >
                Close
              </Button>
              <Button
                type="submit"
                disabled={forgotBusy || forgotMsg?.kind === "ok"}
                className="flex-1"
              >
                {forgotBusy && (
                  <span className="w-4 h-4 border-2 border-white/60 border-t-transparent rounded-full animate-spin" />
                )}
                {forgotBusy ? "Sending…" : "Send code"}
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

function UsernameHint({
  status,
  value,
}: {
  status: "idle" | "checking" | "invalid" | "taken" | "available";
  value: string;
}) {
  if (!value || status === "idle") return null;
  const map = {
    checking: { text: "Checking availability…", cls: "text-white/50" },
    invalid: {
      text: "3–20 chars, lowercase letters, numbers or underscores.",
      cls: "text-[#ffb020]",
    },
    taken: { text: `"${value.toLowerCase()}" is already taken.`, cls: "text-red-400" },
    available: { text: `"${value.toLowerCase()}" is available.`, cls: "text-emerald-400" },
  } as const;
  const { text, cls } = map[status];
  return (
    <p className={`text-xs mt-1 ml-1 ${cls}`} aria-live="polite">
      {text}
    </p>
  );
}

function Field(props: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  type?: string;
  autoComplete?: string;
  error?: string | null;
}) {
  const { value, onChange, placeholder, type = "text", autoComplete, error } = props;
  return (
    <div>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete={autoComplete}
        className={`w-full bg-white/[0.06] hover:bg-white/[0.08] focus:bg-white/[0.1] border rounded-md px-5 py-4 text-[17px] text-white placeholder-white/40 outline-none transition ${
          error
            ? "border-red-500/70 ring-2 ring-red-500/30"
            : "border-white/10 focus:border-white/30"
        }`}
      />
      {error && <p className="text-xs text-red-400 mt-1 ml-1">{error}</p>}
    </div>
  );
}

function EyeIcon({ open }: { open: boolean }) {
  // Simple eye / eye-off glyph. `open` = password currently visible.
  return open ? (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  ) : (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M17.94 17.94A10.94 10.94 0 0 1 12 19c-6.5 0-10-7-10-7a19.6 19.6 0 0 1 4.22-5.19" />
      <path d="M9.9 4.24A10.94 10.94 0 0 1 12 4c6.5 0 10 7 10 7a19.6 19.6 0 0 1-3.17 4.19" />
      <path d="M9.88 9.88a3 3 0 0 0 4.24 4.24" />
      <line x1="2" y1="2" x2="22" y2="22" />
    </svg>
  );
}
