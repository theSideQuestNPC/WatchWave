const DICEBEAR_BASE = "https://api.dicebear.com";

export function thumbsAvatarUrl(seed: string): string {
  const url = new URL(`${DICEBEAR_BASE}/10.x/thumbs/svg`);
  url.searchParams.set("seed", seed);
  url.searchParams.set("backgroundType", "gradientLinear");
  url.searchParams.set("animationVariant", "fastest");
  url.searchParams.set("animationProbability", "100");
  return url.toString();
}

export function animateThumbsAvatarUrl(value: string): string {
  try {
    const url = new URL(value);
    if (url.hostname !== "api.dicebear.com" || !/\/thumbs\/svg$/.test(url.pathname)) return value;
    url.pathname = url.pathname.replace(/^\/\d+\.x\//, "/10.x/");
    url.searchParams.set("animationVariant", "fastest");
    url.searchParams.set("animationProbability", "100");
    return url.toString();
  } catch {
    return value;
  }
}

const ADVENTURER_SEEDS = ["Felix", "Aneka", "Milo", "Luna", "Zara", "Orion", "Nova", "Kai"];

export const EXTRA_PROFILE_AVATARS = ADVENTURER_SEEDS.map((seed) => ({
  name: `Adventurer ${seed}`,
  url: `https://api.dicebear.com/10.x/adventurer-neutral/svg?seed=${encodeURIComponent(seed)}&glassesProbability=0`,
}));
