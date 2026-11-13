import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { friendlyError } from "@/lib/errors";
import {
  PASSWORD_RECOVERY_URL,
  RECOVERY_EMAIL_KEY,
  requestRecoveryCode,
  verifyRecoveryCode,
} from "@/lib/passwordRecovery";

export const Route = createFileRoute("/reset-password")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Password recovery — WatchWave" },
      {
        name: "description",
        content: "Verify your emailed recovery code and choose a new WatchWave password.",
      },
      { property: "og:title", content: "Password recovery — WatchWave" },
      {
        property: "og:description",
        content: "Securely recover your WatchWave account with an emailed code.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [verifiedUserId, setVerifiedUserId] = useState<string | null>(null);
  const [pw, setPw] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(0);
  const [returnTo, setReturnTo] = useState<"/profile" | null>(null);

  useEffect(() => {
    try {
      setEmail(sessionStorage.getItem(RECOVERY_EMAIL_KEY) ?? "");
    } catch {
      /* storage optional */
    }
    try {
      if (sessionStorage.getItem("ww_settings_return_to") === "/profile") setReturnTo("/profile");
    } catch {
      /* storage optional */
    }
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") setVerifiedUserId(null);
    });
    return () => {
      clearInterval(timer);
      data.subscription.unsubscribe();
      try {
        sessionStorage.removeItem("ww_settings_return_to");
      } catch {
        /* optional */
      }
    };
  }, []);

  const sendCode = async () => {
    if (busy || Date.now() < resendAt) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const normalized = await requestRecoveryCode(supabase.auth, email);
      setEmail(normalized);
      setCode("");
      setVerifiedUserId(null);
      try {
        sessionStorage.setItem(RECOVERY_EMAIL_KEY, normalized);
      } catch {
        /* optional */
      }
      setResendAt(Date.now() + 60_000);
      setMessage(
        "If an account exists for this email, a recovery email is on its way. Use the newest code.",
      );
    } catch (err) {
      setError(friendlyError(err, "Couldn't send a code. Check your email address and try again."));
    } finally {
      setBusy(false);
    }
  };

  const verify = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      setVerifiedUserId(await verifyRecoveryCode(supabase.auth, email, code));
      setCode("");
    } catch (err) {
      const failureCode = (err as { code?: string })?.code;
      setError(
        failureCode === "otp_expired" || failureCode === "access_denied"
          ? "This code is incorrect, expired, or already used. Request a new code."
          : friendlyError(err, "Couldn't verify this code. Check the newest email and try again."),
      );
    } finally {
      setBusy(false);
    }
  };

  const submitPassword = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!verifiedUserId || busy) return;
    if (pw.length < 8) return setError("Password must be at least 8 characters.");
    if (pw !== confirm) return setError("Passwords don't match.");
    setBusy(true);
    setError(null);
    try {
      const { data, error: sessionError } = await supabase.auth.getUser();
      if (sessionError || data.user?.id !== verifiedUserId) {
        setVerifiedUserId(null);
        throw new Error("Recovery session ended.");
      }
      const { error: updateError } = await supabase.auth.updateUser({ password: pw });
      if (updateError) throw updateError;
      try {
        localStorage.setItem(`ww_password_set_v1_${verifiedUserId}`, "1");
      } catch {
        /* optional UI hint */
      }
      window.dispatchEvent(
        new CustomEvent("ww-password-updated", { detail: { uid: verifiedUserId } }),
      );
      try {
        sessionStorage.removeItem(RECOVERY_EMAIL_KEY);
      } catch {
        /* optional */
      }
      try {
        sessionStorage.removeItem("ww_settings_return_to");
      } catch {
        /* optional */
      }
      setPw("");
      setConfirm("");
      setMessage("Your password has been updated.");
      if (returnTo) window.history.back();
      else await navigate({ to: "/" });
    } catch (err) {
      setError(
        friendlyError(err, "Couldn't update your password. Request a new code and try again."),
      );
    } finally {
      setBusy(false);
    }
  };

  const inputClass =
    "mt-2 w-full rounded-md border border-input bg-background px-3 py-3 text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring";
  const seconds = Math.max(0, Math.ceil((resendAt - now) / 1000));

  return (
    <main className="min-h-screen grid place-items-center bg-background text-foreground px-4 py-12">
      <div className="w-full max-w-sm">
        <Link to="/auth" className="font-display text-3xl font-bold text-primary">
          WatchWave
        </Link>
        <h1 className="mt-8 text-2xl font-display font-bold">
          {verifiedUserId ? "Set a new password" : "Reset your password"}
        </h1>
        {verifiedUserId ? (
          <form onSubmit={submitPassword} className="mt-6 space-y-4">
            <label className="block text-sm">
              New password
              <div className="relative">
                <input
                  aria-label="New password"
                  type={show ? "text" : "password"}
                  value={pw}
                  onChange={(e) => setPw(e.target.value)}
                  className={`${inputClass} pr-12`}
                  autoComplete="new-password"
                  minLength={8}
                  required
                  disabled={busy}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => setShow((s) => !s)}
                  aria-label={show ? "Hide password" : "Show password"}
                  className="absolute right-1 top-3"
                  title={show ? "Hide password" : "Show password"}
                >
                  {show ? <EyeOff /> : <Eye />}
                </Button>
              </div>
            </label>
            <label className="block text-sm">
              Confirm new password
              <input
                aria-label="Confirm new password"
                type={show ? "text" : "password"}
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                className={inputClass}
                autoComplete="new-password"
                minLength={8}
                required
                disabled={busy}
              />
            </label>
            <Button type="submit" disabled={busy} className="w-full" size="lg">
              {busy ? "Updating…" : "Update password"}
            </Button>
          </form>
        ) : (
          <form onSubmit={verify} className="mt-6 space-y-4">
            <label className="block text-sm">
              Email address
              <input
                aria-label="Email address"
                type="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setCode("");
                  setError(null);
                }}
                className={inputClass}
                autoComplete="email"
                required
                disabled={busy}
              />
            </label>
            <label className="block text-sm">
              Recovery code
              <input
                aria-label="Recovery code"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 8))}
                className={inputClass}
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6,8}"
                minLength={6}
                maxLength={8}
                required
                disabled={busy}
              />
            </label>
            <Button type="submit" disabled={busy || code.length < 6} className="w-full" size="lg">
              {busy ? "Please wait…" : "Verify code"}
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => void sendCode()}
              disabled={busy || seconds > 0 || !email.trim()}
              className="w-full"
              size="lg"
            >
              {seconds > 0 ? `Send again in ${seconds}s` : "Send a new code"}
            </Button>
            <a
              href={PASSWORD_RECOVERY_URL}
              className="block break-all text-sm text-muted-foreground"
            >
              watchwave.pro/reset-password
            </a>
          </form>
        )}
        {error && (
          <p role="alert" className="mt-4 text-sm text-destructive">
            {error}
          </p>
        )}
        {message && (
          <p role="status" className="mt-4 text-sm text-muted-foreground">
            {message}
          </p>
        )}
        <Button asChild variant="link" className="mt-6 px-0">
          <Link
            to={returnTo ?? "/auth"}
            onClick={
              returnTo
                ? (event) => {
                    event.preventDefault();
                    window.history.back();
                  }
                : undefined
            }
          >
            {returnTo ? "Back to Settings" : "Back to sign in"}
          </Link>
        </Button>
      </div>
    </main>
  );
}
