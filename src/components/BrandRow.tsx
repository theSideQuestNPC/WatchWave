import { useRef } from "react";
import { ArrowUpRight } from "lucide-react";

import { prefetchQuery } from "@/lib/dataFetch";
import { fetchCategoryMedia, getCategoryCardTextColor, type BrandCategory } from "@/lib/categories";
import { HorizontalScrollFade } from "@/components/HorizontalScrollFade";
import { HolidayRowTitle } from "@/components/HolidayRowTitle";

const STALE_5M = 5 * 60 * 1000;
const NF_FONT = '"League Spartan Variable", "Inter Variable", system-ui, sans-serif';

export function BrandRow({
  title,
  categories,
  onSelect,
}: {
  title: string;
  categories: BrandCategory[];
  onSelect: (category: BrandCategory) => void;
}) {
  const warmTimer = useRef<number | null>(null);
  const warm = (category: BrandCategory) => {
    if (warmTimer.current) window.clearTimeout(warmTimer.current);
    warmTimer.current = window.setTimeout(() => {
      warmTimer.current = null;
      if (typeof document !== "undefined" && document.hidden) return;
      prefetchQuery(
        ["explore-category", category.id],
        () => fetchCategoryMedia(category),
        STALE_5M,
      );
    }, 110);
  };
  const cool = () => {
    if (warmTimer.current) {
      window.clearTimeout(warmTimer.current);
      warmTimer.current = null;
    }
  };

  return (
    <section className="group/brand-row relative mt-8 md:mt-10" aria-label={title}>
      <div className="mb-2 flex items-center gap-3 px-[4%]">
        <h2
          className="pf-row-title"
          style={{
            fontFamily: NF_FONT,
            fontWeight: 500,
            fontSize: "clamp(1.35rem, 2vw, 1.75rem)",
            color: "#ffffff",
            letterSpacing: "0.01em",
            textTransform: "none",
            lineHeight: 1.25,
            margin: 0,
          }}
        >
          <HolidayRowTitle>{title}</HolidayRowTitle>
        </h2>
      </div>
      <HorizontalScrollFade className="no-scrollbar flex gap-3 overflow-x-auto px-[4%] pb-2 scroll-smooth md:gap-5">
        {categories.map((category) => {
          const textColor = getCategoryCardTextColor(category.card_color, "#2c2f37");
          return (
            <button
              key={category.id}
              onClick={() => onSelect(category)}
              onMouseEnter={() => warm(category)}
              onFocus={() => warm(category)}
              onMouseLeave={cool}
              onBlur={cool}
              className="group relative grid w-[200px] shrink-0 place-items-center overflow-hidden rounded-[12px] sm:w-[260px] md:w-[310px]"
              aria-label={`Open ${category.name}`}
              style={{
                aspectRatio: "1.65 / 1",
                backgroundColor: category.card_color ?? "#2c2f37",
                color: textColor,
              }}
            >
              {category.logo && (
                <div
                  className="absolute"
                  style={{
                    inset: category.logo_inset ?? "8% 18% 27%",
                    bottom: "27%",
                    transform: category.logo_shift_y
                      ? `translateY(${category.logo_shift_y}%)`
                      : undefined,
                  }}
                >
                  <img
                    src={category.logo}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className="relative h-full w-full object-contain"
                    style={category.logo_filter ? { filter: category.logo_filter } : undefined}
                  />
                </div>
              )}
              {category.logo && (
                <span
                  className="absolute bottom-3 left-3 right-9 truncate text-left text-xs font-bold sm:text-sm"
                  style={{ color: textColor }}
                >
                  {category.name}
                </span>
              )}
              <ArrowUpRight
                aria-hidden="true"
                className="absolute bottom-3 right-4"
                size={16}
                strokeWidth={2}
                style={{ color: textColor }}
              />
            </button>
          );
        })}
      </HorizontalScrollFade>
    </section>
  );
}
