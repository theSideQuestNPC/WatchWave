// "Download our apps" popup, opened from the navbar download icon.
// Uses real <a target="_blank"> links because adGuard neuters window.open.
import { useEffect } from "react";
import { X, Monitor, Smartphone, Tv, Sparkles } from "lucide-react";
import { WatchWaveLogo } from "@/components/WatchWaveLogo";

// Bump together with every release: the tag below, both download links, and
// the highlights shown in the "What's new" panel all describe one version.
export const CURRENT_APP_VERSION = "2.2.7.9";

// Keep each platform download pointed at its published release.
export const APP_LINKS = {
  desktop: `https://github.com/theSideQuestNPC/WatchWave/releases/download/${CURRENT_APP_VERSION}/WatchWave_Setup.exe`,
  android: `https://github.com/theSideQuestNPC/WatchWave/releases/download/${CURRENT_APP_VERSION}/WatchWave-${CURRENT_APP_VERSION}.apk`,
};

// Short, real highlights for this release — not every commit, just what a
// person would actually notice.
const WHATS_NEW: string[] = [
  "Reworked the quick filter row next to search: grouped filter chips flare out to the right, with a clear (x) on each active one",
  "Fixed Discord Rich Presence getting stuck on \"Browsing\" instead of showing what you're actually watching",
  "Removed the in-app Downloads manager — downloads now just save to your device's normal location",
  "Hid the Chromecast button in the Android app, where it can never actually find a Chromecast",
];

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
      <div className="flex items-center justify-between gap-3 p-6 border-b border-white/10">
        <WatchWaveLogo
          alt="WATCHWAVE"
          className="h-8 w-auto"
        />
        <button
          onClick={onClose}
          aria-label="Close"
          className="shrink-0 grid place-items-center w-10 h-10 rounded-full text-white/60 hover:text-white hover:bg-white/10 transition"
        >
          <X size={20} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-md px-6 pt-8 pb-2 text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E50914]/15 px-3 py-1 text-xs font-bold tracking-wide text-[#E50914]">
            <Sparkles size={13} />
            VERSION {CURRENT_APP_VERSION}
          </span>
          <h2 className="mt-3 text-2xl font-bold text-white">What's new</h2>
          <ul className="mt-4 space-y-2.5 text-left">
            {WHATS_NEW.map((line) => (
              <li key={line} className="flex items-start gap-2.5 text-[15px] leading-snug text-white/80">
                <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#E50914]" aria-hidden="true" />
                {line}
              </li>
            ))}
          </ul>
        </div>

        <div className="flex flex-col items-center p-6 space-y-4 max-w-md mx-auto w-full">
          <a
            href={APP_LINKS.desktop}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-4 rounded-2xl border border-white/10 bg-white/5 hover:bg-white/10 hover:border-white/25 transition p-4 w-full"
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
            className="flex items-center gap-4 rounded-2xl border border-white/10 bg-white/5 hover:bg-white/10 hover:border-white/25 transition p-4 w-full"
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
            className="flex items-center gap-4 rounded-2xl border border-white/5 bg-white/[0.02] p-4 opacity-50 cursor-not-allowed select-none w-full"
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
      </div>

      <p className="text-sm text-white/40 pb-6 text-center">Downloads are hosted on GitHub Releases.</p>
    </div>
  );
}
