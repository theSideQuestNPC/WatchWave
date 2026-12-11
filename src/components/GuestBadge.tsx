// Small "Guest mode" pill shown in the Navbar. Opens a popover explaining
// that guest data is device-local and links to /auth.
import { useState, useRef, useEffect } from "react";
import { Link } from "@tanstack/react-router";
import { UserRound, Info } from "lucide-react";

export function GuestBadge() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", h);
    return () => window.removeEventListener("mousedown", h);
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label="Guest mode — learn more"
        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/10 border border-white/20 text-white/80 text-xs font-semibold hover:bg-white/15 hover:text-white focus-visible:ring-2 focus-visible:ring-white/40"
      >
        <UserRound size={12} strokeWidth={2.5} />
        <span className="tracking-wider">Guest</span>
        <Info size={11} className="opacity-70" />
      </button>
      {open && (
        <div
          role="dialog"
          className="absolute right-0 top-full mt-2 w-72 rounded-lg border border-white/10 shadow-2xl p-4 text-sm"
          style={{ background: "rgba(20,20,20,0.98)", zIndex: 250 }}
        >
          <p className="font-semibold text-white mb-1.5">You're browsing as a guest</p>
          <p className="text-white/70 leading-relaxed">
            Your watching progress is saved on <span className="text-white">this device only</span>{" "}
            and won't sync to the cloud. Sign in for collections, likes/dislikes, match percentages,
            Christmas mode and cross-device sync.
          </p>
          <Link
            to="/auth"
            onClick={() => setOpen(false)}
            className="mt-3 block w-full text-center bg-[var(--brand,#E50914)] hover:brightness-110 text-white font-semibold py-2 rounded focus-visible:ring-2 focus-visible:ring-white"
          >
            Sign in or sign up
          </Link>
        </div>
      )}
    </div>
  );
}
