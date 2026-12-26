// Discord invite popup — once per browser session, with optional "don't show again".
// Uses a real <a target="_blank"> for Join (window.open is neutered by adGuard).
import { useEffect, useState } from "react";
import { X } from "lucide-react";

export const DISCORD_URL = "https://discord.com/invite/pUEEpzhPdp";
const HIDE_KEY = "pf_discord_hide";
const SESSION_KEY = "pf_discord_shown";
const VISITED_KEY = "pf_discord_visited";

export function DiscordIcon({ className = "w-8 h-8" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028 14.09 14.09 0 0 0 1.226-1.994.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.548-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z" />
    </svg>
  );
}

function persistDismiss(dontShowAgain: boolean) {
  try {
    window.sessionStorage.setItem(SESSION_KEY, "1");
    if (dontShowAgain) window.localStorage.setItem(HIDE_KEY, "1");
  } catch {
    /* private mode */
  }
}

export function DiscordInviteModal() {
  const [open, setOpen] = useState(false);
  const [dontShowAgain, setDontShowAgain] = useState(false);

  useEffect(() => {
    try {
      if (window.localStorage.getItem(HIDE_KEY) === "1") return;
      if (window.sessionStorage.getItem(SESSION_KEY) === "1") return;
      // Not on a first visit: let new people see the app before asking them to join anything.
      if (window.localStorage.getItem(VISITED_KEY) !== "1") {
        window.localStorage.setItem(VISITED_KEY, "1");
        window.sessionStorage.setItem(SESSION_KEY, "1");
        return;
      }
    } catch {
      return;
    }

    // Show only after the page has fully loaded and the main thread is idle,
    // so this popup never becomes the Largest Contentful Paint element.
    // 9s after load keeps it well clear of the Largest Contentful Paint window
    // (Lighthouse measured this modal's copy as the LCP element at 2.5s).
    let t = 0;
    const schedule = () => {
      t = window.setTimeout(() => setOpen(true), 9000);
    };
    if (document.readyState === "complete") schedule();
    else window.addEventListener("load", schedule, { once: true });
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("load", schedule);
    };
  }, []);

  const close = () => {
    persistDismiss(dontShowAgain);
    setOpen(false);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="discord-invite-title"
      className="fixed inset-0 z-[350] bg-black/80 grid place-items-center p-5 sm:p-6"
      onClick={close}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-md rounded-xl border border-white/10 bg-zinc-950 p-6 text-white shadow-2xl"
      >
        <button
          type="button"
          onClick={close}
          aria-label="Close"
          className="absolute top-1 right-1 p-2 text-white/50 hover:text-white transition-colors"
        >
          <X size={20} />
        </button>

        <div className="flex items-center gap-3 mb-4">
          <span className="grid place-items-center w-12 h-12 rounded-full bg-[#5865F2]/20 text-[#5865F2]">
            <DiscordIcon className="w-7 h-7" />
          </span>
          <div>
            <h2
              id="discord-invite-title"
              className="text-xl font-display font-extrabold tracking-[-0.02em]  text-white/90"
            >
              Join our Discord
            </h2>
            <p className="text-sm text-white/65">Requests, updates, and the community</p>
          </div>
        </div>

        <p className="text-sm text-white/65 leading-relaxed mb-5">
          Hop into the WatchWave Discord for announcements, help, and chat with other streamers.
        </p>

        <label className="flex items-center gap-2.5 mb-5 cursor-pointer select-none text-sm text-white/75 hover:text-white">
          <input
            type="checkbox"
            checked={dontShowAgain}
            onChange={(e) => setDontShowAgain(e.target.checked)}
            className="size-4 rounded border-white/30 bg-black accent-[#5865F2] cursor-pointer"
          />
          Don&apos;t show this again
        </label>

        <div className="flex flex-col-reverse sm:flex-row gap-2">
          <button
            type="button"
            onClick={close}
            className="flex-1 bg-white/10 hover:bg-white/20 text-white font-medium py-2.5 rounded transition-colors"
          >
            Not now
          </button>
          {/* Real anchor — survives popup blockers + our adGuard window.open neuter */}
          <a
            href={DISCORD_URL}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => {
              persistDismiss(dontShowAgain);
              setOpen(false);
            }}
            className="flex-1 bg-[#5865F2] hover:brightness-110 text-white font-medium py-2.5 rounded transition-colors inline-flex items-center justify-center gap-2 no-underline"
          >
            <DiscordIcon className="w-5 h-5" />
            Join Discord
          </a>
        </div>
      </div>
    </div>
  );
}
