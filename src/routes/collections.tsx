import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import type { MediaItem, MediaType } from "@/lib/api";
import { SettingsToggle } from "@/components/SettingsToggle";
import {
  deleteUserCollection,
  updateUserCollection,
  useUserCollections,
  type UserCollection,
} from "@/lib/userCollections";
import { MediaCard } from "@/components/MediaCard";

export const Route = createFileRoute("/collections")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>) => ({
    collection: typeof search.collection === "string" ? search.collection : undefined,
  }),
  component: CollectionsPage,
  head: () => ({ meta: [{ title: "Collections — WatchWave" },
      { name: "description", content: "Organize your favourite WatchWave titles into collections." },
      { property: "og:title", content: "Collections — WatchWave" },
      { property: "og:description", content: "Organize your favourite WatchWave titles into collections." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ] }),
});

function itemAsMedia(item: {
  id: number;
  type: MediaType;
  snapshot?: CollectionItemSnapshot;
}): MediaItem {
  const saved = item.snapshot;
  return {
    id: item.id,
    type: item.type,
    title: saved?.title || "Title unavailable",
    overview: saved?.overview || "",
    poster: saved?.poster || "",
    backdrop: saved?.backdrop || "",
    year: saved?.year,
    rating: saved?.rating,
  };
}

type CollectionItemSnapshot = {
  title: string;
  poster: string;
  backdrop: string;
  overview: string;
  year?: string;
  rating?: number;
};

function CollectionsPage() {
  const collections = useUserCollections();
  const navigate = useNavigate({ from: "/collections" });
  const search = Route.useSearch();
  const [selectedId, setSelectedId] = useState<string | null>(search.collection ?? null);
  const selected = collections.find((collection) => collection.id === selectedId) ?? null;

  useEffect(() => {
    setSelectedId(search.collection ?? null);
    if (!search.collection) {
      void navigate({
        to: "/categories",
        search: { create: false },
        replace: true,
      });
    }
  }, [navigate, search.collection]);

  if (!selected) return null;

  return (
    <main className="min-h-screen bg-[var(--nf-bg)] px-[4%] pb-20 pt-24 text-white">
      <div className="mx-auto max-w-7xl">
        <CollectionDetails
          key={selected.id}
          collection={selected}
          onBack={() => void navigate({ to: "/categories", search: { create: false } })}
        />
      </div>
    </main>
  );
}

function CollectionDetails({
  collection,
  onBack,
}: {
  collection: UserCollection;
  onBack: () => void;
}) {
  const [name, setName] = useState(collection.name);
  const [description, setDescription] = useState(collection.description);
  const [editingName, setEditingName] = useState(false);
  const [editingDescription, setEditingDescription] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const save = () => {
    if (!name.trim()) {
      if (name === collection.name) return;
      toast.error("Collection name is required.");
      setName(collection.name);
      return;
    }
    const nextName = name.trim();
    const nextDescription = description.trim();
    if (nextName === collection.name && nextDescription === collection.description) return;
    if (!updateUserCollection(collection.id, { name: nextName, description: nextDescription })) {
      toast.error("Couldn't save collection changes.");
      setName(collection.name);
      setDescription(collection.description);
      return;
    }
    toast.success("Collection saved");
  };
  const items = useMemo(() => collection.items.map(itemAsMedia), [collection.items]);
  return (
    <section className="collection-edit">
      <button
        type="button"
        onClick={onBack}
        className="mb-4 inline-flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-semibold text-white/70 hover:bg-white/[0.08] hover:text-white"
      >
        <ArrowLeft size={18} />
        Categories
      </button>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          {editingName ? (
            <input
              autoFocus
              value={name}
              maxLength={40}
              aria-label="Collection name"
              onChange={(event) => setName(event.target.value)}
              onBlur={() => {
                setEditingName(false);
                save();
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  event.currentTarget.blur();
                }
              }}
              className="w-full max-w-2xl rounded-md bg-transparent font-display text-3xl font-bold outline-none focus-visible:ring-2 focus-visible:ring-white/40 md:text-4xl"
            />
          ) : (
            <h1 className="font-display text-3xl font-bold md:text-4xl">
              <button
                type="button"
                aria-label="Edit collection name"
                onClick={() => setEditingName(true)}
                className="text-left focus-visible:rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
              >
                {collection.name}
              </button>
            </h1>
          )}
          {editingDescription ? (
            <textarea
              autoFocus
              value={description}
              maxLength={200}
              aria-label="Collection description"
              onChange={(event) => setDescription(event.target.value)}
              onBlur={() => {
                setEditingDescription(false);
                save();
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                  event.preventDefault();
                  event.currentTarget.blur();
                }
              }}
              rows={2}
              className="mt-2 w-full max-w-2xl resize-none rounded-md bg-transparent text-sm text-white/80 outline-none focus-visible:ring-2 focus-visible:ring-white/40"
            />
          ) : (
            description.trim() && (
              <p className="mt-2 max-w-2xl text-sm text-white/80">
                <button
                  type="button"
                  aria-label="Edit collection description"
                  onClick={() => setEditingDescription(true)}
                  className="text-left focus-visible:rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
                >
                  {collection.description}
                </button>
              </p>
            )
          )}
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex min-h-11 items-center gap-2 text-sm text-white/70">
            <SettingsToggle
              checked={collection.showOnHome}
              label="Show on Home"
              onChange={(checked) =>
                !updateUserCollection(collection.id, { showOnHome: checked }) &&
                toast.error("Couldn't update the Home visibility setting.")
              }
            />
            Show on Home
          </div>
          {confirmDelete ? (
            <>
              <button
                type="button"
                onClick={() => {
                  if (deleteUserCollection(collection.id)) {
                    toast.success("Collection deleted");
                    onBack();
                  }
                }}
                className="min-h-11 rounded-lg bg-[#E50914] px-3 text-sm font-bold"
              >
                Confirm delete
              </button>
              <button
                type="button"
                aria-label="Cancel delete"
                onClick={() => setConfirmDelete(false)}
                className="grid h-11 w-11 place-items-center rounded-lg bg-white/10"
              >
                <X size={18} />
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="grid h-11 w-11 place-items-center rounded-lg text-white/65 hover:bg-white/10 hover:text-white"
              aria-label="Delete collection"
              title="Delete collection"
            >
              <Trash2 size={18} />
            </button>
          )}
        </div>
      </div>

      {items.length ? (
        <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
          {items.map((item) => (
            <MediaCard key={`${item.type}:${item.id}`} item={item} fill forceLandscape />
          ))}
        </div>
      ) : (
        <p className="rounded-lg bg-white/[0.04] px-4 py-6 text-center text-sm text-white/55">
          This collection is empty.
        </p>
      )}
    </section>
  );
}
