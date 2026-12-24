import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { Folder, FolderOpen, Play, RefreshCw, Trash2 } from "lucide-react";
import { publicPageHead } from "@/lib/seo";
import { useNativeDownloads } from "@/lib/downloads";
import { LocalFilePlayer } from "@/components/LocalFilePlayer";

export const Route = createFileRoute("/downloads")({
  head: () =>
    publicPageHead({
      path: "/downloads",
      title: "Downloads — WatchWave",
      description: "Files you've downloaded in the WatchWave app, playable right here.",
    }),
  component: DownloadsPage,
});

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "";
  const gb = bytes / 1e9;
  if (gb >= 1) return `${gb.toFixed(gb >= 10 ? 1 : 2)} GB`;
  return `${Math.round(bytes / 1e6)} MB`;
}

function formatDate(mtimeMs: number): string {
  if (!mtimeMs) return "";
  return new Date(mtimeMs).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function DownloadsPage() {
  const { platform, folder, files, loading, chooseFolder, renameAndroidFolder, remove, reveal, playUrl } =
    useNativeDownloads();
  const [nowPlaying, setNowPlaying] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [folderInput, setFolderInput] = useState(folder);

  if (platform === null) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center">
        <h1 className="text-2xl font-bold text-white">Downloads</h1>
        <p className="mt-3 text-white/60">
          This page is only available in the WatchWave Windows and Android apps, where downloads
          actually land on your device.{" "}
          <Link to="/" className="text-[var(--brand)] hover:underline">
            Back home
          </Link>
          .
        </p>
      </div>
    );
  }

  const activeFile = nowPlaying ? files.find((file) => file.name === nowPlaying) : null;
  const activeUrl = nowPlaying ? playUrl(nowPlaying) : null;

  return (
    <div className="mx-auto max-w-3xl px-4 py-10 md:py-16">
      <h1 className="text-2xl font-bold text-white md:text-3xl">Downloads</h1>
      <p className="mt-2 text-white/60">
        Everything you've downloaded in WatchWave, playable right here instead of in another app.
      </p>

      <div className="mt-6 flex flex-wrap items-center gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3">
        <Folder size={18} className="shrink-0 text-white/60" />
        <span className="min-w-0 flex-1 truncate text-[14px] text-white/80">
          {platform === "windows" ? folder : `Downloads/${folder}`}
        </span>
        {platform === "windows" && (
          <button
            type="button"
            onClick={() => void chooseFolder()}
            className="shrink-0 rounded-lg bg-white/10 px-3 py-1.5 text-[13px] font-semibold text-white transition-colors hover:bg-white/20"
          >
            Change folder
          </button>
        )}
        {platform === "android" &&
          (renaming ? (
            <form
              className="flex shrink-0 items-center gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                renameAndroidFolder(folderInput.trim() || "WatchWave");
                setRenaming(false);
              }}
            >
              <input
                autoFocus
                value={folderInput}
                onChange={(event) => setFolderInput(event.target.value)}
                className="w-32 rounded-lg border border-white/15 bg-black/40 px-2 py-1.5 text-[13px] text-white outline-none"
              />
              <button
                type="submit"
                className="rounded-lg bg-white/10 px-3 py-1.5 text-[13px] font-semibold text-white transition-colors hover:bg-white/20"
              >
                Save
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => {
                setFolderInput(folder);
                setRenaming(true);
              }}
              className="shrink-0 rounded-lg bg-white/10 px-3 py-1.5 text-[13px] font-semibold text-white transition-colors hover:bg-white/20"
            >
              Rename folder
            </button>
          ))}
      </div>

      <div className="mt-6 space-y-2">
        {loading ? (
          <p className="py-10 text-center text-white/50">Loading…</p>
        ) : files.length === 0 ? (
          <p className="py-10 text-center text-white/50">Nothing downloaded yet.</p>
        ) : (
          files.map((file) => (
            <div
              key={file.name}
              className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-semibold text-white">
                  {file.name}
                </span>
                <span className="block text-[12px] text-white/50">
                  {[formatBytes(file.size), formatDate(file.mtimeMs)].filter(Boolean).join(" · ")}
                </span>
              </span>
              {file.playable && (
                <button
                  type="button"
                  aria-label={`Play ${file.name}`}
                  onClick={() => setNowPlaying(file.name)}
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#E50914] text-white transition-colors hover:brightness-110"
                >
                  <Play size={16} />
                </button>
              )}
              <button
                type="button"
                aria-label={`Show ${file.name} in folder`}
                onClick={() => reveal(file.name)}
                className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-white/70 transition-colors hover:bg-white/10 hover:text-white"
              >
                <FolderOpen size={16} />
              </button>
              <button
                type="button"
                aria-label={`Delete ${file.name}`}
                onClick={() => void remove(file.name)}
                className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-white/70 transition-colors hover:bg-red-500/20 hover:text-red-400"
              >
                <Trash2 size={16} />
              </button>
            </div>
          ))
        )}
      </div>

      <button
        type="button"
        onClick={() => window.location.reload()}
        className="mt-4 inline-flex items-center gap-1.5 text-[13px] font-semibold text-white/50 transition-colors hover:text-white"
      >
        <RefreshCw size={13} /> Refresh
      </button>

      {activeUrl && activeFile && (
        <LocalFilePlayer src={activeUrl} title={activeFile.name} onClose={() => setNowPlaying(null)} />
      )}
    </div>
  );
}
