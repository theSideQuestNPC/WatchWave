// "Download our apps" popup, opened from the navbar download icon.
// Uses real <a target="_blank"> links because adGuard neuters window.open.
import { useEffect } from "react";
import { X, Monitor, Smartphone, Tv } from "lucide-react";

// The Android download points to the current v2.2.3 release asset.
export const APP_LINKS = {
  desktop: "https://github.com/theSideQuestNPC/WatchWave/releases/download/v2.2.1/WatchWave-Setup-latest-v2.2.1.exe",
  android: "https://github.com/theSideQuestNPC/WatchWave/releases/download/v2.2.3/WatchWave.apk",
};

export function AppDownloadModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[999] grid place-items-center bg-black/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ww-apps-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-white/10 bg-[#141414] p-5 sm:p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 mb-4">
          <div>
            <h2 id="ww-apps-title" className="text-lg sm:text-xl font-semibold text-white">
              Download our apps
            </h2>
            <p className="text-sm text-white/65 mt-1">
              Watch WatchWave on your desktop, phone or TV.
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="shrink-0 grid place-items-center w-8 h-8 rounded-full text-white/60 hover:text-white hover:bg-white/10 transition"
          >
            <X size={18} />
          </button>
        </div>

        <div className="space-y-2.5">
          <a
            href={APP_LINKS.desktop}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/5 hover:bg-white/10 hover:border-white/25 transition p-3"
          >
            <span className="grid place-items-center w-10 h-10 rounded-lg bg-[#E50914]/15 text-[#E50914]">
              <Monitor size={20} />
            </span>
            <span className="min-w-0">
              <span className="block font-medium text-white text-sm">Desktop app (.exe)</span>
              <span className="block text-xs text-white/60">
                For Windows — download the installer
              </span>
            </span>
          </a>

          <a
            href={APP_LINKS.android}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/5 hover:bg-white/10 hover:border-white/25 transition p-3"
          >
            <span className="grid place-items-center w-10 h-10 rounded-lg bg-emerald-500/15 text-emerald-400">
              <Smartphone size={20} />
            </span>
            <span className="min-w-0">
              <span className="block font-medium text-white text-sm">Android app (.apk)</span>
              <span className="block text-xs text-white/60">
                For phones &amp; tablets — install the APK
              </span>
            </span>
          </a>

          <div
            aria-disabled="true"
            className="flex items-center gap-3 rounded-xl border border-white/5 bg-white/[0.02] p-3 opacity-50 cursor-not-allowed select-none"
          >
            <span className="grid place-items-center w-10 h-10 rounded-lg bg-white/5 text-white/40">
              <Tv size={20} />
            </span>
            <span className="min-w-0">
              <span className="block font-medium text-white/70 text-sm">Android TV app (.apk)</span>
              <span className="block text-xs text-white/40">Coming soon</span>
            </span>
          </div>
        </div>

        <p className="text-[11px] text-white/40 mt-4">
          Links open Google Drive in a new tab. Disable your popup blocker if nothing opens.
        </p>
      </div>
    </div>
  );
}
