import { ChristmasShelves } from "@/components/ChristmasShelves";
import { isGuestMode } from "@/lib/profileDb";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";

import { BrandRow } from "@/components/BrandRow";
import { AwardsRow } from "@/components/AwardsRow";
import { AddCollectionCard } from "@/components/AddCollectionCard";
import { CreateCollectionDialog } from "@/components/CreateCollectionDialog";
import { DeferredSection } from "@/components/DeferredSection";
import { GenreRow } from "@/components/GenreRow";
import { HorizontalScrollFade } from "@/components/HorizontalScrollFade";
import { LiveChannelsRow } from "@/components/LiveChannelsRow";
import { StackedCollectionCard } from "@/components/StackedCollectionCard";
import {
  FRANCHISE_CATEGORIES,
  NOSTALGIA_CATEGORIES,
  PRODUCTION_CATEGORIES,
  STUDIO_CATEGORIES,
  type BrandCategory,
} from "@/lib/categories";
import { markReturnTarget, useRestoreScrollPoint } from "@/lib/navReturn";
import {
  deleteUserCollection,
  useUserCollections,
  type UserCollection,
} from "@/lib/userCollections";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";

export const Route = createFileRoute("/categories")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>) => ({
    create: search.create === true || search.create === "1",
  }),
  component: CategoriesPage,
  head: () => ({
    meta: [
      { title: "Categories — WatchWave" },
      {
        name: "description",
        content:
          "Browse WatchWave's genres, services, productions, nostalgia, franchises and awards.",
      },
      { property: "og:title", content: "Categories — WatchWave" },
      {
        property: "og:description",
        content:
          "Browse WatchWave's genres, services, productions, nostalgia, franchises and awards.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
});

function CategoriesPage() {
  const navigate = useNavigate();
  const collections = useUserCollections();
  const search = Route.useSearch();
  const [createOpen, setCreateOpen] = useState(search.create);
  const [deleteTarget, setDeleteTarget] = useState<UserCollection | null>(null);
  useRestoreScrollPoint();

  useEffect(() => {
    if (search.create) setCreateOpen(true);
  }, [search.create]);

  const openCategory = (category: BrandCategory) => {
    markReturnTarget();
    void navigate({ to: "/explore", search: { category: category.id } });
  };

  const openAward = (award: { id: string }) => {
    markReturnTarget();
    void navigate({ to: "/awards", search: { award: award.id } });
  };

  const openCollection = (collection: string) => {
    markReturnTarget();
    void navigate({
      to: "/collections",
      search: { collection },
    });
  };

  const createCollection = () => {
    if (isGuestMode()) {
      toast.info("Sign in to create collections.");
      return;
    }
    setCreateOpen(true);
  };

  const closeCreate = (open: boolean) => {
    setCreateOpen(open);
    if (!open && search.create) {
      void navigate({ to: "/categories", search: { create: false }, replace: true });
    }
  };

  const collectionCreated = (collection: { id: string }) => {
    void navigate({
      to: "/collections",
      search: { collection: collection.id },
    });
  };

  return (
    <main className="ww-page-enter min-h-screen bg-[var(--nf-bg)] px-[4%] pb-20 pt-24 text-white">
      <h1 className="px-[4%] font-display text-3xl font-bold md:text-4xl">Categories</h1>
      <section className="mt-7 px-[4%]">
        <h2 className="mb-4 text-xl font-bold">Your Collections</h2>
        <HorizontalScrollFade className="flex gap-4 overflow-x-auto pb-2 scroll-smooth [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {collections.map((collection) => (
            <ContextMenu key={collection.id}>
              <ContextMenuTrigger asChild>
                <div className="ww-card-enter w-[200px] shrink-0 sm:w-[260px] md:w-[310px]">
                  <StackedCollectionCard
                    collection={collection}
                    onClick={() => openCollection(collection.id)}
                  />
                </div>
              </ContextMenuTrigger>
              <ContextMenuContent>
                <ContextMenuItem
                  className="text-red-500 focus:text-red-500"
                  onSelect={() => setDeleteTarget(collection)}
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  Delete
                </ContextMenuItem>
              </ContextMenuContent>
            </ContextMenu>
          ))}
          <AddCollectionCard
            onClick={createCollection}
            className="w-[200px] shrink-0 sm:w-[260px] md:w-[310px]"
          />
        </HorizontalScrollFade>
      </section>
      <ChristmasShelves variant="catalog" />
      <GenreRow />
      <BrandRow title="Services" categories={STUDIO_CATEGORIES} onSelect={openCategory} />
      <BrandRow title="Productions" categories={PRODUCTION_CATEGORIES} onSelect={openCategory} />
      <DeferredSection>
        <LiveChannelsRow />
      </DeferredSection>
      <BrandRow title="Nostalgia" categories={NOSTALGIA_CATEGORIES} onSelect={openCategory} />
      <BrandRow title="Franchises" categories={FRANCHISE_CATEGORIES} onSelect={openCategory} />
      <AwardsRow onSelect={openAward} />
      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent className="border-white/10 bg-[#181818] text-white">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this collection?</AlertDialogTitle>
            <AlertDialogDescription className="text-white/60">
              This will permanently delete “{deleteTarget?.name}” and its saved collection data.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="border-white/15 bg-transparent text-white hover:bg-white/10 hover:text-white">
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              className="bg-[#E50914] text-white hover:bg-[#c40812]"
              onClick={(event) => {
                if (!deleteTarget) return;
                event.preventDefault();
                if (deleteUserCollection(deleteTarget.id)) {
                  toast.success("Collection deleted");
                  setDeleteTarget(null);
                } else {
                  toast.error("Couldn't delete collection.");
                }
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <CreateCollectionDialog
        open={createOpen}
        onOpenChange={closeCreate}
        onCreated={collectionCreated}
      />
    </main>
  );
}
