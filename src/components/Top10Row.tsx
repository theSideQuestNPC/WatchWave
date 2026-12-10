// =============================================================
// Top10Row.tsx — Netflix Top 10 Carousel
// Horizontal 16:9 cards with rank overlay, expanding on hover to
// show video preview + metadata panel (Netflix style).
// =============================================================

import { useRef, useState, useEffect } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { type MediaItem } from "@/lib/api";
import { setTop10 } from "@/lib/top10";
import { MediaCard } from "@/components/MediaCard";
import { HolidayRowTitle } from "@/components/HolidayRowTitle";

// ─────────────────────────────────────────────────────────────
// Constants — horizontal 16:9 cards
// ─────────────────────────────────────────────────────────────
const CARD_W_DESKTOP = 356; // 16:9 base card width
const CARD_H_DESKTOP = 200; // 16:9 base card height
const CARD_W_MOBILE = 250;
const CARD_H_MOBILE = 141;
function useIsMobile(): boolean {
  const [mobile, setMobile] = useState(
    () => typeof window !== "undefined" && window.innerWidth < 640,
  );
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)");
    const onChange = (e: MediaQueryListEvent) => setMobile(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return mobile;
}

// ─────────────────────────────────────────────────────────────
// Row Container
// ─────────────────────────────────────────────────────────────

export function Top10Row({ title, items }: { title: string; items: MediaItem[] }) {
  const stripRef = useRef<HTMLDivElement>(null);
  const isMobile = useIsMobile();
  const CARD_H = isMobile ? CARD_H_MOBILE : CARD_H_DESKTOP;
  const [atStart, setAtStart] = useState(true);
  const [atEnd, setAtEnd] = useState(false);

  // Publish today's ranks so any card elsewhere can show a TOP 10 #n badge.
  useEffect(() => {
    setTop10(items || []);
  }, [items]);

  if (!items?.length) return null;

  const top10 = items.slice(0, 10);

  const onScroll = () => {
    const el = stripRef.current;
    if (!el) return;
    setAtStart(el.scrollLeft <= 4);
    setAtEnd(el.scrollLeft + el.clientWidth >= el.scrollWidth - 4);
  };

  const scroll = (dir: 1 | -1) => {
    if (!stripRef.current) return;
    stripRef.current.scrollBy({
      left: dir * stripRef.current.clientWidth * 0.85,
      behavior: "smooth",
    });
  };

  return (
    <section
      className="media-card-shelf group/row relative mt-4 md:mt-5 select-none font-display"
      style={{ overflow: "visible" }}
    >
      {/* ── Row Title Header ── */}
      <div className="flex items-center gap-3 px-[4%] mb-4">
        <h3 className="pf-shelf-title">
          <HolidayRowTitle>{title}</HolidayRowTitle>
        </h3>

        <span
          className="
            hidden md:flex items-center gap-0.5 cursor-pointer
            opacity-0 group-hover/row:opacity-100
            -translate-x-2 group-hover/row:translate-x-0
            transition-all duration-300 ease-out
            select-none whitespace-nowrap
          "
          style={{
            fontFamily: '"League Spartan Variable", "Inter Variable", system-ui, sans-serif',
            fontWeight: 700,
            fontSize: "0.85rem",
            letterSpacing: "0",
            textTransform: "none",
            color: "#E50914",
            textShadow: "none",
          }}
        >
          Explore All
        </span>

        <span
          className="hidden md:block flex-1 h-px opacity-0 group-hover/row:opacity-100 transition-opacity duration-500"
          style={{ background: "linear-gradient(to right, rgba(229,9,20,0.35), transparent)" }}
        />
      </div>

      {/* ── Slider Window ── */}
      <div className="relative" style={{ overflow: "visible" }}>
        {/* Left Control Arrow */}
        <button
          onClick={() => scroll(-1)}
          aria-label="Scroll left"
          className="
            hidden md:grid place-items-center
            absolute left-0 z-30
            text-white opacity-0 group-hover/row:opacity-100 transition-all duration-300
          "
          style={{
            // Track pads 96px top / -48px margin, so visible cards start 48px
            // down — offset the arrows to center on the *visible* card area.
            top: 90,
            height: CARD_H + 40,
            width: "4%",
            visibility: atStart ? "hidden" : "visible",
            background: "linear-gradient(to right, rgba(0,0,0,0.85) 40%, transparent 100%)",
          }}
        >
          <span className="grid place-items-center w-9 h-9 rounded-full border border-white/30 bg-black/60 backdrop-blur-sm hover:border-white hover:bg-black/90 transition-all">
            <ChevronLeft size={20} strokeWidth={2.5} />
          </span>
        </button>

        {/* Scroll Track — overflow visible so rank numerals + hover panels
            aren't sliced; horizontal scroll still works via overflow-x. */}
        <div
          ref={stripRef}
          onScroll={onScroll}
          className="no-scrollbar"
          style={{
            // Horizontal scrolling clips vertical overflow too. Leave enough
            // room for the scaled hover card and its metadata panel.
            overflowX: "auto",
            overflowY: "hidden",
            scrollBehavior: "smooth",
            paddingTop: 96,
            paddingBottom: 600,
            marginTop: -48,
            marginBottom: -600,
          }}
        >
          <div
            className="flex items-end overflow-visible"
            style={{
              gap: 0, // each ranked card already reserves its own numeral gutter
              paddingLeft: "4%", // FIX: card margin already holds the numeral, so no extra left space needed
              paddingRight: "4%",
            }}
          >
            {top10.map((item, i) => (
              <MediaCard key={`${item.type}-${item.id}`} item={item} big={true} rank={i + 1} />
            ))}
          </div>
        </div>

        {/* Right Control Arrow */}
        <button
          onClick={() => scroll(1)}
          aria-label="Scroll right"
          className="
            hidden md:grid place-items-center
            absolute right-0 z-30
            text-white opacity-0 group-hover/row:opacity-100 transition-all duration-300
          "
          style={{
            top: 90,
            height: CARD_H + 40,
            width: "4%",
            visibility: atEnd ? "hidden" : "visible",
            background: "linear-gradient(to left, rgba(0,0,0,0.85) 40%, transparent 100%)",
          }}
        >
          <span className="grid place-items-center w-9 h-9 rounded-full border border-white/30 bg-black/60 backdrop-blur-sm hover:border-white hover:bg-black/90 transition-all">
            <ChevronRight size={20} strokeWidth={2.5} />
          </span>
        </button>
      </div>
    </section>
  );
}
