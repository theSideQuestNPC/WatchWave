import { useRef, useState, useEffect } from "react";
import { ArrowUpRight, ChevronLeft, ChevronRight } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { HorizontalScrollFade } from "@/components/HorizontalScrollFade";
import { HolidayRowTitle } from "@/components/HolidayRowTitle";

interface GenreCard {
  id: number;
  name: string;
  tint: string;
  backdrop: string;
}

const GENRES: GenreCard[] = [
  {
    id: 10749,
    name: "Romance",
    tint: "rgba(200,40,60,0.40)",
    backdrop: "/xnHVX37XZEp33hhCbYlQFq7ux1J.jpg",
  },
  {
    id: 18,
    name: "Drama",
    tint: "rgba(0,100,110,0.40)",
    backdrop: "/8ZTVqvKDQ8emSGUEMjsS4yHAwrp.jpg",
  },
  {
    id: 10751,
    name: "Family",
    tint: "rgba(150,100,30,0.40)",
    backdrop: "/eCynaAOgYYiw5yN5lBwz3IxqvaW.jpg",
  },
  {
    id: 10764,
    name: "Reality",
    tint: "rgba(30,80,140,0.40)",
    backdrop: "/hmEbQB5UlcwobldcSDNlLZiUnmA.jpg",
  },
  {
    id: 35,
    name: "Comedy",
    tint: "rgba(200,100,0,0.40)",
    backdrop: "/iuRVt8tFiXDPGgzavhuSa3QHRxD.jpg",
  },
  {
    id: 9648,
    name: "Mystery",
    tint: "rgba(70,0,90,0.45)",
    backdrop: "/85g84VtSf9tu1A9JqqruXEHspb7.jpg",
  },
  {
    id: 28,
    name: "Action",
    tint: "rgba(160,15,15,0.40)",
    backdrop: "/9FE5eD92WfVCiivM9Pq9GVSrlWk.jpg",
  },
  {
    id: 53,
    name: "Thriller",
    tint: "rgba(50,50,50,0.50)",
    backdrop: "/iWak7wT0j6ycCc8lKr4NBz9c7n5.jpg",
  },
  {
    id: 80,
    name: "Crime",
    tint: "rgba(15,30,80,0.45)",
    backdrop: "/tSPT36ZKlP2WVHJLM4cQPLSzv3b.jpg",
  },
  {
    id: 27,
    name: "Horror",
    tint: "rgba(90,0,0,0.50)",
    backdrop: "/gJbTXKNTL6O7r7PzF6ZRkJGBlPp.jpg",
  },
  {
    id: 14,
    name: "Fantasy",
    tint: "rgba(80,15,120,0.40)",
    backdrop: "/2u7zbn8EudG6kLlBzUYqP8RyFU4.jpg",
  },
  {
    id: 12,
    name: "Adventure",
    tint: "rgba(0,80,60,0.40)",
    backdrop: "/o7LzVmlOSYc3EspyVMC9bsTTARc.jpg",
  },
  {
    id: 878,
    name: "Sci-Fi",
    tint: "rgba(0,50,130,0.40)",
    backdrop: "/vgnoBSVzWAV9sNQUORaDGvDp7wx.jpg",
  },
  {
    id: 16,
    name: "Animation",
    tint: "rgba(20,100,50,0.40)",
    backdrop: "/dyJvKsNs2KP8qQnAXbRwDjblViy.jpg",
  },
  {
    id: 99,
    name: "Documentary",
    tint: "rgba(50,50,15,0.40)",
    backdrop: "/qmRUwosX4BsCj6QanpBYScLl3Sp.jpg",
  },
  {
    id: 10759,
    name: "Action & Adventure",
    tint: "rgba(120,30,0,0.40)",
    backdrop: "/yUiXA68FfQeA8cRBhd0Ao0jIRZt.jpg",
  },
  {
    id: 10768,
    name: "War & Politics",
    tint: "rgba(45,40,25,0.45)",
    backdrop: "/1m1c5gIWWkb1FEC9lzsoXHhhs7b.jpg",
  },
  {
    id: 10762,
    name: "Kids",
    tint: "rgba(0,90,150,0.40)",
    backdrop: "/8sSKdEmlmqF4kJUd28SqthXC4yZ.jpg",
  },
  {
    id: 10402,
    name: "Music",
    tint: "rgba(130,20,80,0.40)",
    backdrop: "/mLyW3UTgi2lsMdtueYODcfAB9Ku.jpg",
  },
  {
    id: 36,
    name: "History",
    tint: "rgba(80,60,20,0.45)",
    backdrop: "/lgBZlJ1LHQel5nneNQMoesmvc7l.jpg",
  },
  {
    id: 37,
    name: "Western",
    tint: "rgba(120,70,20,0.45)",
    backdrop: "/uVOw766bNqwSXSsTQLX0lekZ7Bu.jpg",
  },
  {
    id: 10752,
    name: "War",
    tint: "rgba(40,40,30,0.50)",
    backdrop: "/bdD39MpSVhKjxarTxLSfX6baoMP.jpg",
  },
  {
    id: 10770,
    name: "TV Movie",
    tint: "rgba(40,20,80,0.40)",
    backdrop: "/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
  },
  // Anime-specific genres
  {
    id: 90001,
    name: "Shonen",
    tint: "rgba(200,50,30,0.45)",
    backdrop: "/rqbCbjB19amtOtFQbb3K2lgm2zv.jpg",
  },
  {
    id: 90002,
    name: "Seinen",
    tint: "rgba(30,30,60,0.50)",
    backdrop: "/A4PHx94G7mvM3b8vsDJ5HEaQ6uv.jpg",
  },
  {
    id: 90003,
    name: "Ecchi",
    tint: "rgba(180,30,80,0.45)",
    backdrop: "/ol0H2DGp4ifBHA4JDlCpwJWxnY2.jpg",
  },
  {
    id: 90004,
    name: "Josei",
    tint: "rgba(160,60,100,0.45)",
    backdrop: "/qD211Hb5XwFxrszzBBe5EUYJerh.jpg",
  },
  {
    id: 90005,
    name: "Isekai",
    tint: "rgba(60,20,120,0.45)",
    backdrop: "/2NNKYsWXoO9w8fMctWX7utqyh95.jpg",
  },
  {
    id: 90006,
    name: "Mecha",
    tint: "rgba(20,60,80,0.50)",
    backdrop: "/49fzLedFVKgGgFChLMuulDJBY1c.jpg",
  },
  {
    id: 90007,
    name: "Slice of Life",
    tint: "rgba(60,100,40,0.40)",
    backdrop: "/1RgPyOhN4DRs225BGTlHJqCudII.jpg",
  },
];

function GenreCardItem({ genre }: { genre: GenreCard }) {
  return (
    <Link
      to="/explore"
      search={{ genre: String(genre.id) }}
      aria-label={`Browse ${genre.name} titles`}
      className="group relative grid aspect-[1.65/1] w-[200px] shrink-0 place-items-center overflow-hidden rounded-[12px] transition-[filter,transform] hover:brightness-110 active:scale-[0.99] sm:w-[260px] md:w-[310px]"
      style={{
        backgroundColor: "#2c2f37",
      }}
    >
      <img
        src={`https://image.tmdb.org/t/p/w500${genre.backdrop}`}
        alt=""
        loading="lazy"
        decoding="async"
        className="absolute inset-0 h-full w-full object-cover"
      />
      <span
        aria-hidden="true"
        className="absolute inset-0"
        style={{ backgroundColor: genre.tint }}
      />
      <span className="absolute bottom-3 left-3 right-9 truncate text-left text-xs font-bold text-white sm:text-sm">
        {genre.name}
      </span>
      <ArrowUpRight
        aria-hidden="true"
        className="absolute bottom-3 right-4 text-white"
        size={16}
        strokeWidth={2}
      />
    </Link>
  );
}

export function GenreRow() {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [atStart, setAtStart] = useState(true);
  const [atEnd, setAtEnd] = useState(false);

  function checkScroll() {
    const el = scrollRef.current;
    if (!el) return;
    setAtStart(el.scrollLeft <= 4);
    setAtEnd(el.scrollLeft + el.clientWidth >= el.scrollWidth - 4);
  }

  useEffect(() => {
    checkScroll();
    const el = scrollRef.current;
    if (!el) return;
    el.addEventListener("scroll", checkScroll, { passive: true });
    return () => el.removeEventListener("scroll", checkScroll);
  }, []);

  function scroll(dir: "left" | "right") {
    const el = scrollRef.current;
    if (!el) return;
    const amt = el.clientWidth * 0.8;
    el.scrollBy({ left: dir === "left" ? -amt : amt, behavior: "smooth" });
  }

  return (
    <section className="mt-8 md:mt-12">
      <div className="relative z-10 flex items-center gap-3 px-[4%] mb-2.5">
        <h3
          style={{
            fontFamily: '"League Spartan Variable", "Inter Variable", system-ui, sans-serif',
            fontWeight: 500,
            fontSize: "clamp(1.35rem, 2vw, 1.75rem)",
            color: "#ffffff",
            letterSpacing: "0.01em",
            textTransform: "none",
            textShadow: "none",
            lineHeight: 1.25,
            margin: 0,
          }}
        >
          <HolidayRowTitle>Genre Waves</HolidayRowTitle>
        </h3>
        <Link
          to="/explore"
          className="
            flex items-center gap-1 cursor-pointer
            select-none whitespace-nowrap
            hover:text-white transition-colors duration-200
          "
          style={{
            fontFamily: '"Inter Variable", system-ui, sans-serif',
            fontWeight: 700,
            fontSize: "0.85rem",
            letterSpacing: "0",
            textTransform: "none",
            color: "#e50914",
            textShadow: "none",
          }}
        >
          Explore All
        </Link>
      </div>

      <div className="relative group">
        {!atStart && (
          <button
            onClick={() => scroll("left")}
            aria-label="Scroll genres left"
            className="absolute left-2 top-1/2 -translate-y-1/2 z-10 w-10 h-10 rounded-full bg-black/70 text-white flex items-center justify-center md:invisible md:opacity-0 md:group-hover:visible md:group-hover:opacity-100 focus-visible:visible focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-white/80 transition-opacity hover:bg-black/90"
          >
            <ChevronLeft size={24} />
          </button>
        )}
        {!atEnd && (
          <button
            onClick={() => scroll("right")}
            aria-label="Scroll genres right"
            className="absolute right-2 top-1/2 -translate-y-1/2 z-10 w-10 h-10 rounded-full bg-black/70 text-white flex items-center justify-center md:invisible md:opacity-0 md:group-hover:visible md:group-hover:opacity-100 focus-visible:visible focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-white/80 transition-opacity hover:bg-black/90"
          >
            <ChevronRight size={24} />
          </button>
        )}

        <HorizontalScrollFade
          scrollRef={scrollRef}
          className="flex gap-3 overflow-x-auto overflow-y-hidden px-[4%] pb-4 scroll-smooth [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:gap-5"
        >
          {GENRES.map((g) => (
            <GenreCardItem key={g.id} genre={g} />
          ))}
        </HorizontalScrollFade>
      </div>
    </section>
  );
}
