import { ArrowUpRight } from "lucide-react";
import { AWARD_CATEGORIES, type AwardCategory } from "@/lib/awards";
import { HorizontalScrollFade } from "@/components/HorizontalScrollFade";
import { HolidayRowTitle } from "@/components/HolidayRowTitle";

const NF_FONT = '"League Spartan Variable", "Inter Variable", system-ui, sans-serif';
const AWARD_CARD_COLOR = "#f1e5cc";

export function AwardsRow({ onSelect }: { onSelect: (award: AwardCategory) => void }) {
  return (
    <section className="group/awards-row relative mt-8 md:mt-10" aria-label="Browse by Awards">
      <div className="mb-2 flex items-center gap-3 px-[4%]">
        <h2
          className="pf-row-title"
          style={{
            fontFamily: NF_FONT,
            fontWeight: 500,
            fontSize: "clamp(1.35rem, 2vw, 1.75rem)",
            color: "#ffffff",
            letterSpacing: "0.01em",
            lineHeight: 1.25,
            margin: 0,
          }}
        >
          <HolidayRowTitle>Browse by Awards</HolidayRowTitle>
        </h2>
      </div>
      <HorizontalScrollFade className="no-scrollbar flex gap-3 overflow-x-auto px-[4%] pb-2 scroll-smooth md:gap-5">
        {AWARD_CATEGORIES.map((award) => (
          <button
            key={award.id}
            type="button"
            onClick={() => onSelect(award)}
            className="group relative grid w-[200px] shrink-0 place-items-center overflow-hidden rounded-[12px] transition-[filter,transform] hover:brightness-95 active:scale-[0.99] sm:w-[260px] md:w-[310px]"
            aria-label={`Browse ${award.name} winners`}
            style={{
              aspectRatio: "1.65 / 1",
              backgroundColor: AWARD_CARD_COLOR,
              color: "#17130d",
            }}
          >
            <div
              className="absolute"
              style={{
                inset: award.logoInset ?? "12% 18% 30%",
              }}
            >
              <img
                src={award.logo}
                alt=""
                loading="lazy"
                decoding="async"
                className="relative h-full w-full object-contain"
                style={{ mixBlendMode: award.logoBlendMode ?? "multiply" }}
              />
            </div>
            <span className="absolute bottom-3 left-3 right-9 truncate text-left text-xs font-bold sm:text-sm">
              {award.name}
            </span>
            <ArrowUpRight
              aria-hidden="true"
              className="absolute bottom-3 right-4"
              size={16}
              strokeWidth={2}
            />
          </button>
        ))}
      </HorizontalScrollFade>
    </section>
  );
}
