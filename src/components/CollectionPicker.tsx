import { useEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Check, FolderPlus, ListVideo } from "lucide-react";
import { toast } from "sonner";
import { CreateCollectionDialog } from "@/components/CreateCollectionDialog";
import type { MediaItem } from "@/lib/api";
import { withEnglishCollectionArtwork } from "@/lib/collectionArtwork";
import { ambientVars, useAmbientTheme } from "@/lib/ambientTheme";
import {
  addItemToCollection,
  isGuestCollectionProfile,
  MAX_COLLECTIONS,
  removeItemFromCollection,
  titleIsInCollection,
  useUserCollections,
} from "@/lib/userCollections";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

/**
 * The collection picker has two presentations:
 *
 * - default: a dialog/sheet, used by the long-press context menu.
 * - `anchorRef`: the same list as a dropdown hung under the trigger, matching
 *   the shelf service selector ("Top on ⌄") used elsewhere in the app.
 */
export function CollectionPicker({
  item,
  open,
  onOpenChange,
  anchorRef,
}: {
  item: MediaItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  anchorRef?: RefObject<HTMLElement | null>;
}) {
  const collections = useUserCollections();
  const [createOpen, setCreateOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const [menuPosition, setMenuPosition] = useState({ left: 12, top: 12 });
  // The menu stays mounted for one short beat after closing so it eases out
  // instead of disappearing on a hard cut.
  const [menuMounted, setMenuMounted] = useState(false);
  const [menuLeaving, setMenuLeaving] = useState(false);
  const asDropdown = !!anchorRef;
  // Match the details page's ambient tint (the hero buttons). The menu is
  // portalled to <body>, so the theme variables have to be set on it directly.
  const theme = useAmbientTheme(item);

  useEffect(() => {
    if (!open || !asDropdown) return;
    const updatePosition = () => {
      const rect = anchorRef?.current?.getBoundingClientRect();
      if (!rect) return;
      const width = Math.min(320, window.innerWidth - 24);
      setMenuPosition({
        left: Math.max(12, Math.min(rect.left, window.innerWidth - width - 12)),
        top: rect.bottom + 10,
      });
    };
    const closeOnOutside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (menuRef.current?.contains(target)) return;
      // The trigger owns its own toggle, so it is not an "outside" click.
      if (anchorRef?.current?.contains(target)) return;
      onOpenChange(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onOpenChange(false);
    };
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    document.addEventListener("pointerdown", closeOnOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
      document.removeEventListener("pointerdown", closeOnOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open, asDropdown, anchorRef, onOpenChange]);

  useEffect(() => {
    if (!asDropdown) return;
    if (open) {
      setMenuLeaving(false);
      setMenuMounted(true);
      return;
    }
    if (!menuMounted) return;
    setMenuLeaving(true);
    const timer = window.setTimeout(() => {
      setMenuMounted(false);
      setMenuLeaving(false);
    }, 160);
    return () => window.clearTimeout(timer);
  }, [open, asDropdown, menuMounted]);

  const toggleCollection = async (collectionId: string, name: string) => {
    if (!item || busy) return;
    if (titleIsInCollection(collectionId, item.type, item.id)) {
      if (removeItemFromCollection(collectionId, item.type, item.id)) {
        toast.success(`Removed from ${name}`);
      }
      onOpenChange(false);
      return;
    }
    setBusy(true);
    try {
      const artworkItem = await withEnglishCollectionArtwork(item);
      if (addItemToCollection(collectionId, artworkItem)) {
        toast.success(`Added to ${name}`);
      }
    } finally {
      setBusy(false);
    }
    onOpenChange(false);
  };

  const rows = (
    <>
      {isGuestCollectionProfile() && (
        <p className="mx-2 mb-1 rounded-lg bg-white/[0.05] px-2.5 py-2 text-xs text-white/60">
          Sign in to create collections.
        </p>
      )}
      <button
        type="button"
        role="menuitem"
        disabled={isGuestCollectionProfile() || collections.length >= MAX_COLLECTIONS}
        onClick={() => {
          onOpenChange(false);
          setCreateOpen(true);
        }}
        className={`flex min-h-11 w-full items-center gap-3 rounded-lg px-3.5 text-left text-sm font-semibold text-white transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:cursor-not-allowed disabled:opacity-40 ${
          asDropdown ? "" : "hover:bg-white/[0.08] focus-visible:bg-white/[0.08]"
        }`}
        style={
          asDropdown ? { background: "color-mix(in srgb, var(--theme) 48%, #262626)" } : undefined
        }
      >
        <FolderPlus size={18} aria-hidden="true" className="shrink-0" />
        <span className="min-w-0 flex-1 truncate">New collection</span>
        <span className="shrink-0 text-xs font-semibold text-white/45">
          {collections.length}/{MAX_COLLECTIONS}
        </span>
      </button>
      {collections.length >= MAX_COLLECTIONS && (
        <p className="px-3.5 pb-1.5 text-xs text-white/50">
          You’ve reached the {MAX_COLLECTIONS} collection limit.
        </p>
      )}
      {collections.length === 0 ? (
        <p className="px-3.5 py-2 text-sm text-white/55">
          Create a collection to keep titles together.
        </p>
      ) : (
        <ul>
          {collections.map((collection) => {
            const included = !!item && titleIsInCollection(collection.id, item.type, item.id);
            return (
              <li key={collection.id}>
                <button
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={included}
                  disabled={!item || busy}
                  onClick={() => void toggleCollection(collection.id, collection.name)}
                  className={`flex min-h-11 w-full items-center gap-3 rounded-lg px-3.5 text-left transition-colors hover:bg-white/[0.08] focus-visible:bg-white/[0.08] focus-visible:outline-none disabled:opacity-50 ${
                    included ? "bg-white/[0.06]" : ""
                  }`}
                >
                  <ListVideo size={18} className="shrink-0 text-white/65" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium text-white">
                    {collection.name}
                  </span>
                  <span className="shrink-0 text-xs tabular-nums text-white/45">
                    {collection.items.length}
                  </span>
                  {included && (
                    <Check size={16} className="shrink-0 text-white" aria-hidden="true" />
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );

  return (
    <>
      {asDropdown
        ? menuMounted &&
          createPortal(
            <>
              <button
                type="button"
                aria-label="Close collections menu"
                aria-hidden="true"
                tabIndex={-1}
                onClick={() => onOpenChange(false)}
                className={`fixed inset-0 z-[299] bg-black/40 sm:bg-transparent ${
                  menuLeaving ? "opacity-0 transition-opacity duration-150" : "ww-menu-fade"
                }`}
              />
              <div
                ref={menuRef}
                role="menu"
                aria-label="Add to collection"
                className={`fixed z-[300] w-[min(320px,calc(100vw-24px))] max-h-[min(60vh,420px)] overflow-y-auto rounded-2xl border p-1.5 shadow-[0_24px_60px_-12px_rgba(0,0,0,0.85)] backdrop-blur-xl ${
                  menuLeaving
                    ? "opacity-0 -translate-y-1 scale-[0.98] transition duration-150 ease-out"
                    : "ww-menu-in"
                }`}
                style={{
                  left: menuPosition.left,
                  top: menuPosition.top,
                  ...ambientVars(theme),
                  // Portalled to <body>: --theme is not inherited from the sheet,
                  // so tint the surface here like the status menu does.
                  background: "color-mix(in srgb, var(--theme) 62%, #1b1b1b)",
                  borderColor: "color-mix(in srgb, var(--theme) 45%, rgb(255 255 255 / 28%))",
                }}
              >
                <p className="px-3.5 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wider text-white/45">
                  Add to collection
                </p>
                {rows}
              </div>
            </>,
            document.body,
          )
        : open && (
            <Dialog open={open} onOpenChange={onOpenChange}>
              <DialogContent
                overlayClassName="z-[300]"
                className="bottom-0 left-0 top-auto z-[301] max-h-[min(82dvh,620px)] w-full max-w-none translate-x-0 translate-y-0 gap-0 overflow-y-auto rounded-t-2xl border border-white/10 bg-[#181818] p-0 text-white shadow-2xl sm:bottom-auto sm:left-[50%] sm:top-[50%] sm:w-[min(92vw,440px)] sm:max-w-lg sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-xl"
              >
                <DialogHeader className="border-b border-white/10 px-5 py-4 pr-14 text-left">
                  <DialogTitle className="text-lg font-bold">Add to collection</DialogTitle>
                  <DialogDescription className="text-sm text-white/55">
                    {item?.title}
                  </DialogDescription>
                </DialogHeader>
                <div className="p-2">{rows}</div>
              </DialogContent>
            </Dialog>
          )}
      <CreateCollectionDialog open={createOpen} onOpenChange={setCreateOpen} initialItem={item} />
    </>
  );
}
