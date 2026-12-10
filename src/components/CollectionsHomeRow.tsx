import type { UserCollection } from "@/lib/userCollections";
import { StackedCollectionCard } from "@/components/StackedCollectionCard";
import { AddCollectionCard } from "@/components/AddCollectionCard";
import { HorizontalScrollFade } from "@/components/HorizontalScrollFade";
import { HolidayRowTitle } from "@/components/HolidayRowTitle";

export function CollectionsHomeRow({
  collections,
  onCollectionClick,
  onAddCollection,
}: {
  collections: UserCollection[];
  onCollectionClick: (collectionId: string) => void;
  onAddCollection: () => void;
}) {
  return (
    <section className="group/row relative py-4">
      <h2 className="mb-3 px-[4%] text-lg font-bold text-white md:text-xl">
        <HolidayRowTitle>Your Collections</HolidayRowTitle>
      </h2>
      <HorizontalScrollFade className="flex gap-4 overflow-x-auto px-[4%] pb-2 scroll-smooth [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {collections
          .filter((collection) => collection.showOnHome)
          .map((collection) => (
            <div key={collection.id} className="w-[200px] shrink-0 sm:w-[260px] md:w-[310px]">
              <StackedCollectionCard
                collection={collection}
                onClick={() => onCollectionClick(collection.id)}
              />
            </div>
          ))}
        <AddCollectionCard
          onClick={onAddCollection}
          className="w-[200px] shrink-0 sm:w-[260px] md:w-[310px]"
        />
      </HorizontalScrollFade>
    </section>
  );
}
