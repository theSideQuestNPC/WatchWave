// "Download our apps" popup, opened from the navbar download icon.
// Uses real <a target="_blank"> links because adGuard neuters window.open.
import { useEffect } from "react";
import { X, Monitor, Smartphone, Tv } from "lucide-react";

// Keep each platform download pointed at its published release.
export const APP_LINKS = {
  desktop:
    "https://github.com/theSideQuestNPC/WatchWave/releases/download/2.2.6.3/WatchWave-Setup-latest-v2.2.1.exe",
  android:
    "https://github.com/theSideQuestNPC/WatchWave/releases/download/2.2.6.3/WatchWave-2.2.6.3.apk",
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
      className="fixed inset-0 z-[999] bg-[#141414] flex flex-col"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ww-apps-title"
    >
      <div className="flex items-start justify-between gap-3 p-6 border-b border-white/10">
        <div>
          <h2 id="ww-apps-title" className="text-xl sm:text-2xl font-semibold text-white">
            Download our apps
          </h2>
          <p className="text-sm text-white/65 mt-1">
            Watch WatchWave on your desktop, phone or TV.
          </p>
        </div>
        <button
          onClick={onClose}
          aria-label="Close"
          className="shrink-0 grid place-items-center w-10 h-10 rounded-full text-white/60 hover:text-white hover:bg-white/10 transition"
        >
          <X size={20} />
        </button>
      </div>

      <div className="flex-1 flex flex-col justify-center p-6 space-y-4">
        <a
          href={APP_LINKS.desktop}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-4 rounded-2xl border border-white/10 bg-white/5 hover:bg-white/10 hover:border-white/25 transition p-4"
        >
          <span className="grid place-items-center w-14 h-14 rounded-xl bg-[#E50914]/15 text-[#E50914]">
            <Monitor size={24} />
          </span>
          <span className="min-w-0">
            <span className="block font-medium text-white text-lg">Desktop app (.exe)</span>
            <span className="block text-sm text-white/60">
              For Windows 10 or later — download the installer
            </span>
          </span>
        </a>

        <a
          href={APP_LINKS.android}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-4 rounded-2xl border border-white/10 bg-white/5 hover:bg-white/10 hover:border-white/25 transition p-4"
        >
          <span className="grid place-items-center w-14 h-14 rounded-xl bg-emerald-500/15 text-emerald-400">
            <Smartphone size={24} />
          </span>
          <span className="min-w-0">
            <span className="block font-medium text-white text-lg">Android app (.apk)</span>
            <span className="block text-sm text-white/60">
              For Android 6.0 or later — install the APK
            </span>
          </span>
        </a>

        <div
          aria-disabled="true"
          className="flex items-center gap-4 rounded-2xl border border-white/5 bg-white/[0.02] p-4 opacity-50 cursor-not-allowed select-none"
        >
          <span className="grid place-items-center w-14 h-14 rounded-xl bg-white/5 text-white/40">
            <Tv size={24} />
          </span>
          <span className="min-w-0">
            <span className="block font-medium text-white/70 text-lg">Android TV app (.apk)</span>
            <span className="block text-sm text-white/40">Coming soon</span>
          </span>
        </div>
      </div>

      <p className="text-sm text-white/40 pb-6">Downloads are hosted on GitHub Releases.</p>
    </div>
  );
}
