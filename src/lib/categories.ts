import { POSTER_OVERRIDES, type MediaItem } from "@/lib/api";

export type TmdbCategoryType =
  | "company"
  | "network"
  | "collection"
  | "keyword"
  | "provider"
  | "curated"
  /** Netflix-style originals shelf: TV by network id, films by pinned ids. */
  | "originals";

export type MediaCategory = {
  id: string;
  name: string;
  description: string;
  placeholder: string;
  source: "tmdb" | "anilist";
  tmdb_id?: number;
  tmdb_ids?: number[];
  type?: TmdbCategoryType;
  /** TMDB watch-provider (JustWatch) ID — used for subscription shelves. */
  watch_provider?: number;
  watch_provider_ids?: number[];
  /** TMDB network ID for original TV programming offered by a provider. */
  network_id?: number;
  /** Explicit movie IDs, for universes TMDB has no single object for. */
  movie_ids?: number[];
  /** Explicit TV series IDs, same reason as movie_ids. */
  series_ids?: number[];
  anilist_studio?: string;
  anilist_search?: string;
  card_color?: string;
};

export type BrandCategory = MediaCategory & {
  /**
   * Category ids shown as their own card grid *inside* this category's page
   * (a studio's labels and film collections). Ids are looked up in
   * CATEGORY_CATALOG, so a subcard must be registered there too.
   */
  subcards?: string[];
  logo?: string;
  logo_filter?: string;
  /**
   * Inset for the logo box, as a CSS `inset` shorthand. Portrait and square
   * marks fill a 16:9 card far more heavily than wide wordmarks do, so the tall
   * ones are given more room to read at the same visual weight as neighbours.
   *
   * Deliberately `inset` rather than `padding`: percentage padding resolves
   * against the containing block's *width* on every side, which collapses a tall
   * logo to a sliver, while `inset` uses height for the vertical sides.
   */
  logo_inset?: string;
  /** Optional lift in % of the logo box, for marks that read better just above
   * the optical centre. Omit for a plain centre. */
  logo_shift_y?: number;
};

export function getCategoryCardTextColor(
  backgroundColor: string | undefined,
  fallbackBackground: string,
): string {
  const value = backgroundColor ?? fallbackBackground;
  const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim());
  if (!match) return "#ffffff";

  let hex = match[1];
  if (hex.length === 3) hex = [...hex].map((digit) => digit + digit).join("");
  const color = Number.parseInt(hex, 16);
  const channels = [(color >> 16) & 255, (color >> 8) & 255, color & 255].map((channel) => {
    const srgb = channel / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  });
  const luminance = channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  const blackContrast = (luminance + 0.05) / 0.05;
  const whiteContrast = 1.05 / (luminance + 0.05);
  return blackContrast >= whiteContrast ? "#000000" : "#ffffff";
}

/**
 * Roster entries are TMDB TV search terms. A reboot can share its name with the
 * original (there are two "Avatar: The Last Airbender", and "Ben 10" matches
 * the 2016 reboot as readily as the 2005 classic), so an entry can carry its
 * premiere year to pin the right one.
 */
type RosterEntry = string | [title: string, year: number];

const NOSTALGIA_ROSTERS: Record<string, RosterEntry[]> = {
  "cartoon-network": [
    "Ben 10",
    "Adventure Time",
    "Regular Show",
    "The Amazing World of Gumball",
    "Dexter's Laboratory",
    "Johnny Bravo",
    "The Powerpuff Girls",
    "Courage the Cowardly Dog",
    "Ed, Edd n Eddy",
    "Samurai Jack",
    "Foster's Home for Imaginary Friends",
    "Codename: Kids Next Door",
    "The Grim Adventures of Billy & Mandy",
    "Chowder",
    "The Marvelous Misadventures of Flapjack",
    "Teen Titans",
    "Young Justice",
    "Steven Universe",
    "Over the Garden Wall",
    "Generator Rex",
    "Megas XLR",
    "Sym-Bionic Titan",
    "Star Wars: The Clone Wars",
    "Class of 3000",
    "Camp Lazlo",
    "My Gym Partner's a Monkey",
    "Evil Con Carne",
    "Cow and Chicken",
  ],
  jetix: [
    "Power Rangers Dino Thunder",
    "Power Rangers S.P.D.",
    "Super Robot Monkey Team Hyperforce Go!",
    "Yin Yang Yo!",
    "Pucca",
    "Oban Star-Racers",
    "Galactik Football",
    "Sonic X",
    "Shaman King",
    "W.I.T.C.H.",
    "A.T.O.M. (Alpha Teens On Machines)",
    "Monster Buster Club",
    "Get Ed",
    "Dragon Booster",
    "Iggy Arbuckle",
    "Code Lyoko",
    "Shinzo",
    "NASCAR Racers",
    "Team Galaxy",
    "Spider-Man: The Animated Series",
    "X-Men: The Animated Series",
    "The Incredible Hulk",
    "Fantastic Four",
    "Digimon Data Squad",
    "Pokémon: Battle Frontier",
  ],
  "fox-kids": [
    "Mighty Morphin Power Rangers",
    "X-Men: The Animated Series",
    "Spider-Man: The Animated Series",
    "Batman: The Animated Series",
    "Digimon Adventure",
    "Goosebumps",
    "Life with Louie",
    "Eek! The Cat",
    "Bobby's World",
    "The Tick",
    "Godzilla: The Series",
    "Monster Rancher",
    "Medabots",
    "Flint the Time Detective",
    "Transformers: Robots in Disguise",
    "Power Rangers In Space",
    "Power Rangers Time Force",
    "VR Troopers",
    "Big Bad Beetleborgs",
    "Masked Rider",
    "Gargoyles",
    "Beast Wars: Transformers",
    "The Pirates of Dark Water",
    "Taz-Mania",
    "Animaniacs",
  ],
  nickelodeon: [
    "SpongeBob SquarePants",
    "Avatar: The Last Airbender",
    "The Legend of Korra",
    "Danny Phantom",
    "The Fairly OddParents",
    "Jimmy Neutron: Boy Genius",
    "Invader Zim",
    "Rugrats",
    "Hey Arnold!",
    "The Adventures of Jimmy Neutron",
    "Rocko's Modern Life",
    "CatDog",
    "Aaahh!!! Real Monsters",
    "The Wild Thornberrys",
    "Rocket Power",
    "As Told by Ginger",
    "ChalkZone",
    "My Life as a Teenage Robot",
    "El Tigre: The Adventures of Manny Rivera",
    "T.U.F.F. Puppy",
    "Teenage Mutant Ninja Turtles (2012)",
    "The Loud House",
    "All That",
    "Kenan & Kel",
    "Drake & Josh",
    "iCarly",
    "Zoey 101",
  ],
  "disney-channel": [
    "Phineas and Ferb",
    "Gravity Falls",
    "Kim Possible",
    "The Proud Family",
    "Lilo & Stitch: The Series",
    "House of Mouse",
    "Recess",
    "American Dragon: Jake Long",
    "The Emperor's New School",
    "Brandy & Mr. Whiskers",
    "Dave the Barbarian",
    "Fillmore!",
    "Gargoyles",
    "DuckTales",
    "TaleSpin",
    "Darkwing Duck",
    "Goof Troop",
    "Chip 'n Dale: Rescue Rangers",
    "Star vs. the Forces of Evil",
    "The Owl House",
    "Amphibia",
    "That's So Raven",
    "The Suite Life of Zack & Cody",
    "Wizards of Waverly Place",
    "Hannah Montana",
  ],
  boomerang: [
    "Tom and Jerry",
    "Scooby-Doo, Where Are You!",
    "The Flintstones",
    "The Jetsons",
    "Yogi Bear",
    "Wacky Races",
    "Top Cat",
    "Huckleberry Hound",
    "Hong Kong Phooey",
    "Johnny Quest",
    "Space Ghost",
    "The Smurfs",
    "The Snorks",
    "Inspector Gadget",
    "Speed Racer",
    "Dastardly and Muttley in Their Flying Machines",
    "Droopy, Master Detective",
    "The Pink Panther Show",
    "Looney Tunes",
    "Merrie Melodies",
    "Popeye the Sailor",
    "Duck Dodgers",
    "The Perils of Penelope Pitstop",
    "Secret Squirrel",
    "SWAT Kats: The Radical Squadron",
  ],
  toonami: [
    "Dragon Ball Z",
    "Dragon Ball Super",
    "Naruto",
    "Naruto Shippuden",
    "One Piece",
    "Bleach",
    "Attack on Titan",
    "My Hero Academia",
    "Demon Slayer: Kimetsu no Yaiba",
    "Jujutsu Kaisen",
    "Fullmetal Alchemist: Brotherhood",
    "Cowboy Bebop",
    "Samurai Champloo",
    "Hunter x Hunter",
    "Yu Yu Hakusho",
    "JoJo's Bizarre Adventure",
    "One-Punch Man",
    "Mob Psycho 100",
    "Fire Force",
    "Black Clover",
    "Sword Art Online",
    "FLCL",
    "Mobile Suit Gundam",
    "Parasyte -the maxim-",
    "Space Dandy",
    "Samurai Jack",
    "Megalo Box",
    "Dr. STONE",
  ],
  "mbc-3": [
    "SpongeBob SquarePants",
    "Avatar: The Last Airbender",
    "Ben 10",
    "Jackie Chan Adventures",
    "Totally Spies!",
    "Danny Phantom",
    "The Fairly OddParents",
    "Teenage Mutant Ninja Turtles",
    "Pokémon",
    "Yu-Gi-Oh!",
    "Beyblade",
    "Captain Tsubasa",
    "Inspector Gadget",
    "Tom and Jerry",
    "Shaun the Sheep",
    "The Adventures of Jimmy Neutron",
    "Kim Possible",
    "Martin Mystery",
    "Code Lyoko",
    "Monster Buster Club",
    "Generator Rex",
    "Winx Club",
    "Xiaolin Showdown",
    "Ed, Edd n Eddy",
    "The Powerpuff Girls",
    "Courage the Cowardly Dog",
    "Foster's Home for Imaginary Friends",
    "Chowder",
  ],
  "adult-swim": [
    "Rick and Morty",
    "The Boondocks",
    "Robot Chicken",
    "Aqua Teen Hunger Force",
    "Metalocalypse",
    "The Venture Bros.",
    "Space Ghost Coast to Coast",
    "Harvey Birdman, Attorney at Law",
    "Sealab 2021",
    "Squidbillies",
    "Moral Orel",
    "Superjail!",
    "Tim and Eric Awesome Show, Great Job!",
    "Xavier: Renegade Angel",
    "The Eric Andre Show",
    "Smiling Friends",
    "Primal",
    "Samurai Jack",
    "FLCL",
    "Off the Air",
    "Check It Out! with Dr. Steve Brule",
    "Joe Pera Talks with You",
    "Nathan for You",
    "Black Dynamite",
    "China, IL",
  ],
  // The SpaceToon era: the dubbed anime and cartoons that channel carried across
  // the Middle East, plus the Western and Japanese heavyweights it is remembered for.
  "space-toon": [
    "Dragon Ball Z",
    "Naruto",
    "One Piece",
    "Hunter x Hunter",
    "Bleach",
    "Attack on Titan",
    "Detective Conan",
    ["Ben 10", 2005],
    "Batman: The Animated Series",
    "Batman Beyond",
    "SpongeBob SquarePants",
    "Tom and Jerry Tales",
    "Looney Tunes",
    "The Simpsons",
    "Doraemon",
    "The Amazing World of Gumball",
    "Rick and Morty",
    "Phineas and Ferb",
    "Pokémon",
    "Slam Dunk",
    "Haikyu!!",
    "Inazuma Eleven",
    "Captain Tsubasa",
    ["Avatar: The Last Airbender", 2005],
    "Fullmetal Alchemist: Brotherhood",
    "Scooby-Doo, Where Are You!",
    "Adventure Time",
    "Transformers",
    "Spider-Man",
    "Courage the Cowardly Dog",
  ],
};

export const NETWORK_IDS = {
  "cartoon-network": 11,
  nickelodeon: 6,
  "disney-channel": 78,
  boomerang: 134,
  "adult-swim": 80,
  mbc3: 3225,
  "fox-kids": 125,
} as const;

export const TMDB_NETWORK_IDS: Record<string, { type: "network" | "company"; id: number }> = {
  "cartoon-network": { type: "network", id: 56 },
  "fox-kids": { type: "company", id: 2527 },
  nickelodeon: { type: "network", id: 13 },
  "disney-channel": { type: "network", id: 54 },
  boomerang: { type: "network", id: 224 },
  "adult-swim": { type: "network", id: 80 },
  jetix: { type: "company", id: 11090 },
};

/**
 * Subscription shelves ("what can I actually watch on this service right now").
 *
 * TMDB's discover `with_watch_providers` filter is the right tool here — the old
 * `with_companies` IDs answered a different question ("what did this studio
 * produce") and surfaced titles that aren't streamable on the service at all.
 */
/**
 * Verified once against `/watch/providers/movie|tv?watch_region=US` and pinned
 * here. The IDs are stable but not officially frozen — if a row suddenly goes
 * empty, re-check it against that endpoint. Two findings worth keeping:
 * `1899` is the live Max entry (TMDB still names it "HBO Max"), and Paramount+
 * is `2303` ("Paramount Plus Premium") because the legacy `531` is dead here and
 * returns only a handful of stale titles.
 */
export const WATCH_PROVIDER_IDS = {
  netflix: 8,
  "disney-plus": 337,
  "hbo-max": 1899,
  "prime-video": 9,
  "paramount-plus": 2303,
  hulu: 15,
  "amc-plus": 526,
  peacock: 386,
  "apple-tv": 350,
  crunchyroll: 283,
  tubi: 73,
  roku: 207,
  shudder: 99,
  starz: 43,
} as const;

/**
 * JustWatch data is licensed per country, so provider shelves are pinned to a
 * single region. US is intentional for now; a per-user region would have to
 * become part of the request *and* the server cache key.
 */
export const WATCH_REGION = "US";

/** A company's own catalog as a card (labels on a studio page). */
function companyCard(
  id: string,
  name: string,
  tmdbId: number | number[],
  description: string,
  logo?: string,
  tuning?: {
    inset?: string;
    shiftY?: number;
    color?: string;
    logoFilter?: string;
  },
): BrandCategory {
  return {
    id,
    name,
    description,
    placeholder: name,
    source: "tmdb",
    type: "company",
    ...(Array.isArray(tmdbId) ? { tmdb_ids: tmdbId } : { tmdb_id: tmdbId }),
    ...(logo ? { logo } : {}),
    ...(tuning?.inset ? { logo_inset: tuning.inset } : {}),
    ...(tuning?.shiftY !== undefined ? { logo_shift_y: tuning.shiftY } : {}),
    ...(tuning?.color ? { card_color: tuning.color } : {}),
    ...(tuning?.logoFilter ? { logo_filter: tuning.logoFilter } : {}),
  };
}

/** A TMDB collection ("every film in this series") as a card. */
function collectionCard(id: string, name: string, tmdbId: number): BrandCategory {
  return {
    id,
    name,
    description: `${name}: the complete collection.`,
    placeholder: name,
    source: "tmdb",
    type: "collection",
    tmdb_ids: [tmdbId],
  };
}

/**
 * "Made by Netflix" — the Originals shelf.
 *
 * The TV side is native: TMDB's Netflix *network* (213) is a real object and
 * discover pages it fine. The movie side is not — there is no Netflix
 * production company in TMDB (the name only matches junk namesakes), no
 * keyword, and Netflix Original films credit their production houses instead
 * (Glass Onion → T-Street, The Irishman → Sikelia…), so the film canon is a
 * pinned, individually resolved ID list. One ID per film, checked for the
 * right year and a Netflix release before being written down.
 */
const TMDB_ORIGINALS_IDS = {
  network: 213,
  movies: [
    512195, 661374, 398978, 545609, 646380, 405774, 400106, 426426, 503736, 497582, 725201, 49046,
    696806, 492188, 537996, 387426, 283587, 509967, 501929, 537116, 528888,
  ],
};

/**
 * Cards shown inside each studio's page.
 * Every ID was resolved against TMDB (name, part count, catalog size) before
 * being written down, because the table this came from was wrong in places:
 * `127920` is "Broken Cage Studio" (20th Century Studios is `127928`), `2602`
 * is Scream (The Incredibles is `468222`), `119050` is "Grumpy Old Men"
 * (Apes reboot is `173710`), `8711`/`10808` 404 outright, Thor and Captain
 * America were swapped, and every Disney/Pixar collection ID pointed at an
 * object that no longer exists. MGM Television is `2230` (100 films / 108
 * shows) rather than the near-empty `208225`, and Amazon's live entity is
 * `210099` (the older `20580` still exists as "Amazon Studios").
 */
export const SUBCARD_CATEGORIES: BrandCategory[] = [
  // ── Netflix page ──
  {
    id: "netflix-originals",
    name: "Made by Netflix",
    description:
      "Actual Netflix Originals — series off the Netflix network and films Netflix produced.",
    placeholder: "MADE BY NETFLIX",
    logo: "/logos/netflix-original.png",
    logo_inset: "18% 24%",
    source: "tmdb",
    type: "originals",
    tmdb_id: TMDB_ORIGINALS_IDS.network,
    movie_ids: TMDB_ORIGINALS_IDS.movies,
  },
  // ── Disney+ page ──
  companyCard(
    "marvel-studios",
    "Marvel Studios",
    420,
    "Every Marvel Studios production.",
    "/logos/marvel.svg",
    { inset: "20% 28%", color: "#ead9d7" },
  ),
  companyCard(
    "lucasfilm",
    "Lucasfilm",
    1,
    "Lucasfilm, from Star Wars to Indiana Jones.",
    "/logos/lucasfilm.png",
    { inset: "16% 20%", color: "#ead6d7", logoFilter: "brightness(0)" },
  ),
  companyCard(
    "walt-disney-animation",
    "Walt Disney Animation Studios",
    6125,
    "The Disney animation canon.",
    "/logos/walt-disney-pictures.png",
    { inset: "22% 28%", color: "#f4ead8", logoFilter: "brightness(0)" },
  ),
  companyCard("pixar", "Pixar", 3, "Pixar's feature films and series.", "/logos/pixar.png", {
    inset: "18% 20%",
    color: "#bfccd1",
    logoFilter: "brightness(0)",
  }),
  companyCard(
    "walt-disney-pictures",
    "Walt Disney Pictures",
    2,
    "The live-action and animation studio slate.",
    "/logos/walt-disney-pictures.png",
    { inset: "22% 28%", color: "#f0e2c9", logoFilter: "brightness(0)" },
  ),
  companyCard(
    "20th-century-studios",
    "20th Century Studios",
    127928,
    "The modern 20th Century slate.",
    "/logos/20th-century-studios.png",
    { inset: "18% 22%", color: "#e9e0d1", logoFilter: "brightness(0)" },
  ),
  companyCard(
    "studio-ghibli",
    "Studio Ghibli",
    10342,
    "The Studio Ghibli catalog.",
    "/logos/studio-ghibli.png",
    { inset: "4% 6%", color: "#e9e3d2" },
  ),
  companyCard("a24", "A24", 41077, "The A24 catalog.", "/logos/a24.png", {
    inset: "4% 6%",
    color: "#ecd9d8",
  }),
  companyCard(
    "dreamworks",
    "DreamWorks",
    521,
    "The DreamWorks catalog.",
    "/logos/dreamworks.png",
    { inset: "4% 6%", color: "#dce8ed" },
  ),
  companyCard(
    "legendary",
    "Legendary",
    923,
    "The Legendary Entertainment catalog.",
    "/logos/legendary-entertainment.png",
    { inset: "4% 6%", color: "#e8e1d5" },
  ),
  companyCard(
    "blumhouse",
    "Blumhouse",
    3168,
    "The Blumhouse Productions catalog.",
    "/logos/blumhouse-productions.png",
    { inset: "18% 22%", color: "#e9dede" },
  ),
  companyCard("lionsgate", "Lionsgate", 35, "The Lionsgate catalog.", "/logos/lionsgate-studios.png", {
    inset: "4% 6%",
    color: "#eee5d5",
  }),
  companyCard(
    "sony-pictures",
    "Sony Pictures / Columbia Pictures",
    [5, 34],
    "The Sony Pictures and Columbia Pictures catalog.",
    "/logos/columbia-pictures.png",
    { inset: "4% 6%", color: "#dce7ed" },
  ),
  companyCard(
    "illumination",
    "Illumination",
    6704,
    "The Illumination catalog.",
    "/logos/illumination.png",
    { inset: "4% 6%", color: "#eee6d4" },
  ),
  // Disney animation collections
  collectionCard("frozen", "Frozen", 386382),
  collectionCard("the-lion-king", "The Lion King", 94032),
  collectionCard("moana", "Moana", 1241984),
  collectionCard("aladdin", "Aladdin", 86027),
  collectionCard("wreck-it-ralph", "Wreck-It Ralph", 404825),
  collectionCard("the-little-mermaid", "The Little Mermaid", 33085),
  collectionCard("lilo-and-stitch", "Lilo & Stitch", 97461),
  collectionCard("zootopia", "Zootopia", 1084247),
  // Pixar collections
  collectionCard("toy-story", "Toy Story", 10194),
  collectionCard("the-incredibles", "The Incredibles", 468222),
  collectionCard("inside-out", "Inside Out", 1022790),
  collectionCard("monsters-inc", "Monsters, Inc.", 137696),
  collectionCard("finding-nemo", "Finding Nemo / Dory", 137697),
  collectionCard("cars", "Cars", 87118),
  // Marvel collections
  collectionCard("avengers", "The Avengers", 86311),
  collectionCard("iron-man", "Iron Man", 131292),
  collectionCard("captain-america", "Captain America", 131295),
  collectionCard("thor", "Thor", 131296),
  collectionCard("guardians-of-the-galaxy", "Guardians of the Galaxy", 284433),
  collectionCard("spider-man-mcu", "Spider-Man (MCU)", 531241),
  collectionCard("black-panther", "Black Panther", 529892),
  collectionCard("ant-man", "Ant-Man", 422834),
  collectionCard("deadpool", "Deadpool", 448150),
  // Lucasfilm + 20th Century collections
  collectionCard("indiana-jones", "Indiana Jones", 84),
  collectionCard("avatar", "Avatar", 87096),
  collectionCard("planet-of-the-apes", "Planet of the Apes", 173710),
  collectionCard("ice-age", "Ice Age", 8354),
  collectionCard("home-alone", "Home Alone", 9888),
  collectionCard("night-at-the-museum", "Night at the Museum", 85943),
  // ── Peacock page ──
  companyCard(
    "universal-pictures",
    "Universal Pictures",
    33,
    "The Universal Pictures catalog.",
    "/logos/universal-pictures.png",
    { inset: "16% 24%", color: "#e6e2d9", logoFilter: "brightness(0)" },
  ),
  // ── Prime Video page ──
  companyCard(
    "amazon-mgm-studios",
    "Amazon MGM Studios",
    210099,
    "Amazon's own film and series slate.",
    "/logos/amazon-studios.png",
    { inset: "20% 22%", color: "#dfe8e8", logoFilter: "brightness(0)" },
  ),
  companyCard("mgm", "Metro-Goldwyn-Mayer", 21, "The MGM catalog.", "/logos/mgm-plus.svg", {
    inset: "18% 26%",
    color: "#e9e1d1",
    logoFilter: "brightness(0)",
  }),
  companyCard(
    "paramount-pictures",
    "Paramount Studios",
    4,
    "The Paramount Pictures production catalog.",
    "/logos/paramount-studios.svg",
    {
      inset: "12% 18% 28%",
      color: "#ffffff",
    },
  ),
];

/**
 * The cards the Disney+ page leads with: the two universes plus the four labels
 * that produce its catalogue. Deliberately short — the individual film
 * collections used to fill this grid too (Frozen, Toy Story, Avengers, Avatar,
 * …) and it read as a wall rather than a menu.
 *
 * Those collection definitions still exist below as reachable pages (nothing
 * else links to them), so re-adding one here is a single id; the verified IDs
 * are not lost.
 */
const DISNEY_SUBCARDS = [
  "mcu",
  "star-wars",
  "lucasfilm",
  "walt-disney-animation",
  "pixar",
  "20th-century-studios",
];

export const PRODUCTION_CATEGORIES = [
  "paramount-pictures",
  "marvel-studios",
  "lucasfilm",
  "walt-disney-animation",
  "pixar",
  "walt-disney-pictures",
  "20th-century-studios",
  "universal-pictures",
  "amazon-mgm-studios",
  "mgm",
  "studio-ghibli",
  "a24",
  "dreamworks",
  "legendary",
  "blumhouse",
  "lionsgate",
  "sony-pictures",
  "illumination",
]
  .map((id) => SUBCARD_CATEGORIES.find((category) => category.id === id))
  .filter((category): category is BrandCategory => Boolean(category));

const PRIME_SUBCARDS = ["amazon-mgm-studios", "mgm"];

export const STUDIO_CATEGORIES: BrandCategory[] = [
  {
    id: "netflix",
    name: "Netflix",
    description: "Movies and series streaming on Netflix.",
    placeholder: "NETFLIX",
    logo: "/logos/netflix.svg",
    card_color: "#000000",
    source: "tmdb",
    type: "provider",
    watch_provider: WATCH_PROVIDER_IDS.netflix,
    subcards: ["netflix-originals"],
  },
  {
    id: "disney-plus",
    name: "Disney+",
    description: "Movies and series streaming on Disney+.",
    placeholder: "DISNEY+",
    logo: "/logos/disney-plus.svg",
    card_color: "#2450a4",
    source: "tmdb",
    type: "provider",
    watch_provider: WATCH_PROVIDER_IDS["disney-plus"],
    subcards: DISNEY_SUBCARDS,
  },
  {
    id: "hbo-max",
    name: "HBO Max",
    description: "Movies and series streaming on HBO Max.",
    placeholder: "HBO MAX",
    logo: "/logos/hbo-max-white.png",
    card_color: "#000000",
    source: "tmdb",
    type: "provider",
    watch_provider: WATCH_PROVIDER_IDS["hbo-max"],
  },
  {
    id: "prime-video",
    name: "Prime Video",
    description: "Movies and series streaming on Prime Video.",
    placeholder: "PRIME VIDEO",
    logo: "/logos/prime-video.png",
    card_color: "#176b9e",
    source: "tmdb",
    type: "provider",
    watch_provider: WATCH_PROVIDER_IDS["prime-video"],
    subcards: PRIME_SUBCARDS,
  },
  {
    id: "paramount-plus",
    name: "Paramount+",
    description: "Movies and series streaming on Paramount+.",
    placeholder: "PARAMOUNT+",
    logo: "/logos/paramount-plus.svg",
    card_color: "#1765bd",
    source: "tmdb",
    type: "provider",
    watch_provider: WATCH_PROVIDER_IDS["paramount-plus"],
  },
  {
    id: "hulu",
    name: "Hulu",
    description: "Movies and series streaming on Hulu.",
    placeholder: "HULU",
    logo: "/logos/hulu.svg",
    logo_filter: "brightness(0)",
    card_color: "#1ce783",
    source: "tmdb",
    type: "provider",
    watch_provider: WATCH_PROVIDER_IDS.hulu,
  },
  {
    id: "peacock",
    name: "Peacock",
    description: "Movies and series streaming on Peacock.",
    placeholder: "PEACOCK",
    logo: "/logos/peacock.svg",
    card_color: "#000000",
    source: "tmdb",
    type: "provider",
    watch_provider: WATCH_PROVIDER_IDS.peacock,
    subcards: ["universal-pictures"],
  },
  {
    id: "apple-tv",
    name: "Apple TV+",
    description: "Originals streaming on Apple TV+.",
    placeholder: "APPLE TV+",
    logo: "/logos/apple-tv-plus.svg",
    logo_filter: "brightness(0) invert(1)",
    card_color: "#000000",
    source: "tmdb",
    type: "provider",
    watch_provider: WATCH_PROVIDER_IDS["apple-tv"],
  },
  {
    id: "crunchyroll",
    name: "Crunchyroll",
    description: "Anime streaming on Crunchyroll.",
    placeholder: "CRUNCHYROLL",
    logo: "/logos/crunchyroll.svg",
    logo_filter: "brightness(0) invert(1)",
    card_color: "#000000",
    source: "tmdb",
    type: "provider",
    watch_provider: WATCH_PROVIDER_IDS.crunchyroll,
  },
  {
    id: "amc-plus",
    name: "AMC+",
    description: "Movies and series streaming on AMC+.",
    placeholder: "AMC+",
    logo: "/logos/amc-plus.png",
    card_color: "#078b8b",
    source: "tmdb",
    type: "provider",
    watch_provider: WATCH_PROVIDER_IDS["amc-plus"],
    watch_provider_ids: [526, 80],
    network_id: 174,
  },
  {
    id: "tubi",
    name: "Tubi",
    description: "Movies and series streaming on Tubi.",
    placeholder: "TUBI",
    logo: "/logos/tubi.svg",
    logo_filter:
      "brightness(0) saturate(100%) invert(35%) sepia(96%) saturate(3135%) hue-rotate(250deg) brightness(97%) contrast(103%)",
    card_color: "#000000",
    source: "tmdb",
    type: "provider",
    watch_provider: WATCH_PROVIDER_IDS.tubi,
    network_id: 4339,
  },
  {
    id: "roku",
    name: "Roku",
    description: "Movies and series streaming on The Roku Channel.",
    placeholder: "ROKU",
    logo: "/logos/roku.png",
    card_color: "#000000",
    source: "tmdb",
    type: "provider",
    watch_provider: WATCH_PROVIDER_IDS.roku,
    network_id: 3817,
  },
  {
    id: "shudder",
    name: "Shudder",
    description: "Horror movies and series streaming on Shudder.",
    placeholder: "SHUDDER",
    logo: "/logos/shudder.png",
    card_color: "#000000",
    source: "tmdb",
    type: "provider",
    watch_provider: WATCH_PROVIDER_IDS.shudder,
    network_id: 3429,
  },
  {
    id: "starz",
    name: "Starz",
    description: "Movies and series streaming on Starz.",
    placeholder: "STARZ",
    logo: "/logos/starz.svg",
    card_color: "#00bcd4",
    source: "tmdb",
    type: "provider",
    watch_provider: WATCH_PROVIDER_IDS.starz,
    watch_provider_ids: [43, 530],
    network_id: 318,
  },
];

export const NOSTALGIA_CATEGORIES: BrandCategory[] = [
  {
    id: "cartoon-network",
    name: "Cartoon Network",
    description: "Classic Cartoon Network shows.",
    placeholder: "CARTOON NETWORK",
    logo: "/logos/cartoon-network.svg",
    card_color: "#5522aa",
    source: "tmdb",
  },
  {
    id: "boomerang",
    name: "Boomerang",
    description: "Beloved animated classics.",
    placeholder: "BOOMERANG",
    logo: "/logos/boomerang-latin-america.png",
    card_color: "#466b8b",
    source: "tmdb",
  },
  {
    id: "disney-channel",
    name: "Disney Channel",
    description: "Throwback Disney Channel favorites.",
    placeholder: "DISNEY CHANNEL",
    logo: "/logos/disney-channel.svg",
    card_color: "#354b80",
    source: "tmdb",
  },
  {
    id: "fox-kids",
    name: "Fox Kids",
    description: "Saturday morning favorites.",
    placeholder: "FOX KIDS",
    logo: "/logos/fox-kids.svg",
    card_color: "#a95860",
    source: "tmdb",
  },
  {
    id: "toonami",
    name: "Toonami",
    description: "Anime classics and action series.",
    placeholder: "TOONAMI",
    logo: "/logos/toonami.svg",
    card_color: "#0066cc",
    source: "tmdb",
  },
  {
    id: "nickelodeon",
    name: "Nickelodeon",
    description: "Nickelodeon classics.",
    placeholder: "NICKELODEON",
    logo: "/logos/nickelodeon.png",
    card_color: "#ffffff",
    source: "tmdb",
  },
  {
    id: "mbc-3",
    name: "MBC 3",
    description: "MBC 3 favorites for younger viewers.",
    placeholder: "MBC 3",
    logo: "/logos/mbc-3.png",
    card_color: "#477b68",
    source: "tmdb",
  },
  {
    id: "jetix",
    name: "Jetix",
    description: "Jetix action and adventure classics.",
    placeholder: "JETIX",
    logo: "/logos/disney-xd.svg",
    card_color: "#91424d",
    source: "tmdb",
  },
  {
    id: "adult-swim",
    name: "Adult Swim",
    description: "Adult animation and late-night cult favorites.",
    placeholder: "ADULT SWIM",
    logo: "/logos/adult-swim.svg",
    card_color: "#343434",
    logo_inset: "5% 5%",
    source: "tmdb",
  },
  {
    id: "space-toon",
    name: "SpaceToon",
    description: "The dubbed anime and cartoons a generation grew up on.",
    placeholder: "SPACETOON",
    logo: "/logos/space-toon.png",
    card_color: "#4a577f",
    source: "tmdb",
  },
];

/**
 * Franchise sourcing policy — each choice verified against the API, not assumed.
 *
 * TMDB does not model most of these universes as one object, so the source per
 * row is picked deliberately:
 *
 *  - Prefer a single TMDB-native object when it genuinely covers the universe.
 *    The MCU keyword (180547) returns all 37 canon films plus the shorts and
 *    upcoming titles, and the MonsterVerse keyword (380322) covers Godzilla,
 *    Kong and Monarch. Those stay correct as TMDB is updated, so they beat a
 *    hand-kept list. (Keyword 257384 "godzilla" is deliberately NOT used: it
 *    also pulls in "Bambi Meets Godzilla" and other noise.)
 *  - Use collections when the universe is exactly a set of films.
 *  - Use explicit ID lists only where TMDB has nothing whole: Star Wars and
 *    Star Trek each span collections *and* separate shows.
 *  - Anime franchises stay on AniList, which covers them better than TMDB.
 *
 * Every ID below was resolved and confirmed (name, year, poster) before being
 * written down, so the lists are auditable rather than guessed.
 */
/**
 * The DC animated direct-to-video line (2007 → now).
 *
 * Confirmed there is no single TMDB object for it: the only collections that
 * exist are era-split — "DC Animated Movie Universe (New 52)" 1645016,
 * "Superman (DC Universe Animated)" 404770, "Batman (DC Universe Animated)"
 * 421904 — and they each cover a slice. Rather than ship three partial rows,
 * the 50 films are pinned here. Every ID was resolved from the title and
 * confirmed to be Animation (genre 16) with the expected release year and a
 * Warner Bros. Animation/DC credit before being written down, so a generic
 * title like "Injustice" could not silently match something unrelated.
 */
export const DC_ANIMATED_CATEGORY: MediaCategory = {
  id: "dc-animated",
  name: "DC Animated Movies",
  description: "The direct-to-video DC animated films, 2007 to now.",
  placeholder: "DC ANIMATED",
  source: "tmdb",
  card_color: "#4c6b8a",
  type: "curated",
  movie_ids: [
    13640, 14011, 13851, 15359, 17445, 22855, 30061, 40662, 45162, 56590, 65291, 69735, 76589,
    103269, 123025, 142061, 166076, 183011, 217993, 251519, 242643, 297556, 321528, 323027, 366924,
    379291, 382322, 408220, 408647, 408648, 487242, 487670, 539517, 487672, 537056, 537055, 618344,
    618354, 736069, 736073, 736074, 732450, 831405, 887357, 862491, 1003580, 1003581, 1155089,
    1209288, 1209290,
  ],
};

export const MEDIA_CATEGORIES: MediaCategory[] = [
  {
    id: "mcu",
    name: "Marvel Cinematic Universe",
    description: "Heroes, villains, and connected stories.",
    placeholder: "MCU",
    source: "tmdb",
    card_color: "#000000",
    tmdb_id: 180547,
    type: "keyword",
  },
  // Keyword 229266 is the DCEU; TMDB has no broader "DC" object, so the label
  // says DCEU rather than promising a multiverse the row cannot deliver.
  {
    id: "dc",
    name: "DC Extended Universe",
    description: "The DCEU film run and its shows.",
    placeholder: "DC",
    source: "tmdb",
    card_color: "#ffffff",
    tmdb_id: 229266,
    type: "keyword",
  },
  // Collection 10 is the nine saga films; Rogue One and Solo are separate, and
  // every live-action/animated series is its own show.
  {
    id: "star-wars",
    name: "Star Wars",
    description: "A galaxy of movies and series.",
    placeholder: "STAR WARS",
    source: "tmdb",
    card_color: "#000000",
    type: "curated",
    tmdb_ids: [10],
    movie_ids: [330459, 348350],
    series_ids: [
      82856, 83867, 114461, 115036, 92830, 114479, 202879, 4194, 60554, 105971, 114478, 79093,
      203085,
    ],
  },
  // Films live in three separate collections (original cast, Next Generation,
  // Kelvin timeline); the shows are their own IDs.
  {
    id: "star-trek",
    name: "Star Trek",
    description: "Strange new worlds and bold voyages.",
    placeholder: "STAR TREK",
    source: "tmdb",
    card_color: "#000000",
    type: "curated",
    tmdb_ids: [151, 115570, 115575],
    series_ids: [253, 655, 580, 1855, 314, 67198, 85949, 85948, 106393, 103516, 82491],
  },
  {
    id: "dragon-ball",
    name: "Dragon Ball",
    description: "Anime adventures across generations.",
    placeholder: "DRAGON BALL",
    source: "anilist",
    card_color: "#c58d55",
    anilist_search: "Dragon Ball",
  },
  // Three separate series (1963, 2005, 2024) plus the two spin-offs.
  // Collection 119 is the Rings trilogy and 121938 is the Hobbit trilogy.
  {
    id: "middle-earth",
    name: "Middle-earth",
    description: "The Lord of the Rings and beyond.",
    placeholder: "MIDDLE-EARTH",
    source: "tmdb",
    card_color: "#50493e",
    type: "collection",
    tmdb_ids: [119, 121938],
  },
  // Keyword 380322 (monsterverse) covers the films *and* the Monarch/Skull
  // Island shows, where collection 535313 was missing Kong: Skull Island.
  {
    id: "monsterverse",
    name: "Godzilla / King Kong",
    description: "Titans clash in the MonsterVerse.",
    placeholder: "MONSTERVERSE",
    source: "tmdb",
    card_color: "#394c57",
    tmdb_id: 380322,
    type: "keyword",
  },
  // Every show in the universe, pinned by id. This used to be anchored to the
  // 2010 series and filled out with its recommendations, which pulled in shows
  // that merely sit nearby (Z Nation, Andromeda) — the universe is small enough
  // to simply list. Verified ids: TWD 1402, Fear 62286, World Beyond 94305,
  // Daryl Dixon 211684, Dead City 194583, Tales 136248.
  {
    id: "walking-dead",
    name: "The Walking Dead Universe",
    description: "Survival stories from a changed world.",
    placeholder: "THE WALKING DEAD",
    source: "tmdb",
    card_color: "#504a44",
    type: "curated",
    series_ids: [1402, 62286, 94305, 211684, 194583, 136248],
  },
  {
    id: "one-piece",
    name: "One Piece",
    description: "Set sail with the Straw Hat crew.",
    placeholder: "ONE PIECE",
    source: "anilist",
    card_color: "#3f758d",
    anilist_search: "One Piece",
  },
  // Harry Potter (1241) plus the Fantastic Beasts trilogy (435259).
  {
    id: "wizarding-world",
    name: "Wizarding World",
    description: "Magic, mystery, and a world beyond.",
    placeholder: "WIZARDING WORLD",
    source: "tmdb",
    card_color: "#51435f",
    type: "collection",
    tmdb_ids: [1241, 435259],
  },
  // The three collections together equal the curated Alien/Predator crossover
  // list: Alien (4), Predator (6) and the two AVP films, deduped on fetch.
  {
    id: "alien-predator",
    name: "Alien / Predator",
    description: "Sci-fi horror from two iconic universes.",
    placeholder: "ALIEN / PREDATOR",
    source: "tmdb",
    card_color: "#38383b",
    type: "collection",
    tmdb_ids: [8091, 399, 115762],
  },
  DC_ANIMATED_CATEGORY,
];

// Square-ish marks get more inset than the wide wordmarks so every card reads at
// a similar visual weight inside the 16:9 frame.
/**
 * Attach card artwork to a franchise by category id.
 *
 * Looked up by id rather than by array position on purpose: the previous
 * `MEDIA_CATEGORIES[n]` indexing silently attached the wrong logo whenever a
 * category was inserted or removed, which is exactly how Dragon Ball ended up
 * with One Piece's mark. A stale id now surfaces as a missing card instead.
 */
function franchiseCard(
  id: string,
  logo?: string,
  tuning?: { inset?: string; shiftY?: number },
): BrandCategory | null {
  const base = MEDIA_CATEGORIES.find((category) => category.id === id);
  if (!base) {
    console.error(`[WatchWave] Unknown franchise category id: ${id}`);
    return null;
  }
  return {
    ...base,
    ...(logo ? { logo } : {}),
    ...(tuning?.inset ? { logo_inset: tuning.inset } : {}),
    ...(tuning?.shiftY !== undefined ? { logo_shift_y: tuning.shiftY } : {}),
  };
}

export const FRANCHISE_CATEGORIES: BrandCategory[] = [
  franchiseCard("mcu", "/logos/marvel.svg"),
  // DC 2024 flat mark (square like the previous one, so the same tuning).
  franchiseCard("dc", "/logos/dc-2024-flat.svg", { inset: "20% 30%", shiftY: -3 }),
  franchiseCard("star-wars", "/logos/star-wars.svg"),
  franchiseCard("star-trek", "/logos/emblem-star-trek.png", { inset: "16% 30%", shiftY: -5 }),
  // Wide wordmark, so it uses the default inset (source: the Dragon Ball anime
  // logo on French Wikipedia, imported as SVG so it stays crisp at card size).
  franchiseCard("dragon-ball", "/logos/dragon-ball.svg"),
  franchiseCard("middle-earth", "/logos/lord-of-the-rings.png"),
  franchiseCard("monsterverse", "/logos/godzilla.png"),
  franchiseCard("walking-dead", "/logos/the-walking-dead.png"),
  franchiseCard("one-piece", "/logos/one-piece-skull.svg", { inset: "20% 32%", shiftY: -2 }),
  franchiseCard("wizarding-world", "/logos/harry-potter-tv.png"),
  // Alien wordmark: the SVG shipped with an opaque black backdrop that rendered
  // as a black tile on the card, so that background path was removed (the art
  // itself is vector, and now sits transparent like its neighbours).
  franchiseCard("alien-predator", "/logos/aliens.svg"),
  // DC animated line: no artwork yet, so it renders the text-label card.
  franchiseCard("dc-animated"),
].filter((category): category is BrandCategory => Boolean(category));

export const CATEGORY_CATALOG: MediaCategory[] = [
  ...STUDIO_CATEGORIES,
  ...NOSTALGIA_CATEGORIES,
  ...FRANCHISE_CATEGORIES,
  // Sub-cards are pages in their own right (a studio page links to them), so
  // each one has to be resolvable by id here.
  ...SUBCARD_CATEGORIES,
];

/**
 * Whether this category can page on its own terms.
 *
 * TMDB discover (provider/company/keyword/network shelves, AniList search) pages
 * natively, so more scrolling returns more of the *same* source. The curated
 * universes and collections cannot: TMDB has no endpoint that pages a list of
 * IDs, and the old recommendation-based fallback leaked titles from outside the
 * universe. Those pages therefore end at the canon, and the infinite-scroll
 * sentinel is not attached at all.
 */
export function categoryCanPaginate(category: MediaCategory): boolean {
  if (category.type === "collection" || category.type === "curated") return false;
  if (category.id in NOSTALGIA_ROSTERS) return false;
  // Originals shelves mix one fixed film list with a natively pageable TV
  // discover shelf, so the row keeps growing.
  if (category.type === "originals") return true;
  return true;
}

/** Cards to show inside `category`'s page, resolved from its `subcards` ids. */
export function subcardsFor(category: BrandCategory): BrandCategory[] {
  if (!category.subcards?.length) return [];
  return category.subcards
    .map((id) => CATEGORY_CATALOG.find((entry) => entry.id === id))
    .filter((entry): entry is BrandCategory => Boolean(entry));
}

const TMDB_PROXY = "/api/public/tmdb";

function mapTmdb(raw: any, type: "movie" | "tv"): MediaItem {
  return {
    id: raw.id,
    type,
    title: raw.title || raw.name || "Untitled",
    overview: raw.overview || "",
    poster:
      POSTER_OVERRIDES[raw.id] ||
      (raw.poster_path ? `https://image.tmdb.org/t/p/w500${raw.poster_path}` : ""),
    backdrop:
      POSTER_OVERRIDES[raw.id] ||
      (raw.backdrop_path ? `https://image.tmdb.org/t/p/w780${raw.backdrop_path}` : ""),
    year: (raw.release_date || raw.first_air_date || "").slice(0, 4),
    releaseDate: raw.release_date || raw.first_air_date || undefined,
    rating: raw.vote_average,
    genre_ids: raw.genre_ids,
    popularity: raw.popularity,
  };
}

async function fetchTmdb(path: string, params: Record<string, string>): Promise<any> {
  const query = new URLSearchParams({ ...params, language: "en-US" });
  const response = await fetch(`${TMDB_PROXY}${path}?${query}`);
  if (!response.ok) throw new Error(`TMDB request failed: ${response.status}`);
  return response.json();
}

export async function fetchCategoryShows(categoryKey: string, page = 1): Promise<MediaItem[]> {
  const useRoster = categoryKey !== "adult-swim" && categoryKey !== "jetix";
  const roster = useRoster ? NOSTALGIA_ROSTERS[categoryKey] : undefined;
  if (roster) {
    if (page > 1) return [];
    const results = (await Promise.all(
      roster.map(async (entry) => {
        const [title, year] = typeof entry === "string" ? [entry, undefined] : entry;
        const data = await fetchTmdb("/search/tv", {
          query: title,
          page: "1",
          include_adult: "false",
        });
        const candidates: any[] = data.results || [];
        const nameMatches = candidates.filter(
          (item) => item.name?.toLowerCase() === title.toLowerCase(),
        );
        const matchesYear = (item: any) =>
          year !== undefined && (item.first_air_date || "").startsWith(String(year));
        const show =
          nameMatches.find(matchesYear) ||
          (year !== undefined ? candidates.find(matchesYear) : undefined) ||
          nameMatches[0] ||
          candidates[0];
        if (!show) return null;
        return {
          id: show.id,
          type: "tv" as const,
          title: show.name || title,
          overview: show.overview || "",
          poster:
            POSTER_OVERRIDES[show.id] ||
            (show.poster_path ? `https://image.tmdb.org/t/p/w500${show.poster_path}` : ""),
          backdrop:
            POSTER_OVERRIDES[show.id] ||
            (show.backdrop_path ? `https://image.tmdb.org/t/p/w1280${show.backdrop_path}` : ""),
          rating: typeof show.vote_average === "number" ? show.vote_average : undefined,
          year: show.first_air_date ? show.first_air_date.split("-")[0] : undefined,
          releaseDate: show.first_air_date || undefined,
          genre_ids: show.genre_ids,
          popularity: show.popularity,
          source: "tmdb" as const,
        } satisfies MediaItem;
      }),
    )) as (MediaItem | null)[];
    return results.filter((item): item is MediaItem => Boolean(item));
  }

  const resolvedKey = categoryKey;
  const config = TMDB_NETWORK_IDS[resolvedKey];
  if (!config) {
    console.warn(`[WatchWave] No TMDB mapping found for category: ${categoryKey}`);
    return [];
  }

  const paramKey = config.type === "network" ? "with_networks" : "with_companies";
  try {
    const filters: Record<string, string> =
      resolvedKey === "toonami" ? { with_keywords: "210022" } : { [paramKey]: String(config.id) };
    const data = await fetchTmdb("/discover/tv", {
      ...filters,
      sort_by: "popularity.desc",
      page: String(page),
      include_null_first_air_dates: "false",
    });
    let results = data.results || [];

    if (resolvedKey === "toonami" && results.length === 0) {
      const fallback = await fetchTmdb("/discover/tv", {
        with_networks: String(config.id),
        sort_by: "popularity.desc",
        page: String(page),
        include_null_first_air_dates: "false",
      });
      results = fallback.results || [];
    }

    return results.map((show: any) => mapTmdb(show, "tv"));
  } catch (error) {
    console.error(`[WatchWave] Fetch exception for ${categoryKey}:`, error);
    return [];
  }
}

/**
 * One catalog page for a streaming provider.
 *
 * `with_watch_monetization_types=flatrate` is the load-bearing part: without it
 * discover also returns titles that are merely rentable/purchasable on the
 * service's store, which reads as broken on a "watch it here" shelf.
 */
async function fetchProviderRow(
  providerIds: string,
  mediaType: "movie" | "tv",
  page: number,
  region = WATCH_REGION,
): Promise<MediaItem[]> {
  const data = await fetchTmdb(`/discover/${mediaType}`, {
    with_watch_providers: providerIds,
    watch_region: region,
    with_watch_monetization_types: "flatrate",
    sort_by: "popularity.desc",
    page: String(page),
  });
  return (data.results || []).map((item: any) => mapTmdb(item, mediaType));
}

/** Run `worker` over `items` with a small concurrency cap so a fifteen-title
 * universe doesn't fire fifteen parallel requests through the proxy at once. */
async function mapLimit<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (cursor < items.length) {
        const index = cursor++;
        results[index] = await worker(items[index]);
      }
    }),
  );
  return results;
}

/**
 * Franchises assembled from several TMDB objects (Star Wars, Star Trek, the DC
 * animated line).
 *
 * Movies arrive from collections where one exists (Star Wars' nine saga films,
 * Star Trek's three film runs) and from explicit IDs where they don't (Rogue
 * One, Solo), plus an explicit show list. Sources overlap in places — the AVP
 * films sit in both the Alien and Predator universes — so the merge dedupes and
 * orders the row chronologically, and hides any entry with no poster art.
 *
 * The canon is one unpaged shot and the row deliberately STOPS there. TMDB has
 * no endpoint that pages through a list of IDs, so this used to fall back to the
 * anchor title's recommendations for page 2+ — which quietly filled the row with
 * titles from outside the universe (Avatar under Star Wars, A Quiet Place under
 * Alien). Showing the whole universe and nothing else matters more than an
 * endless scroll, so `page > 1` is now empty by design.
 */
async function fetchMergedSources(category: MediaCategory, page: number): Promise<MediaItem[]> {
  if (page > 1) return [];

  const collectionIds = category.tmdb_ids ?? [];
  const movieIds = category.movie_ids ?? [];
  const seriesIds = category.series_ids ?? [];

  const [collections, movies, shows] = await Promise.all([
    mapLimit(collectionIds, 4, (id) => fetchTmdb(`/collection/${id}`, {}).catch(() => null)),
    mapLimit(movieIds, 6, (id) => fetchTmdb(`/movie/${id}`, {}).catch(() => null)),
    mapLimit(seriesIds, 6, (id) => fetchTmdb(`/tv/${id}`, {}).catch(() => null)),
  ]);

  const items: MediaItem[] = [];
  for (const collection of collections) {
    for (const part of collection?.parts ?? []) items.push(mapTmdb(part, "movie"));
  }
  for (const movie of movies) if (movie?.id) items.push(mapTmdb(movie, "movie"));
  for (const show of shows) if (show?.id) items.push(mapTmdb(show, "tv"));

  const seen = new Set<string>();
  return items
    .filter((item) => {
      const key = `${item.type}-${item.id}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return Boolean(item.poster);
    })
    .sort((a, b) => (a.releaseDate || "").localeCompare(b.releaseDate || ""));
}

/** Drop type+id duplicates across two merged sources (originals TV + films). */
function dedupeItems(items: MediaItem[]): MediaItem[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = `${item.type}-${item.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

async function fetchProviderMedia(category: MediaCategory, page = 1): Promise<MediaItem[]> {
  const providerIds = category.watch_provider_ids?.length
    ? category.watch_provider_ids
    : category.watch_provider !== undefined
      ? [category.watch_provider]
      : [];
  const providerFilter = providerIds.join("|");
  const [movies, shows, networkShows] = await Promise.all([
    providerIds.length ? fetchProviderRow(providerFilter, "movie", page) : Promise.resolve([]),
    providerIds.length ? fetchProviderRow(providerFilter, "tv", page) : Promise.resolve([]),
    category.network_id
      ? fetchCategoryShowsByNetwork(category.network_id, page)
      : Promise.resolve([]),
  ]);
  return dedupeItems([...movies, ...shows, ...networkShows]);
}

async function fetchCategoryShowsByNetwork(networkId: number, page: number): Promise<MediaItem[]> {
  const data = await fetchTmdb("/discover/tv", {
    with_networks: String(networkId),
    sort_by: "popularity.desc",
    page: String(page),
    include_null_first_air_dates: "false",
  });
  return (data.results || []).map((item: any) => mapTmdb(item, "tv"));
}

/**
 * Anime franchise search via TMDB. Both endpoints are searched and merged,
 * keeping only real anime (genre 16 + Japanese original) so live-action
 * adaptations of the same name never leak in.
 */
async function fetchAnimeSearch(search: string, page: number): Promise<MediaItem[]> {
  const [tv, movie] = await Promise.all([
    fetchTmdb("/search/tv", { query: search, page: String(page), include_adult: "false" }),
    fetchTmdb("/search/movie", { query: search, page: String(page), include_adult: "false" }),
  ]);
  const isAnime = (raw: any) =>
    (raw.genre_ids || []).includes(16) && raw.original_language === "ja";
  const items = [
    ...(tv.results || []).filter(isAnime).map((item: any) => mapTmdb(item, "tv")),
    ...(movie.results || []).filter(isAnime).map((item: any) => mapTmdb(item, "movie")),
  ];
  return items
    .map((item) => ({ ...item, isAnime: true }))
    .sort((a, b) => (b.popularity || 0) - (a.popularity || 0));
}

export async function fetchCategoryMedia(category: MediaCategory, page = 1): Promise<MediaItem[]> {
  if (
    category.type === "provider" &&
    (category.watch_provider || category.watch_provider_ids?.length)
  ) {
    return fetchProviderMedia(category, page);
  }
  if (category.id in NOSTALGIA_ROSTERS || category.id in TMDB_NETWORK_IDS) {
    return fetchCategoryShows(category.id, page);
  }
  if (category.source === "anilist") {
    return fetchAnimeSearch(
      category.anilist_studio || category.anilist_search || category.name,
      page,
    );
  }

  if (category.type === "originals") {
    // TV pages natively off the network; the film canon is a one-shot list.
    const tvData = await fetchTmdb("/discover/tv", {
      with_networks: String(category.tmdb_id),
      sort_by: "popularity.desc",
      page: String(page),
      include_null_first_air_dates: "false",
    });
    const shows = (tvData.results || []).map((item: any) => mapTmdb(item, "tv"));
    if (page > 1) return shows;
    const movies = await mapLimit(category.movie_ids ?? [], 6, (id) =>
      fetchTmdb(`/movie/${id}`, {}).catch(() => null),
    );
    const movieItems = movies.filter((movie) => movie?.id).map((movie) => mapTmdb(movie, "movie"));
    return dedupeItems([...movieItems, ...shows]);
  }

  if (category.type === "collection" || category.type === "curated") {
    return fetchMergedSources(category, page);
  }

  if ((!category.tmdb_id && !category.tmdb_ids?.length) || !category.type) return [];

  const fetchType = async (type: "movie" | "tv") => {
    const ids = category.tmdb_ids?.length ? category.tmdb_ids.join("|") : String(category.tmdb_id);
    const filter: Record<string, string> =
      category.type === "company"
        ? { with_companies: ids }
        : category.type === "network"
          ? { with_networks: ids }
          : { with_keywords: ids };
    const data = await fetchTmdb(`/discover/${type}`, {
      ...filter,
      sort_by: "popularity.desc",
      page: String(page),
    });
    return (data.results || []).map((item: any) => mapTmdb(item, type));
  };

  const [movies, shows] = await Promise.all([fetchType("movie"), fetchType("tv")]);
  return [...movies, ...shows];
}
