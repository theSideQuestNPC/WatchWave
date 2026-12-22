import { forwardRef, useCallback, useContext, useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { createPortal } from "react-dom";
import {
  Dice5,
  Copy,
  CalendarClock,
  Grid2X2,
  Eye,
  ExternalLink,
  Heart,
  Info,
  ListPlus,
  Play,
  Share2,
  Settings,
  ThumbsDown,
  ThumbsUp,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";
import { useActiveProfile } from "@/lib/profileDb";
import { AmbientColorContext } from "@/lib/continuousAmbient";
import { useTitleModalActions } from "@/lib/titleModalContext";
import {
  getTitleState,
  isOnMyList,
  setInWatchlist,
  setWatchStatus,
  toggleDislike,
  toggleLike,
} from "@/lib/titleState";
import type { MediaItem, MediaType } from "@/lib/api";
import { SurpriseMeDialog } from "@/components/SurpriseMeDialog";
import { FinishPlannerDialog } from "@/components/FinishPlannerDialog";
import { CollectionPicker } from "@/components/CollectionPicker";
import { useExperimentalFeatures, useFinishPlannerActive } from "@/lib/experimentalFeatures";

type MenuState = {
  x: number;
  y: number;
  item?: MediaItem;
};

export function ContextActions() {
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [surpriseOpen, setSurpriseOpen] = useState(false);
  const [plannerItem, setPlannerItem] = useState<MediaItem | null>(null);
  const [collectionPickerItem, setCollectionPickerItem] = useState<MediaItem | null>(null);
  const firstItemRef = useRef<HTMLButtonElement>(null);
  const profile = useActiveProfile();
  const experimentalFeatures = useExperimentalFeatures();
  const ambient = useContext(AmbientColorContext);
  const surpriseMeEnabled = experimentalFeatures.enabled && experimentalFeatures.surpriseMe;
  const finishPlannerEnabled = useFinishPlannerActive();
  const { open: openTitle } = useTitleModalActions();
  const accent = `color-mix(in srgb, #e50914 76%, ${ambient})`;

  const closeMenu = useCallback(() => setMenu(null), []);

  useEffect(() => {
    const handleContextMenu = (event: MouseEvent) => {
      const target = event.target;
      event.preventDefault();
      if (!(target instanceof Element)) {
        setMenu({ x: event.clientX, y: event.clientY });
        return;
      }
      if (target.closest("[data-custom-context-menu]")) {
        return;
      }

      const card = target.closest<HTMLElement>("[data-media-card]");
      if (card) {
        const type = card.dataset.mediaType as MediaType | undefined;
        const id = Number(card.dataset.mediaId);
        if (!type || !Number.isFinite(id) || id <= 0) return;
        setMenu({
          x: event.clientX,
          y: event.clientY,
          item: {
            id,
            type,
            title: card.dataset.mediaTitle || "Untitled",
            overview: card.dataset.mediaOverview || "",
            poster: card.dataset.mediaPoster || "",
            backdrop: card.dataset.mediaBackdrop || "",
            year: card.dataset.mediaYear || undefined,
            rating: Number(card.dataset.mediaRating) || undefined,
            isAnime: card.dataset.mediaAnime === "true",
          },
        });
        return;
      }

      setMenu({ x: event.clientX, y: event.clientY });
    };

    window.addEventListener("contextmenu", handleContextMenu, { passive: false });
    return () => window.removeEventListener("contextmenu", handleContextMenu);
  }, []);

  useEffect(() => {
    const handleOpen = (event: Event) => {
      const item = (event as CustomEvent<MediaItem>).detail;
      if (finishPlannerEnabled && item) setPlannerItem(item);
    };
    window.addEventListener("ww-open-finish-planner", handleOpen);
    return () => window.removeEventListener("ww-open-finish-planner", handleOpen);
  }, [finishPlannerEnabled]);

  useEffect(() => {
    if (!finishPlannerEnabled) setPlannerItem(null);
  }, [finishPlannerEnabled]);

  useEffect(() => {
    let pressTimer: number | undefined;
    let startX = 0;
    let startY = 0;
    let longPressItem: MediaItem | null = null;
    const onTouchStart = (event: TouchEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const card = target.closest<HTMLElement>("[data-media-card]");
      if (!card || card.closest("[data-custom-context-menu]")) return;
      const type = card.dataset.mediaType as MediaType | undefined;
      const id = Number(card.dataset.mediaId);
      if (!type || !Number.isFinite(id) || id <= 0) return;
      const touch = event.touches[0];
      if (!touch) return;
      startX = touch.clientX;
      startY = touch.clientY;
      longPressItem = {
        id,
        type,
        title: card.dataset.mediaTitle || "Untitled",
        overview: card.dataset.mediaOverview || "",
        poster: card.dataset.mediaPoster || "",
        backdrop: card.dataset.mediaBackdrop || "",
        year: card.dataset.mediaYear || undefined,
        rating: Number(card.dataset.mediaRating) || undefined,
      };
      pressTimer = window.setTimeout(() => {
        setMenu({ x: startX, y: startY, item: longPressItem ?? undefined });
        pressTimer = undefined;
      }, 550);
    };
    const clearTimer = () => {
      if (pressTimer !== undefined) window.clearTimeout(pressTimer);
      pressTimer = undefined;
    };
    const onTouchMove = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (touch && Math.hypot(touch.clientX - startX, touch.clientY - startY) > 12) clearTimer();
    };
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    window.addEventListener("touchend", clearTimer, { passive: true });
    window.addEventListener("touchcancel", clearTimer, { passive: true });
    return () => {
      clearTimer();
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", clearTimer);
      window.removeEventListener("touchcancel", clearTimer);
    };
  }, []);

  useEffect(() => {
    if (!menu) return;
    firstItemRef.current?.focus();
  }, [menu]);

  useEffect(() => {
    if (!surpriseMeEnabled) setSurpriseOpen(false);
  }, [surpriseMeEnabled]);

  const openSurprise = () => {
    closeMenu();
    setSurpriseOpen(true);
  };
  const openPlanner = (item: MediaItem) => {
    closeMenu();
    setPlannerItem(item);
  };
  const itemInList = menu?.item ? isOnMyList(getTitleState(menu.item.type, menu.item.id)) : false;
  const itemWatched = menu?.item
    ? getTitleState(menu.item.type, menu.item.id)?.watchStatus === "watched"
    : false;
  const menuTop = menu
    ? Math.max(8, Math.min(menu.y, window.innerHeight - (menu.item ? 440 : 320)))
    : 0;
  const menuLeft = menu ? Math.max(8, Math.min(menu.x, window.innerWidth - 274)) : 0;

  const titleShareUrl = (item: MediaItem) => {
    const url = new URL(
      `/title/${encodeURIComponent(item.type)}/${item.id}`,
      window.location.origin,
    );
    if (item.type === "anime") {
      url.searchParams.set("title", item.title);
      const year = String(item.year ?? item.releaseDate ?? "").slice(0, 4);
      if (/^\d{4}$/.test(year)) url.searchParams.set("year", year);
    }
    return url.toString();
  };

  const shareItem = async (item: MediaItem) => {
    const url = titleShareUrl(item);
    try {
      if (navigator.share) {
        await navigator.share({ title: item.title, url });
      } else {
        await navigator.clipboard.writeText(url);
        toast.success("Title link copied");
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      toast.error("Couldn’t share this title");
    }
    closeMenu();
  };

  const copyItemLink = async (item: MediaItem) => {
    const url = titleShareUrl(item);
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Title link copied");
      closeMenu();
    } catch {
      toast.error("Couldn't copy the title link");
    }
  };

  const showTitle = (item: MediaItem) =>
    openTitle(item.type, item.id, undefined, false, false, undefined, item);
  const playTitle = (item: MediaItem) =>
    openTitle(item.type, item.id, undefined, true, true, undefined, item);

  return (
    <>
      {menu &&
        createPortal(
          <div
            className="fixed inset-0 z-[1000]"
            onPointerDown={(event) => {
              if (event.target === event.currentTarget) closeMenu();
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") closeMenu();
            }}
          >
            <div
              data-custom-context-menu
              role="menu"
              aria-label={menu.item ? `${menu.item.title} actions` : "Quick actions"}
              className="fixed z-[1001] max-h-[calc(100dvh-16px)] w-[min(258px,calc(100vw-16px))] overflow-y-auto rounded-xl border border-white/15 p-1.5 text-white shadow-[0_20px_50px_rgba(0,0,0,0.4)] backdrop-blur-xl"
              style={{
                left: menuLeft,
                top: menuTop,
                backgroundColor: `color-mix(in srgb, ${ambient} 42%, rgba(12, 31, 38, 0.88))`,
                ["--menu-accent" as string]: accent,
              }}
            >
              {menu.item ? (
                <>
                  <MenuButton
                    ref={firstItemRef}
                    Icon={Play}
                    label="Play"
                    ambient={ambient}
                    onClick={() => {
                      playTitle(menu.item!);
                      closeMenu();
                    }}
                  />
                  <MenuButton
                    Icon={Info}
                    label="Details"
                    ambient={ambient}
                    onClick={() => {
                      showTitle(menu.item!);
                      closeMenu();
                    }}
                  />
                  {finishPlannerEnabled && (
                    <MenuButton
                      Icon={CalendarClock}
                      label="Finish planner"
                      iconSize={18}
                      ambient={ambient}
                      onClick={() => openPlanner(menu.item!)}
                    />
                  )}
                  <MenuButton
                    Icon={ExternalLink}
                    label="Open in new tab"
                    ambient={ambient}
                    onClick={() => {
                      window.open(titleShareUrl(menu.item!), "_blank", "noopener,noreferrer");
                      closeMenu();
                    }}
                  />
                  <MenuButton
                    Icon={ListPlus}
                    label={itemInList ? "Remove from watchlist" : "Add to watchlist"}
                    ambient={ambient}
                    onClick={() => {
                      void setInWatchlist(menu.item!, !itemInList);
                      closeMenu();
                    }}
                  />
                  <MenuButton
                    Icon={ListPlus}
                    label="Add to collection"
                    ambient={ambient}
                    onClick={() => {
                      setCollectionPickerItem(menu.item ?? null);
                      closeMenu();
                    }}
                  />
                  <MenuButton
                    Icon={Eye}
                    label={itemWatched ? "Clear watched status" : "Mark as watched"}
                    ambient={ambient}
                    onClick={() => {
                      setWatchStatus(menu.item!, itemWatched ? null : "watched");
                      toast.success(itemWatched ? "Watched status cleared" : "Marked as watched");
                      closeMenu();
                    }}
                  />
                  <MenuSeparator />
                  <MenuButton
                    Icon={ThumbsDown}
                    label="Dislike"
                    ambient={ambient}
                    onClick={() => {
                      toggleDislike(menu.item!);
                      closeMenu();
                    }}
                  />
                  <MenuButton
                    Icon={ThumbsUp}
                    label="I like this"
                    ambient={ambient}
                    onClick={() => {
                      toggleLike(menu.item!, "thumb");
                      closeMenu();
                    }}
                  />
                  <MenuButton
                    Icon={Heart}
                    label="Love this"
                    ambient={ambient}
                    onClick={() => {
                      toggleLike(menu.item!, "fire");
                      closeMenu();
                    }}
                  />
                  <MenuSeparator />
                  <MenuButton
                    Icon={Share2}
                    label="Share"
                    ambient={ambient}
                    onClick={() => void shareItem(menu.item!)}
                  />
                  <MenuButton
                    Icon={Copy}
                    label="Share link"
                    ambient={ambient}
                    onClick={() => void copyItemLink(menu.item!)}
                  />
                </>
              ) : (
                <>
                  {surpriseMeEnabled && (
                    <MenuButton
                      ref={firstItemRef}
                      Icon={Dice5}
                      label="Surprise Me"
                      ambient={ambient}
                      onClick={openSurprise}
                    />
                  )}
                  <LinkMenu
                    to="/my-list"
                    Icon={ListPlus}
                    label="My List"
                    ambient={ambient}
                    onClick={closeMenu}
                  />
                  <LinkMenu
                    to="/my-space"
                    Icon={UserRound}
                    label="MySpace"
                    ambient={ambient}
                    onClick={closeMenu}
                  />
                  <LinkMenu
                    to="/categories"
                    Icon={Grid2X2}
                    label="See more in Categories"
                    ambient={ambient}
                    onClick={closeMenu}
                  />
                  <MenuSeparator />
                </>
              )}
              {!menu.item && (
                <>
                  <LinkMenu
                    to="/profiles"
                    Icon={UserRound}
                    label="Switch profile"
                    detail={profile?.name}
                    ambient={ambient}
                    onClick={closeMenu}
                  />
                  <LinkMenu
                    to="/profile"
                    Icon={Settings}
                    label="Settings"
                    ambient={ambient}
                    onClick={closeMenu}
                  />
                </>
              )}
            </div>
          </div>,
          document.body,
        )}
      <SurpriseMeDialog open={surpriseOpen} onOpenChange={setSurpriseOpen} />
      <FinishPlannerDialog
        item={plannerItem}
        open={!!plannerItem}
        onOpenChange={(open) => {
          if (!open) setPlannerItem(null);
        }}
      />
      <CollectionPicker
        item={collectionPickerItem}
        open={!!collectionPickerItem}
        onOpenChange={(open) => {
          if (!open) setCollectionPickerItem(null);
        }}
      />
    </>
  );
}

const MenuButton = forwardRef<
  HTMLButtonElement,
  {
    Icon: typeof Play;
    label: string;
    detail?: string;
    iconSize?: number;
    ambient: string;
    onClick: () => void;
  }
>(function MenuButton({ Icon, label, detail, iconSize = 16, ambient, onClick }, ref) {
  const activeColor = `color-mix(in srgb, ${ambient} 42%, rgba(255,255,255,.1))`;
  return (
    <button
      ref={ref}
      type="button"
      role="menuitem"
      onClick={onClick}
      onMouseEnter={(event) => {
        event.currentTarget.style.backgroundColor = activeColor;
      }}
      onMouseLeave={(event) => {
        event.currentTarget.style.backgroundColor = "";
      }}
      onFocus={(event) => {
        event.currentTarget.style.backgroundColor = activeColor;
      }}
      onBlur={(event) => {
        event.currentTarget.style.backgroundColor = "";
      }}
      className="group flex min-h-[38px] w-full items-center gap-3 rounded-lg px-3 text-left text-sm font-semibold text-white/90 outline-none transition-colors duration-150 focus-visible:ring-1 focus-visible:ring-white/40"
    >
      <Icon
        size={iconSize}
        strokeWidth={1.8}
        className="shrink-0 text-white/75 transition-transform duration-200 ease-out group-hover:-translate-y-0.5 group-hover:scale-110 group-active:scale-90 motion-reduce:transition-none"
      />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {detail && <span className="truncate text-[11px] text-white/50">{detail}</span>}
    </button>
  );
});

function MenuSeparator() {
  return <div role="separator" className="mx-3 my-1 h-px bg-white/20" />;
}

function LinkMenu({
  to,
  Icon,
  label,
  detail,
  ambient,
  onClick,
}: {
  to: string;
  Icon: typeof Play;
  label: string;
  detail?: string;
  ambient: string;
  onClick: () => void;
}) {
  const activeColor = `color-mix(in srgb, ${ambient} 42%, rgba(255,255,255,.1))`;
  return (
    <Link
      to={to}
      preload="viewport"
      role="menuitem"
      onClick={onClick}
      onMouseEnter={(event) => {
        event.currentTarget.style.backgroundColor = activeColor;
      }}
      onMouseLeave={(event) => {
        event.currentTarget.style.backgroundColor = "";
      }}
      onFocus={(event) => {
        event.currentTarget.style.backgroundColor = activeColor;
      }}
      onBlur={(event) => {
        event.currentTarget.style.backgroundColor = "";
      }}
      className="group flex min-h-[38px] items-center gap-3 rounded-lg px-3 text-sm font-semibold text-white/90 outline-none transition-colors duration-150 focus-visible:ring-1 focus-visible:ring-white/40"
    >
      <Icon
        size={16}
        strokeWidth={1.8}
        className="shrink-0 text-white/75 transition-transform duration-200 ease-out group-hover:-translate-y-0.5 group-hover:scale-110 group-active:scale-90 motion-reduce:transition-none"
      />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {detail && <span className="truncate text-[11px] text-white/50">{detail}</span>}
    </Link>
  );
}
