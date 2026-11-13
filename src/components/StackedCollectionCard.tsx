import { useEffect, useMemo, useState } from "react";
import { ListVideo } from "lucide-react";
import type { UserCollection } from "@/lib/userCollections";
import { getEnglishCollectionBackdrop } from "@/lib/collectionArtwork";

/**
 * Stack geometry, measured from the "create collection" template:
 *   front card : full width, starts 22px below the top of the stack
 *   2nd layer  : 3.9% narrower on each side, starts 8px from the top (peeks 14px above the front card)
 *   3rd layer  : 8.4% narrower on each side, starts at the very top   (peeks 8px above the 2nd)
 * The layers sit BEHIND the front card and get narrower the further back they are.
 */
const STACK_TOP = 22;
const BACK_LAYERS = [
  { key: "far", slot: 2, inset: "8.4%", top: 0, tone: "#3b3b3b" },
  { key: "mid", slot: 1, inset: "3.9%", top: 8, tone: "#323232" },
] as const;

export function StackedCollectionCard({
  collection,
  onClick,
}: {
  collection: UserCollection;
  onClick: () => void;
}) {
  const coverItems = useMemo(() => collection.items.slice(0, 3), [collection.items]);
  const fallbackCovers = useMemo(
    () => coverItems.map((item) => item.snapshot?.backdrop || item.snapshot?.poster || ""),
    [coverItems],
  );
  const coverKey = coverItems
    .map((item, index) => `${item.type}:${item.id}:${fallbackCovers[index]}`)
    .join("|");
  const [coverState, setCoverState] = useState<{ key: string; covers: string[] }>({
    key: "",
    covers: [],
  });
  // covers[0] = front card, covers[1] = 2nd layer, covers[2] = 3rd layer
  const covers = coverState.key === coverKey ? coverState.covers : fallbackCovers;

  useEffect(() => {
    let active = true;
    setCoverState({ key: coverKey, covers: fallbackCovers });
    void Promise.all(
      coverItems.map(async (item, index) => {
        try {
          return (
            (await getEnglishCollectionBackdrop(item.type, item.id)) || fallbackCovers[index] || ""
          );
        } catch (error) {
          console.warn("[collections] Couldn't load English collection backdrop", error);
          return fallbackCovers[index] || "";
        }
      }),
    ).then((resolvedCovers) => {
      if (active) setCoverState({ key: coverKey, covers: resolvedCovers });
    });
    return () => {
      active = false;
    };
  }, [coverItems, coverKey, fallbackCovers]);

  const frontCover = covers[0] || "";

  return (
    <button
      type="button"
      onClick={onClick}
      className="group w-full min-w-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-4 focus-visible:ring-offset-black"
      aria-label={`Open ${collection.name}, ${collection.items.length} titles`}
    >
      {/* Room above the front card for the two layers peeking out behind it */}
      <span className="relative block" style={{ paddingTop: STACK_TOP }}>
        {/* Back layers: always drawn (grey when the collection has fewer than 3 titles) */}
        {BACK_LAYERS.map(({ key, slot, inset, top, tone }) => {
          const art = covers[slot] || "";
          return (
            <span
              key={key}
              aria-hidden="true"
              className="pointer-events-none absolute overflow-hidden transition-transform duration-300 ease-out group-hover:-translate-y-1"
              style={{
                left: inset,
                right: inset,
                top,
                bottom: 0,
                borderRadius: 14,
                background: tone,
              }}
            >
              {art && (
                <img
                  src={art}
                  alt=""
                  loading="lazy"
                  draggable={false}
                  className="h-full w-full object-cover object-top"
                />
              )}
            </span>
          );
        })}

        {/* Front card */}
        <span
          aria-hidden="true"
          className="relative block aspect-video w-full overflow-hidden bg-[#262626]"
          style={{ borderRadius: 14 }}
        >
          {frontCover && (
            <img
              src={frontCover}
              alt=""
              loading="lazy"
              draggable={false}
              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.035]"
            />
          )}
          <span className="absolute bottom-2 right-2 inline-flex items-center gap-1.5 rounded-md bg-black/85 px-2 py-1 text-xs font-bold tabular-nums text-white shadow-[0_1px_8px_rgba(0,0,0,0.65)]">
            <ListVideo size={14} aria-hidden="true" />
            {collection.items.length}
          </span>
        </span>
      </span>

      <span className="mt-2 block truncate text-[15px] font-bold text-white">
        {collection.name}
      </span>
    </button>
  );
}
