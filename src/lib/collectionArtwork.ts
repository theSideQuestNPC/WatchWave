import { api, img, type MediaItem } from "@/lib/api";

type ArtworkImages = {
  posters?: { iso_639_1: string | null; file_path: string }[];
  backdrops?: { iso_639_1: string | null; file_path: string }[];
};

const imageRequests = new Map<string, Promise<ArtworkImages>>();

function getEnglishImages(type: "movie" | "tv", id: number): Promise<ArtworkImages> {
  const key = `${type}:${id}`;
  let request = imageRequests.get(key);
  if (!request) {
    request = api.images(type, id) as Promise<ArtworkImages>;
    imageRequests.set(key, request);
    request.catch(() => imageRequests.delete(key));
  }
  return request;
}

export async function getEnglishCollectionBackdrop(
  type: MediaItem["type"],
  id: number,
): Promise<string | null> {
  if (type === "anime") return null;
  const images = await getEnglishImages(type, id);
  const englishBackdrop = images.backdrops?.find(
    (image) => image.iso_639_1 === "en" && image.file_path,
  )?.file_path;
  return englishBackdrop ? img(englishBackdrop, "w780") : null;
}

export async function withEnglishCollectionArtwork(item: MediaItem): Promise<MediaItem> {
  if (item.type === "anime") return item;

  try {
    const images = await getEnglishImages(item.type, item.id);
    const englishPoster = images?.posters?.find(
      (image) => image.iso_639_1 === "en" && image.file_path,
    )?.file_path;
    const englishBackdrop = images?.backdrops?.find(
      (image) => image.iso_639_1 === "en" && image.file_path,
    )?.file_path;

    return {
      ...item,
      poster: englishPoster ? img(englishPoster, "w500") : item.poster,
      backdrop: englishBackdrop ? img(englishBackdrop, "w780") : item.backdrop,
    };
  } catch (error) {
    console.warn("[collections] Couldn't load English artwork; using search artwork", error);
    return item;
  }
}
