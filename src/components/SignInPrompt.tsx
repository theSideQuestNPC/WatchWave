// Global dialog that appears when a guest tries to use a signed-in-only feature.
// Listens for the `pf-guest-blocked` event dispatched by storage.toggleList /
// toggleLike so we don't have to wire it through every call site.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "@tanstack/react-router";
import { X, ListPlus, Heart, LogIn } from "lucide-react";

type Feature = "list" | "like";

const COPY: Record<Feature, { title: string; body: string; icon: any }> = {
  list: {
    title: "Save titles to My List",
    body: "Sign in (or create a free account) to save titles and pick up where you left off on any device.",
    icon: ListPlus,
  },
  like: {
    title: "Rate what you love",
    body: "Sign in to rate titles and get better recommendations — synced across your devices.",
    icon: Heart,
  },
};

export function SignInPrompt() {
  const [open, setOpen] = useState<Feature | null>(null);

  useEffect(() => {
    const h = (e: Event) => {
      const feat = (e as CustomEvent).detail?.feature as Feature | undefined;
      if (feat) setOpen(feat);
    };
    window.addEventListener("pf-guest-blocked", h as EventListener);
    return () => window.removeEventListener("pf-guest-blocked", h as EventListener);
  }, []);

  if (!open) return null;
  const { title, body, icon: Icon } = COPY[open];

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="signin-prompt-title"
      className="fixed inset-0 z-[300] bg-black/85 grid place-items-center p-4"
      onClick={() => setOpen(null)}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-zinc-950 border border-white/10 rounded-xl p-6 text-white shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="w-11 h-11 rounded-full bg-[var(--brand,#E50914)]/15 grid place-items-center text-[var(--brand,#E50914)]">
            <Icon size={22} />
          </div>
          <button
            onClick={() => setOpen(null)}
            aria-label="Close"
            className="p-2 -m-2 rounded hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white"
          >
            <X size={18} />
          </button>
        </div>
        <h2 id="signin-prompt-title" className="mt-3 text-xl font-bold">
          {title}
        </h2>
        <p className="mt-2 text-sm text-white/70 leading-relaxed">{body}</p>
        <div className="mt-6 flex flex-col sm:flex-row gap-2">
          <Link
            to="/auth"
            onClick={() => setOpen(null)}
            className="flex-1 bg-[var(--brand,#E50914)] hover:brightness-110 text-white font-semibold py-2.5 rounded text-center inline-flex items-center justify-center gap-2 focus-visible:ring-2 focus-visible:ring-white"
          >
            <LogIn size={16} /> Sign in / Sign up
          </Link>
          <button
            onClick={() => setOpen(null)}
            className="flex-1 bg-white/10 hover:bg-white/20 text-white font-semibold py-2.5 rounded focus-visible:ring-2 focus-visible:ring-white"
          >
            Keep browsing
          </button>
        </div>
        <p className="mt-4 text-[11px] text-white/40 text-center">
          Guest data is saved on this device only and won't sync.
        </p>
      </div>
    </div>,
    document.body,
  );
}
