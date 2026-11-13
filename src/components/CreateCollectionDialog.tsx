import { useEffect, useState } from "react";
import { Check, Plus, Search, X } from "lucide-react";
import { toast } from "sonner";
import { api, type MediaItem } from "@/lib/api";
import { withEnglishCollectionArtwork } from "@/lib/collectionArtwork";
import {
  createUserCollection,
  isGuestCollectionProfile,
  MAX_COLLECTION_ITEMS,
  MAX_COLLECTIONS,
  MIN_COLLECTION_ITEMS,
  useUserCollections,
  type UserCollection,
} from "@/lib/userCollections";

async function resolveCollectionArtwork(items: MediaItem[]): Promise<MediaItem[]> {
  const resolved: MediaItem[] = [];
  for (let index = 0; index < items.length; index += 6) {
    resolved.push(
      ...(await Promise.all(items.slice(index, index + 6).map(withEnglishCollectionArtwork))),
    );
  }
  return resolved;
}

export function CreateCollectionDialog({
  open,
  onOpenChange,
  initialItem,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialItem?: MediaItem | null;
  onCreated?: (collection: UserCollection) => void;
}) {
  const collections = useUserCollections();
  const [step, setStep] = useState<1 | 2>(1);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<MediaItem[]>([]);
  const [selected, setSelected] = useState<MediaItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [busy, setBusy] = useState(false);
  const atLimit = collections.length >= MAX_COLLECTIONS;

  useEffect(() => {
    if (open) {
      setStep(1);
      setName("");
      setDescription("");
      setQuery("");
      setResults([]);
      setSelected(initialItem ? [initialItem] : []);
      setSearching(false);
      setSearchError("");
      setBusy(false);
    }
  }, [open, initialItem]);

  useEffect(() => {
    const text = query.trim();
    if (!open || step !== 2 || text.length < 2) {
      setResults([]);
      setSearching(false);
      setSearchError("");
      return;
    }

    let active = true;
    setResults([]);
    setSearching(true);
    setSearchError("");
    const timer = window.setTimeout(() => {
      void Promise.allSettled([api.searchMulti(text), api.searchAnime(text)])
        .then(([catalogResult, animeResult]) => {
          if (!active) return;
          const errors = [catalogResult, animeResult].filter(
            (result): result is PromiseRejectedResult => result.status === "rejected",
          );
          if (errors.length === 2) {
            for (const error of errors) {
              console.error("[collections] Title search failed", error.reason);
            }
            setSearchError("Search is unavailable right now. Please try again.");
            return;
          }
          for (const error of errors) {
            console.warn("[collections] A title search source failed", error.reason);
          }
          const catalog = catalogResult.status === "fulfilled" ? catalogResult.value : [];
          const anime = animeResult.status === "fulfilled" ? animeResult.value : [];
          const unique = new Map<string, MediaItem>();
          for (const item of [...catalog, ...anime]) unique.set(`${item.type}:${item.id}`, item);
          setResults([...unique.values()]);
        })
        .finally(() => {
          if (active) setSearching(false);
        });
    }, 300);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [open, query, step]);

  const toggleItem = (item: MediaItem) => {
    setSelected((current) => {
      const exists = current.some((entry) => entry.id === item.id && entry.type === item.type);
      if (exists)
        return current.filter((entry) => entry.id !== item.id || entry.type !== item.type);
      if (current.length >= MAX_COLLECTION_ITEMS) return current;
      return [...current, item];
    });
  };

  const submit = async () => {
    if (atLimit || selected.length < MIN_COLLECTION_ITEMS || busy) return;
    setBusy(true);
    try {
      const artworkItems = await resolveCollectionArtwork(selected);
      const created = createUserCollection(name, description, artworkItems);
      if (!created) return;
      toast.success(`Created ${created.name}`);
      onCreated?.(created);
      onOpenChange(false);
    } catch (error) {
      console.error("[collections] Couldn't create collection", error);
      toast.error("Couldn't create this collection. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={`fixed inset-0 z-[1200] ${open ? "visible" : "invisible pointer-events-none"}`}
      aria-hidden={!open}
    >
      <button
        type="button"
        aria-label="Close create collection"
        onClick={() => onOpenChange(false)}
        className={`absolute inset-0 bg-black/75 transition-opacity ${open ? "opacity-100" : "opacity-0"}`}
      />
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-collection-title"
        className={`collection-dialog absolute left-1/2 top-1/2 flex max-h-[88dvh] w-[min(92vw,500px)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#181818] shadow-2xl transition-[opacity,transform] ${
          open ? "opacity-100" : "pointer-events-none scale-[0.98] opacity-0"
        }`}
      >
        <header className="relative border-b border-white/[0.08] px-5 pb-4 pt-5">
          <div className="flex items-start justify-between gap-4 pr-9">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-white/45">
                Step {step} of 2
              </p>
              <h2 id="create-collection-title" className="mt-1 text-xl font-bold">
                {step === 1 ? "Name your collection" : "Add titles"}
              </h2>
              <p className="mt-1 text-sm text-white/55">
                {collections.length}/{MAX_COLLECTIONS} collections
              </p>
            </div>
            <button
              type="button"
              aria-label="Close"
              onClick={() => onOpenChange(false)}
              className="absolute right-3 top-3 grid h-11 w-11 place-items-center rounded-full text-white/70 hover:bg-white/10 hover:text-white"
            >
              <X size={20} />
            </button>
          </div>
          <div className="mt-4 h-1 overflow-hidden rounded-full bg-white/10">
            <div
              className={`h-full rounded-full bg-white transition-[width] duration-300 ${step === 1 ? "w-1/2" : "w-full"}`}
            />
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          {isGuestCollectionProfile() && (
            <p className="mb-4 rounded-lg bg-white/[0.05] px-3 py-2 text-xs text-white/55">
              Guest collections are stored on this device only.
            </p>
          )}

          {atLimit && (
            <p className="mb-4 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-sm text-white/60">
              You’ve reached the {MAX_COLLECTIONS} collection limit.
            </p>
          )}

          {step === 1 ? (
            <div className="space-y-4">
              <label className="block text-sm font-semibold text-white/80">
                Name
                <input
                  autoFocus
                  value={name}
                  maxLength={40}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="e.g. Christmas"
                  className="mt-1.5 h-11 w-full rounded-xl border border-white/10 bg-[#242424] px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-white"
                />
              </label>
              <label className="block text-sm font-semibold text-white/80">
                Description <span className="font-normal text-white/45">(optional)</span>
                <textarea
                  value={description}
                  maxLength={200}
                  onChange={(event) => setDescription(event.target.value)}
                  rows={3}
                  className="mt-1.5 w-full resize-none rounded-xl border border-white/10 bg-[#242424] px-3 py-2 text-base outline-none focus-visible:ring-2 focus-visible:ring-white"
                />
              </label>
            </div>
          ) : (
            <div>
              <p className="mb-3 text-sm text-white/60">
                Add at least {MIN_COLLECTION_ITEMS} movies, shows, or anime to your collection.
              </p>
              <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-[#242424] px-3 focus-within:border-white/30 focus-within:ring-2 focus-within:ring-white/70">
                <Search size={18} aria-hidden="true" className="shrink-0 text-white/50" />
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") event.preventDefault();
                  }}
                  placeholder="Search movies, shows, and anime"
                  aria-label="Search movies, shows, and anime"
                  autoComplete="off"
                  className="h-12 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-white/40"
                />
                {searching && (
                  <span className="text-xs text-white/45" role="status">
                    Searching…
                  </span>
                )}
              </div>
              <p className="mb-3 mt-2 text-xs text-white/45">
                {selected.length}/{MIN_COLLECTION_ITEMS} titles selected ·{" "}
                {selected.length < MIN_COLLECTION_ITEMS
                  ? `add ${MIN_COLLECTION_ITEMS - selected.length} more`
                  : "ready to create"}
              </p>

              {query.trim().length < 2 ? (
                <p className="rounded-xl border border-dashed border-white/10 px-4 py-8 text-center text-sm text-white/45">
                  Type at least 2 characters to search.
                </p>
              ) : searchError ? (
                <p className="rounded-xl border border-white/10 px-4 py-8 text-center text-sm text-white/55">
                  {searchError}
                </p>
              ) : results.length ? (
                <ul className="max-h-[min(36dvh,280px)] divide-y divide-white/[0.08] overflow-y-auto rounded-xl border border-white/[0.08]">
                  {results.map((item) => {
                    const active = selected.some(
                      (entry) => entry.id === item.id && entry.type === item.type,
                    );
                    return (
                      <li
                        key={`${item.type}:${item.id}`}
                        className="flex min-h-[68px] items-center gap-3 px-3"
                      >
                        {item.poster ? (
                          <img
                            src={item.poster}
                            alt=""
                            loading="lazy"
                            className="h-12 w-9 shrink-0 rounded-md bg-white/10 object-cover"
                          />
                        ) : (
                          <span className="h-12 w-9 shrink-0 rounded-md bg-white/10" />
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold">{item.title}</span>
                          <span className="text-xs capitalize text-white/45">
                            {item.type}
                            {item.year ? ` · ${item.year}` : ""}
                          </span>
                        </span>
                        <button
                          type="button"
                          aria-label={`${active ? "Remove" : "Add"} ${item.title} ${active ? "from" : "to"} collection`}
                          aria-pressed={active}
                          disabled={!active && selected.length >= MAX_COLLECTION_ITEMS}
                          onClick={() => toggleItem(item)}
                          className={`grid h-10 w-10 shrink-0 place-items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:cursor-not-allowed disabled:opacity-40 ${
                            active
                              ? "bg-white text-black"
                              : "bg-white/[0.08] text-white hover:bg-white/[0.16]"
                          }`}
                        >
                          {active ? <Check size={19} /> : <Plus size={19} />}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : searching ? null : (
                <p className="rounded-xl border border-white/10 px-4 py-8 text-center text-sm text-white/45">
                  No matching titles found.
                </p>
              )}
            </div>
          )}
        </div>

        <footer className="flex items-center justify-between gap-3 border-t border-white/[0.08] px-5 py-4">
          {step === 1 ? (
            <>
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                className="min-h-11 rounded-lg px-4 text-sm font-semibold text-white/65 hover:bg-white/[0.08] hover:text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!name.trim() || atLimit}
                onClick={() => setStep(2)}
                className="collection-primary-button min-h-11 rounded-full px-6 text-sm font-bold text-white transition disabled:cursor-not-allowed disabled:opacity-40"
              >
                <span>Next</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => setStep(1)}
                className="min-h-11 rounded-lg px-4 text-sm font-semibold text-white/65 hover:bg-white/[0.08] hover:text-white disabled:opacity-40"
              >
                Back
              </button>
              <button
                type="button"
                disabled={
                  selected.length < MIN_COLLECTION_ITEMS ||
                  selected.length > MAX_COLLECTION_ITEMS ||
                  atLimit ||
                  busy
                }
                onClick={() => void submit()}
                className="collection-primary-button min-h-11 rounded-full px-6 text-sm font-bold text-white transition disabled:cursor-not-allowed disabled:opacity-40"
              >
                <span>
                  {busy
                    ? "Creating…"
                    : `Create${selected.length >= MIN_COLLECTION_ITEMS ? ` (${selected.length})` : ""}`}
                </span>
              </button>
            </>
          )}
        </footer>
      </section>
    </div>
  );
}
