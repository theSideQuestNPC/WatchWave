// =============================================================
// releaseLanguages.ts — the languages a release file name advertises.
//
// 4khdhub, hdhub4u and vidrift list files by their real name, e.g.
//   "Kalki.2898.AD.2024.1080p.NF.WEB-DL.Hindi.Telugu.DDP5.1.H.264-ESub.mkv"
// so the audio tracks and the subtitle tags are part of the name itself.
// Parsing it here keeps every source consistent and lets the download list say
// "Hindi + Telugu" instead of making the user decode the file name.
// =============================================================

export type ReleaseLanguages = {
  /** Spoken languages, in the order they appear in the name. */
  audio: string[];
  /** Subtitle languages the name advertises ("ESub" → English, "Multi" → Multi). */
  subtitles: string[];
};

/** Full names plus the abbreviations release groups actually use. */
const LANGUAGE_BY_TOKEN: Record<string, string> = {
  hindi: "Hindi",
  hin: "Hindi",
  english: "English",
  eng: "English",
  tamil: "Tamil",
  tam: "Tamil",
  telugu: "Telugu",
  tel: "Telugu",
  malayalam: "Malayalam",
  kannada: "Kannada",
  kan: "Kannada",
  bengali: "Bengali",
  bangla: "Bengali",
  beng: "Bengali",
  marathi: "Marathi",
  mar: "Marathi",
  punjabi: "Punjabi",
  panjabi: "Punjabi",
  gujarati: "Gujarati",
  guj: "Gujarati",
  urdu: "Urdu",
  udru: "Urdu",
  odia: "Odia",
  oriya: "Odia",
  assamese: "Assamese",
  nepali: "Nepali",
  sinhala: "Sinhala",
  arabic: "Arabic",
  ara: "Arabic",
  japanese: "Japanese",
  jap: "Japanese",
  jpn: "Japanese",
  korean: "Korean",
  kor: "Korean",
  chinese: "Chinese",
  chi: "Chinese",
  mandarin: "Chinese",
  cantonese: "Cantonese",
  russian: "Russian",
  rus: "Russian",
  spanish: "Spanish",
  spa: "Spanish",
  esp: "Spanish",
  french: "French",
  fre: "French",
  fra: "French",
  german: "German",
  ger: "German",
  deu: "German",
  italian: "Italian",
  ita: "Italian",
  portuguese: "Portuguese",
  por: "Portuguese",
  turkish: "Turkish",
  tur: "Turkish",
  thai: "Thai",
  indonesian: "Indonesian",
  indo: "Indonesian",
  vietnamese: "Vietnamese",
  viet: "Vietnamese",
  dutch: "Dutch",
  polish: "Polish",
  tagalog: "Tagalog",
  filipino: "Filipino",
  persian: "Persian",
  farsi: "Persian",
  hebrew: "Hebrew",
  greek: "Greek",
  swedish: "Swedish",
  norwegian: "Norwegian",
  danish: "Danish",
  finnish: "Finnish",
  czech: "Czech",
  hungarian: "Hungarian",
  romanian: "Romanian",
  ukrainian: "Ukrainian",
  malay: "Malay",
};

/** Words that turn a neighbouring language into a subtitle track. */
const SUBTITLE_TOKENS = new Set([
  "sub",
  "subs",
  "subbed",
  "subtitle",
  "subtitles",
  "mmsub",
  "softsub",
  "softsubs",
  "hardsub",
  "hardsubs",
]);

// "Hindi.ESub" means Hindi audio with English subtitles, so an ESub tag must
// never turn the language in front of it into a subtitle track.
const ENGLISH_SUBTITLE_TOKENS = new Set(["esub", "esubs", "esubed"]);

const DUAL_AUDIO = /\bdual[\s._-]?audio\b/;
const MULTI_AUDIO = /\bmulti[\s._-]?audio\b/;

function pushUnique(list: string[], value: string, limit: number) {
  if (list.length >= limit || list.includes(value)) return;
  list.push(value);
}

/**
 * Read the audio tracks and subtitle languages out of any of the strings a
 * source gives us (file name, page label, quality, title). Unknown languages
 * are ignored rather than guessed.
 */
export function parseReleaseLanguages(
  ...sources: Array<string | undefined | null>
): ReleaseLanguages {
  const audio: string[] = [];
  const subtitles: string[] = [];

  const text = sources
    .filter((source): source is string => typeof source === "string" && source.length > 0)
    .join(" ")
    .toLowerCase();
  if (!text) return { audio, subtitles };

  const words = text.split(/[^a-z\u00c0-\u024f]+/).filter(Boolean);

  for (let index = 0; index < words.length; index++) {
    const word = words[index];
    const next = words[index + 1];
    const previous = words[index - 1];

    const language = LANGUAGE_BY_TOKEN[word];
    if (language) {
      if (SUBTITLE_TOKENS.has(next) || SUBTITLE_TOKENS.has(previous)) {
        pushUnique(subtitles, language, 3);
      } else {
        pushUnique(audio, language, 4);
      }
      continue;
    }

    // "ESub" / "ESubs" is the tag Indian release groups use for English subs.
    if (ENGLISH_SUBTITLE_TOKENS.has(word)) {
      pushUnique(subtitles, "English", 3);
      continue;
    }

    if (word === "multi" && next && SUBTITLE_TOKENS.has(next)) {
      pushUnique(subtitles, "Multi", 3);
    }
  }

  // A name that only says "Dual Audio" / "Multi Audio" still tells the user
  // something, so keep that instead of showing nothing.
  if (audio.length === 0) {
    if (DUAL_AUDIO.test(text)) audio.push("Dual Audio");
    else if (MULTI_AUDIO.test(text)) audio.push("Multi Audio");
  }

  return { audio, subtitles };
}

/** "Hindi + English" — the short form the download list shows. */
export function formatAudioLanguages(audio: string[]): string {
  return audio.join(" + ");
}
