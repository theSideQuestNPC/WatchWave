const id = "[1-9]\\d*";

const ALLOWED_PATHS = [
  /^\/trending\/all\/(day|week)$/,
  /^\/discover\/(movie|tv)$/,
  /^\/(movie|tv)\/(popular|top_rated|now_playing|upcoming|on_the_air)$/,
  /^\/search\/(multi|tv|movie|keyword)$/,
  /^\/genre\/(movie|tv)\/list$/,
  new RegExp(`^\\/(movie|tv)\\/${id}$`),
  new RegExp(
    `^\\/(movie|tv)\\/${id}\\/(images|videos|external_ids|recommendations|similar|release_dates|content_ratings)$`,
  ),
  new RegExp(`^\\/tv\\/${id}\\/season\\/${id}$`),
  new RegExp(`^\\/collection\\/${id}$`),
];

const ALLOWED_PARAMS = new Set([
  "language",
  "page",
  "append_to_response",
  "include_image_language",
  "query",
  "include_adult",
  "sort_by",
  "with_status",
  "with_genres",
  "without_genres",
  "with_original_language",
  "air_date.gte",
  "air_date.lte",
  "certification_country",
  "certification.lte",
  "vote_count.gte",
  "vote_average.gte",
  "vote_average.lte",
  "with_runtime.lte",
  "primary_release_date.gte",
  "primary_release_date.lte",
  "first_air_date.gte",
  "first_air_date.lte",
  "with_companies",
  "with_networks",
  "with_keywords",
  "without_keywords",
  "include_null_first_air_dates",
  "with_watch_providers",
  "watch_region",
  "with_watch_monetization_types",
  "include_video_language",
]);

const ALLOWED_APPEND_FIELDS = new Set([
  "videos",
  "credits",
  "recommendations",
  "similar",
  "images",
  "external_ids",
  "release_dates",
  "content_ratings",
]);

export function isAllowedTmdbPath(path: string): boolean {
  return ALLOWED_PATHS.some((pattern) => pattern.test(path));
}

export function areAllowedTmdbParams(params: URLSearchParams): boolean {
  let count = 0;
  for (const [key, value] of params) {
    count += 1;
    if (count > 24 || !ALLOWED_PARAMS.has(key) || value.length > 200) return false;
    if (key === "page" && (!/^[1-9]\d*$/.test(value) || Number(value) > 500)) return false;
    if (key === "include_video_language") {
      const parts = value.split(",").map((v) => v.trim());
      if (parts.some((p) => p !== "en" && p !== "null" && p !== "ja")) return false;
      if (parts.length > 3) return false;
    }
    if (key === "include_adult" && value !== "true" && value !== "false") return false;
    if (key === "watch_region" && !/^[A-Z]{2}$/.test(value)) return false;
    if (
      key === "append_to_response" &&
      value.split(",").some((field) => !ALLOWED_APPEND_FIELDS.has(field))
    ) {
      return false;
    }
  }
  return true;
}
