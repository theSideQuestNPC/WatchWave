import { Plus } from "lucide-react";

export function AddCollectionCard({
  onClick,
  className = "w-full",
}: {
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Add a new collection"
      className={`group/add ${className} min-w-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-4 focus-visible:ring-offset-black`}
    >
      <span className="relative block aspect-[1.65/1] overflow-visible">
        <span
          aria-hidden="true"
          className="absolute left-[8%] right-[8%] top-0 h-[12%] rounded-t-[14px] bg-[#484848] transition-transform duration-200 group-hover/add:-translate-y-1.5"
        />
        <span
          aria-hidden="true"
          className="absolute left-[4%] right-[4%] top-[5%] h-[13%] rounded-t-[14px] bg-[#303030] transition-transform duration-200 group-hover/add:-translate-y-1"
        />
        <span className="absolute inset-x-0 bottom-0 top-[10%] grid place-items-center overflow-hidden rounded-[14px] bg-[#1d1d1d] text-white/55 transition-colors group-hover/add:bg-[#272727] group-hover/add:text-white/80">
          <Plus size={48} strokeWidth={1.5} aria-hidden="true" />
        </span>
      </span>
      <span className="mt-2 block truncate text-[15px] font-bold text-white">
        Add a new collection
      </span>
    </button>
  );
}
