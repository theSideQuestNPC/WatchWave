// Auth context backed by Lovable Cloud (Supabase Auth + Postgres).
// Registered users get an `accounts` row holding their username; guest mode is
// local-only and never touches the backend.
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { User as SbUser } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { checkUsernameAvailability } from "./pin.functions";
import { lovable } from "@/integrations/lovable";
import {
  setStorageAuth,
  clearStorageForCurrent,
  setActiveId,
  ensureGuestProfile,
} from "./profileDb";
import { setStorageAuthState } from "./storage";
import { setTitleStateAuth } from "./titleState";
import { sanitizeUsername } from "./sanitize";
import { setOnboardingGenres } from "./onboardingPreferences";
// Server functions must be imported statically — a dynamic import breaks the RPC stub.
import { deleteMyAccount } from "./account.functions";
import { requestRecoveryCode } from "./passwordRecovery";

// Username rules: lowercase letters, digits and underscores, 3–20 chars.
const USERNAME_RE = /^[a-z0-9_]{3,20}$/;
const normalizeUsername = (raw: string) => sanitizeUsername(raw).toLowerCase();

// "Browser is running" heartbeat. Written by every open tab; used to tell a
// plain refresh / new tab (session kept) from a real browser restart (session
// dropped when "Remember me" is off). sessionStorage alone can't do this: it's
// per-tab and mobile browsers discard/restore tabs unpredictably.
const HEARTBEAT_KEY = "pf_browser_alive_at";
const HEARTBEAT_MS = 5_000;
const HEARTBEAT_GRACE_MS = 45_000;

function beat() {
  try {
    localStorage.setItem(HEARTBEAT_KEY, String(Date.now()));
  } catch {
    /* storage blocked */
  }
}

function browserWasRunningRecently(): boolean {
  try {
    // Same tab still alive (refresh) — always keep the session.
    if (sessionStorage.getItem("pf_session_alive")) return true;
    sessionStorage.setItem("pf_session_alive", "1");
    const last = Number(localStorage.getItem(HEARTBEAT_KEY) || 0);
    return last > 0 && Date.now() - last < HEARTBEAT_GRACE_MS;
  } catch {
    return false;
  }
}

export interface AppUser {
  uid: string;
  username: string;
  email?: string | null;
  provider?: string;
  hasPassword?: boolean;
  isGuest: boolean;
}

interface AuthCtx {
  user: AppUser | null;
  loading: boolean;
  startupError: string | null;
  retryStartup: () => void;
  signUp: (email: string, password: string, username: string, remember?: boolean) => Promise<void>;
  /** Accepts an email address (username-only sign-in is unsupported). */
  signIn: (identifier: string, password: string, remember?: boolean) => Promise<void>;
  signInWithGoogle: (remember?: boolean) => Promise<{ isNew: boolean }>;
  continueAsGuest: () => void;
  logout: () => Promise<void>;
  /** Sends a password recovery email for code verification. */
  sendPasswordReset: (identifier: string) => Promise<void>;
  /** Change the signed-in user's password (verifies the current one first). */
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  /** Permanently delete the signed-in account and all of its data. */
  deleteAccount: (currentPassword?: string) => Promise<void>;
  /** Real-time username availability check for the signup form. */
  checkUsernameAvailable: (username: string) => Promise<boolean>;
  /** Read/update the "remember me" preference — applies immediately. */
  rememberMe: boolean;
  setRememberMe: (remember: boolean) => Promise<void>;
}

const Ctx = createContext<AuthCtx | null>(null);

function announceAuth(mode: Parameters<typeof setStorageAuth>[0]) {
  setStorageAuth(mode);
  setStorageAuthState(mode);
  setTitleStateAuth(mode);
  if (mode.kind === "guest") ensureGuestProfile();
}

const providerOf = (u: SbUser) => (u.app_metadata?.provider as string | undefined) ?? "email";
const passwordSetKey = (uid: string) => `ww_password_set_v1_${uid}`;

function hasPasswordFor(u: SbUser): boolean {
  if (providerOf(u) === "email") return true;
  try {
    return typeof window !== "undefined" && localStorage.getItem(passwordSetKey(u.id)) === "1";
  } catch {
    return false;
  }
}

/** Read the account row; create one when missing (Google first sign-in). */
async function ensureAccount(u: SbUser): Promise<{ username: string; isNew: boolean }> {
  const fallback = normalizeUsername(u.email?.split("@")[0] || "") || `user_${u.id.slice(0, 6)}`;
  const { data } = await supabase
    .from("accounts")
    .select("username")
    .eq("user_id", u.id)
    .maybeSingle();
  if (data?.username) return { username: data.username, isNew: false };

  // Pick a free handle deterministically, widening on collisions.
  let candidate = fallback.slice(0, 20);
  for (let i = 0; i < 5; i++) {
    const { error } = await supabase.from("accounts").insert({
      user_id: u.id,
      username: candidate,
      email: u.email ?? null,
      provider: providerOf(u),
    });
    if (!error) return { username: candidate, isNew: true };
    if (error.code !== "23505") break;
    candidate = `${fallback.slice(0, 15)}_${Math.random().toString(36).slice(2, 6)}`;
  }
  return { username: fallback, isNew: true };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AppUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [startupError, setStartupError] = useState<string | null>(null);
  const [startupAttempt, setStartupAttempt] = useState(0);
  const [rememberMe, setRememberMeState] = useState<boolean>(true);
  const resolvingRef = useRef(false);

  useEffect(() => {
    const onPasswordUpdated = (event: Event) => {
      const uid = (event as CustomEvent<{ uid?: string }>).detail?.uid;
      if (!uid) return;
      setUser((current) => (current?.uid === uid ? { ...current, hasPassword: true } : current));
    };
    window.addEventListener("ww-password-updated", onPasswordUpdated);
    return () => window.removeEventListener("ww-password-updated", onPasswordUpdated);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") {
      setLoading(false);
      return;
    }

    const savedRemember = localStorage.getItem("pf_remember_me");
    const remember = savedRemember === null ? true : savedRemember === "1";
    setRememberMeState(remember);

    let unsub: (() => void) | undefined;

    const resolve = async (sbUser: SbUser | null) => {
      setStartupError(null);
      if (!sbUser && localStorage.getItem("pf_guest") === "1") {
        announceAuth({ kind: "guest" });
        setUser({ uid: "guest", username: "Guest", hasPassword: false, isGuest: true });
        setLoading(false);
        return;
      }
      if (!sbUser) {
        announceAuth({ kind: "none" });
        setUser(null);
        setLoading(false);
        return;
      }
      const onboarding = sbUser.user_metadata?.watchwave_onboarding as
        | { genres?: unknown }
        | undefined;
      setOnboardingGenres(
        sbUser.id,
        Array.isArray(onboarding?.genres)
          ? onboarding.genres.filter((genre): genre is string => typeof genre === "string")
          : [],
      );
      let username = normalizeUsername(sbUser.email?.split("@")[0] || "") || "user";
      try {
        const info = await ensureAccount(sbUser);
        username = info.username;
      } catch {
        /* offline — keep the fallback handle */
      }
      announceAuth({ kind: "user", uid: sbUser.id });
      setUser({
        uid: sbUser.id,
        username,
        email: sbUser.email,
        provider: providerOf(sbUser),
        hasPassword: hasPasswordFor(sbUser),
        isGuest: false,
      });
      setLoading(false);
    };

    void (async () => {
      // Sessions are persistent and auto-refreshed: signing in stays signed in
      // until the user explicitly signs out. We only mark the browser as alive
      // here (the heartbeat is still used elsewhere) and never force a sign-out
      // on startup — that was ending sessions far too eagerly.
      try {
        browserWasRunningRecently();
        beat();

        // Refresh the token if it's near expiry so a long-idle tab doesn't get
        // bounced back to the sign-in screen.
        const { data, error } = await supabase.auth.getSession();
        if (error) throw error;
        let sbUser = data.session?.user ?? null;
        if (!sbUser) {
          try {
            const { data: refreshed } = await supabase.auth.refreshSession();
            sbUser = refreshed.session?.user ?? null;
          } catch {
            /* no valid refresh token */
          }
        }
        await resolve(sbUser);
      } catch (error) {
        console.error("[auth] Session restoration failed", error);
        setStartupError(
          "We couldn't check your saved sign-in. Please retry or open the sign-in page.",
        );
      } finally {
        setLoading(false);
      }

      const sub = supabase.auth.onAuthStateChange((event, session) => {
        if (event === "TOKEN_REFRESHED" || event === "INITIAL_SESSION") return;
        if (resolvingRef.current) return;
        resolvingRef.current = true;
        void resolve(session?.user ?? null).finally(() => {
          resolvingRef.current = false;
        });
      });
      unsub = () => sub.data.subscription.unsubscribe();
    })();

    // Keep the "browser is running" heartbeat fresh while any tab is open.
    const timer = window.setInterval(beat, HEARTBEAT_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") beat();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", beat);
    window.addEventListener("pagehide", beat);

    return () => {
      unsub?.();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", beat);
      window.removeEventListener("pagehide", beat);
    };
  }, [startupAttempt]);

  const retryStartup: AuthCtx["retryStartup"] = () => {
    setStartupError(null);
    setLoading(true);
    setStartupAttempt((attempt) => attempt + 1);
  };

  async function applyPersistence(remember: boolean) {
    try {
      if (typeof window !== "undefined") {
        localStorage.setItem("pf_remember_me", remember ? "1" : "0");
        beat();
      }
    } catch {
      /* storage blocked */
    }
  }

  const signUp: AuthCtx["signUp"] = async (email, password, usernameRaw, remember = true) => {
    await applyPersistence(remember);
    const username = normalizeUsername(usernameRaw);
    if (!USERNAME_RE.test(username)) {
      throw Object.assign(
        new Error("Username must be 3–20 lowercase letters, numbers or underscores."),
        { code: "pf/invalid-username" },
      );
    }
    // A transient availability-check failure must never block sign-up: the
    // unique index on accounts.username is the real guard.
    let free: boolean | null = null;
    try {
      free = (await checkUsernameAvailability({ data: { username } })).available;
    } catch {
      free = null;
    }
    if (free === false) {
      throw Object.assign(new Error("That username is already taken."), {
        code: "pf/username-taken",
      });
    }

    const emailLower = email.trim().toLowerCase();
    const { data, error } = await supabase.auth.signUp({
      email: emailLower,
      password,
      options: { emailRedirectTo: window.location.origin, data: { username } },
    });
    if (error) throw error;
    const sbUser = data.user;
    if (!sbUser) throw new Error("Could not create your account. Please try again.");

    let accountUsername = username;
    const { data: existingAccount } = await supabase
      .from("accounts")
      .select("username")
      .eq("user_id", sbUser.id)
      .maybeSingle();
    if (existingAccount?.username) {
      accountUsername = existingAccount.username;
    } else {
      const { error: accErr } = await supabase.from("accounts").insert({
        user_id: sbUser.id,
        username,
        email: emailLower,
        provider: "email",
      });
      if (accErr?.code === "23505") {
        const { data: racedAccount } = await supabase
          .from("accounts")
          .select("username")
          .eq("user_id", sbUser.id)
          .maybeSingle();
        if (racedAccount?.username) accountUsername = racedAccount.username;
        else {
          throw Object.assign(new Error("That username is already taken."), {
            code: "pf/username-taken",
          });
        }
      } else if (accErr) {
        throw accErr;
      }
    }

    announceAuth({ kind: "user", uid: sbUser.id });
    setUser({
      uid: sbUser.id,
      username: accountUsername,
      email: emailLower,
      provider: providerOf(sbUser),
      hasPassword: hasPasswordFor(sbUser),
      isGuest: false,
    });
    setLoading(false);
  };

  const signIn: AuthCtx["signIn"] = async (identifier, password, remember = true) => {
    await applyPersistence(remember);
    const id = identifier.trim();
    if (!id.includes("@")) {
      throw Object.assign(new Error("Please sign in with your email address."), {
        code: "pf/email-required",
      });
    }
    const { data, error } = await supabase.auth.signInWithPassword({
      email: id.toLowerCase(),
      password,
    });
    if (error) throw error;
    const sbUser = data.user;
    let username = normalizeUsername(sbUser.email?.split("@")[0] || "") || "user";
    try {
      const info = await ensureAccount(sbUser);
      username = info.username;
    } catch {
      /* offline */
    }
    announceAuth({ kind: "user", uid: sbUser.id });
    setUser({
      uid: sbUser.id,
      username,
      email: sbUser.email,
      provider: providerOf(sbUser),
      hasPassword: hasPasswordFor(sbUser),
      isGuest: false,
    });
    setLoading(false);
  };

  const signInWithGoogle: AuthCtx["signInWithGoogle"] = async (remember = true) => {
    await applyPersistence(remember);
    const result = await lovable.auth.signInWithOAuth("google", {
      redirect_uri: window.location.origin,
    });
    if (result.error) throw new Error(result.error.message || "Google sign-in failed.");
    if (result.redirected) return { isNew: false };

    const { data } = await supabase.auth.getUser();
    const sbUser = data.user;
    if (!sbUser) return { isNew: false };
    const info = await ensureAccount(sbUser);
    announceAuth({ kind: "user", uid: sbUser.id });
    setUser({
      uid: sbUser.id,
      username: info.username,
      email: sbUser.email,
      provider: providerOf(sbUser),
      hasPassword: hasPasswordFor(sbUser),
      isGuest: false,
    });
    setLoading(false);
    return { isNew: info.isNew };
  };

  const continueAsGuest = () => {
    localStorage.setItem("pf_guest", "1");
    setStartupError(null);
    announceAuth({ kind: "guest" });
    setUser({ uid: "guest", username: "Guest", hasPassword: false, isGuest: true });
    setLoading(false);
  };

  const setRememberMe: AuthCtx["setRememberMe"] = async (remember) => {
    setRememberMeState(remember);
    await applyPersistence(remember);
  };

  const logout = async () => {
    const wasGuest = user?.isGuest;
    try {
      setActiveId(null);
    } catch {
      /* ignore */
    }
    if (wasGuest) {
      // Keep guest data on the device so it can merge into an account later.
      localStorage.removeItem("pf_guest");
    }
    if (user && !user.isGuest) {
      try {
        await supabase.auth.signOut();
      } catch {
        /* ignore */
      }
    }
    try {
      if (typeof window !== "undefined") {
        localStorage.removeItem("pf_guest");
        sessionStorage.clear();
        // Keep the "Remember me" preference (and remembered email) so the
        // sign-in form comes back the way the user left it.
        beat();
      }
    } catch {
      /* storage blocked */
    }
    announceAuth({ kind: "none" });
    setUser(null);
  };

  const sendPasswordReset: AuthCtx["sendPasswordReset"] = async (identifier) => {
    const id = identifier.trim();
    if (!id)
      throw Object.assign(new Error("Enter your email address."), {
        code: "pf/invalid-identifier",
      });
    if (!id.includes("@")) {
      throw Object.assign(new Error("Please use your email address to reset your password."), {
        code: "pf/email-required",
      });
    }
    await requestRecoveryCode(supabase.auth, id);
  };

  const changePassword: AuthCtx["changePassword"] = async (currentPassword, newPassword) => {
    const { data } = await supabase.auth.getUser();
    const sbUser = data.user;
    if (!sbUser?.email) {
      throw Object.assign(
        new Error("You must be signed in with an email account to change your password."),
        { code: "pf/no-current-user" },
      );
    }
    if (newPassword.length < 8) {
      throw Object.assign(new Error("New password must be at least 8 characters."), {
        code: "pf/weak-password",
      });
    }
    // Verify the current password before allowing a change.
    const { error: reauth } = await supabase.auth.signInWithPassword({
      email: sbUser.email,
      password: currentPassword,
    });
    if (reauth) {
      throw Object.assign(new Error("That password isn't correct."), { code: "pf/wrong-password" });
    }
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) throw error;
  };

  const deleteAccount: AuthCtx["deleteAccount"] = async (currentPassword) => {
    if (user?.isGuest) {
      clearStorageForCurrent();
      await logout();
      return;
    }
    const { data } = await supabase.auth.getUser();
    const sbUser = data.user;
    if (!sbUser)
      throw Object.assign(new Error("You must be signed in to delete your account."), {
        code: "pf/no-current-user",
      });

    // Email accounts must confirm with their password; OAuth accounts don't have one.
    if (providerOf(sbUser) === "email") {
      if (!sbUser.email)
        throw Object.assign(new Error("No email on file."), { code: "pf/no-email-on-file" });
      if (!currentPassword)
        throw Object.assign(new Error("Enter your current password to confirm."), {
          code: "pf/password-required",
        });
      const { error } = await supabase.auth.signInWithPassword({
        email: sbUser.email,
        password: currentPassword,
      });
      if (error)
        throw Object.assign(new Error("That password isn't correct."), {
          code: "pf/wrong-password",
        });
    }

    await deleteMyAccount();

    try {
      clearStorageForCurrent();
    } catch {
      /* ignore */
    }
    try {
      setActiveId(null);
    } catch {
      /* ignore */
    }
    try {
      await supabase.auth.signOut();
    } catch {
      /* ignore */
    }
    announceAuth({ kind: "none" });
    setUser(null);
  };

  const checkUsernameAvailable: AuthCtx["checkUsernameAvailable"] = async (username) => {
    const uname = normalizeUsername(username);
    if (!USERNAME_RE.test(uname)) return false;
    try {
      const { available } = await checkUsernameAvailability({ data: { username: uname } });
      if (available === null) return true; // don't block signup on a transient failure
      return available === true;
    } catch {
      return true;
    }
  };

  return (
    <Ctx.Provider
      value={{
        user,
        loading,
        startupError,
        retryStartup,
        signUp,
        signIn,
        signInWithGoogle,
        continueAsGuest,
        logout,
        sendPasswordReset,
        changePassword,
        deleteAccount,
        checkUsernameAvailable,
        rememberMe,
        setRememberMe,
      }}
    >
      {children}
    </Ctx.Provider>
  );
}

export function useAuth() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useAuth must be used inside <AuthProvider>");
  return c;
}
