// Account-wide export/import ("Your data" in Settings → Account).
// The cloud is the source of truth for profiles, lists, progress and title
// states; device-only settings ride along from localStorage. PINs, sign-in
// details and connected-service tokens are never written to the file.
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { MAX_PROFILES } from "./profileDb";

export const EXPORT_KIND = "watchwave-export";
export const EXPORT_VERSION = 1;
const ACCOUNT_TOKEN = "{account}";
const MAX_SETTING_CHARS = 200_000;
const MAX_FILE_CHARS = 25 * 1024 * 1024;
const MAX_ROWS = 100_000;

export type ImportMode = "merge" | "replace";

export interface ExportProfile {
  id: string;
  name: string;
  avatar: string;
  kids: boolean;
  createdAt: number;
}
export interface ExportListItem {
  profileId: string;
  list: string;
  docId: string;
  data: unknown;
}
export interface ExportTitleState {
  profileId: string;
  docId: string;
  data: unknown;
}
export interface WatchWaveExport {
  kind: typeof EXPORT_KIND;
  version: number;
  exportedAt: string;
  profiles: ExportProfile[];
  listItems: ExportListItem[];
  titleStates: ExportTitleState[];
  settings: Record<string, string>;
}

const LISTS = new Set(["list", "continue", "history", "liked", "progress", "collections"]);
const GLOBAL_SETTINGS = new Set([
  "pf_display_mode", "pf_navigation_style", "pf_card_style",
  "pf_home_row_preferences", "pf_experimental_features", "ww_discord_presence_v1",
]);
const PROFILE_SETTING = /^\{account\}_p_[A-Za-z0-9_-]+_spoilers$/;
const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const SENSITIVE = /(token|auth|session|password|recovery|secret|pin|cache|alive|sb-)/i;
const PRIVATE_FIELD = /^(?:user_?id|email|pin(?:_?hash|_?salt)?|password|access_?token|refresh_?token|auth|session|secret|api_?key)$/i;

function allowedSetting(key: string): boolean {
  return GLOBAL_SETTINGS.has(key) || key === "ww_onboarding_genres_{account}" || PROFILE_SETTING.test(key);
}

/** Strip private fields and prototype keys, including in nested backup data. */
function cleanData(value: unknown, depth = 0): Json {
  if (depth > 40) throw new Error("That backup contains data nested too deeply.");
  if (Array.isArray(value)) return value.map((item) => cleanData(item, depth + 1));
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (!isObj(value)) return null;
  return Object.fromEntries(Object.entries(value)
    .filter(([key]) => !UNSAFE_KEYS.has(key) && !PRIVATE_FIELD.test(key))
    .map(([key, item]) => [key, cleanData(item, depth + 1)]));
}

/** Pick device settings worth carrying over, rewriting this account's
 *  namespace so the file can be imported into another account. */
export function collectSettings(
  entries: Array<[string, string]>,
  uid: string,
): Record<string, string> {
  const own = `pf_u_${uid}`;
  const out: Record<string, string> = {};
  for (const [k, v] of entries) {
    if (!/^(pf_|ww_)/.test(k) || SENSITIVE.test(k) || v.length > MAX_SETTING_CHARS) continue;
    const key = k.startsWith(`${own}_`) ? ACCOUNT_TOKEN + k.slice(own.length)
      : k === `ww_onboarding_genres_${uid}` ? "ww_onboarding_genres_{account}" : k;
    if (allowedSetting(key)) out[key] = v;
  }
  return out;
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown, max = 200) => (typeof v === "string" && v.length <= max ? v : null);

/** Validate an uploaded file. Throws a readable message for anything else. */
export function parseExportFile(text: string): WatchWaveExport {
  if (text.length > MAX_FILE_CHARS) throw new Error("That file is too large to import.");
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("That file isn't a WatchWave export.");
  }
  if (!isObj(raw) || raw.kind !== EXPORT_KIND) throw new Error("That file isn't a WatchWave export.");
  if (raw.version !== EXPORT_VERSION) {
    throw new Error("This export came from a newer WatchWave. Update the app and try again.");
  }
  const profiles: ExportProfile[] = [];
  const seenIds = new Set<string>();
  if (!Array.isArray(raw.profiles) || !Array.isArray(raw.listItems) || !Array.isArray(raw.titleStates)) {
    throw new Error("This export is missing its data arrays.");
  }
  if (raw.profiles.length > MAX_PROFILES || raw.listItems.length + raw.titleStates.length > MAX_ROWS) {
    throw new Error("That backup contains too many profiles or titles.");
  }
  for (const p of Array.isArray(raw.profiles) ? raw.profiles : []) {
    if (!isObj(p)) continue;
    const id = str(p.id, 80);
    const name = str(p.name, 60)?.trim();
    if (!id || !name || !/^[A-Za-z0-9_-]+$/.test(id) || UNSAFE_KEYS.has(id) || seenIds.has(id)) {
      throw new Error("That backup contains an invalid or duplicate profile.");
    }
    seenIds.add(id);
    profiles.push({
      id,
      name,
      avatar: str(p.avatar, 2000) ?? "",
      kids: p.kids === true,
      createdAt: typeof p.createdAt === "number" && Number.isSafeInteger(p.createdAt) && p.createdAt >= 0 ? p.createdAt : Date.now(),
    });
  }
  if (!profiles.length) throw new Error("This export doesn't contain any profiles.");
  const ids = new Set(profiles.map((p) => p.id));
  const listItems: ExportListItem[] = [];
  for (const r of Array.isArray(raw.listItems) ? raw.listItems : []) {
    if (!isObj(r)) continue;
    const profileId = str(r.profileId, 80);
    const list = str(r.list, 20);
    const docId = str(r.docId, 200);
    if (!profileId || !ids.has(profileId) || !list || !LISTS.has(list) || !docId) continue;
    if (!isObj(r.data)) continue;
    listItems.push({ profileId, list, docId, data: cleanData(r.data) });
  }
  const titleStates: ExportTitleState[] = [];
  for (const r of Array.isArray(raw.titleStates) ? raw.titleStates : []) {
    if (!isObj(r)) continue;
    const profileId = str(r.profileId, 80);
    const docId = str(r.docId, 200);
    if (!profileId || !ids.has(profileId) || !docId || !isObj(r.data)) continue;
    titleStates.push({ profileId, docId, data: cleanData(r.data) });
  }
  const settings: Record<string, string> = {};
  if (isObj(raw.settings)) {
    for (const [k, v] of Object.entries(raw.settings)) {
      if (typeof v !== "string" || v.length > MAX_SETTING_CHARS || SENSITIVE.test(k)) continue;
      if (k.startsWith("pf_u_") || k.startsWith("pf_guest")) continue;
      if (allowedSetting(k)) settings[k] = v;
    }
  }
  return {
    kind: EXPORT_KIND,
    version: raw.version,
    exportedAt: str(raw.exportedAt, 64) ?? "",
    profiles,
    listItems,
    titleStates,
    settings,
  };
}

export interface ImportPlan {
  /** file profile id → account profile id */
  map: Record<string, string>;
  create: ExportProfile[];
  skipped: string[];
  listItems: ExportListItem[];
  titleStates: ExportTitleState[];
}

/** Match file profiles to the account's profiles by id, then by name, and
 *  create the rest while there's room. Rows of skipped profiles are dropped. */
export function planImport(
  file: WatchWaveExport,
  existing: Array<{ id: string; name: string }>,
  maxProfiles = MAX_PROFILES,
): ImportPlan {
  const map: Record<string, string> = Object.create(null);
  const create: ExportProfile[] = [];
  const skipped: string[] = [];
  const byName = new Map(existing.map((p) => [p.name.trim().toLowerCase(), p.id]));
  const taken = new Set(existing.map((p) => p.id));
  let count = existing.length;
  for (const p of file.profiles) {
    if (UNSAFE_KEYS.has(p.id)) throw new Error("Invalid profile id.");
    if (taken.has(p.id)) {
      map[p.id] = p.id;
      continue;
    }
    const sameName = byName.get(p.name.toLowerCase());
    if (sameName) {
      map[p.id] = sameName;
      continue;
    }
    if (count >= maxProfiles) {
      skipped.push(p.name);
      continue;
    }
    count += 1;
    taken.add(p.id);
    byName.set(p.name.trim().toLowerCase(), p.id);
    create.push(p);
    map[p.id] = p.id;
  }
  const remap = <T extends { profileId: string }>(rows: T[]): T[] =>
    rows.flatMap((r) => {
      const profileId = map[r.profileId];
      return profileId ? [{ ...r, profileId }] : [];
    });
  return {
    map,
    create,
    skipped,
    listItems: remap(file.listItems),
    titleStates: remap(file.titleStates),
  };
}

async function pageAll<T>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await fetchPage(from, from + 999);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}

async function requireAccount(uid: string): Promise<void> {
  const { data, error } = await supabase.auth.getUser();
  if (error || !uid || data.user?.id !== uid) throw new Error("Sign in to this account again before transferring data.");
}

export async function buildExport(uid: string): Promise<WatchWaveExport> {
  await requireAccount(uid);
  const [profiles, listRows, titleRows] = await Promise.all([
    pageAll((a, b) =>
      supabase
        .from("watch_profiles")
        .select("id, name, avatar, kids, created_at_ms")
        .eq("user_id", uid)
        .order("created_at_ms")
        .range(a, b),
    ),
    pageAll((a, b) =>
      supabase
        .from("list_items")
        .select("profile_id, list, doc_id, data")
        .eq("user_id", uid)
        .order("profile_id")
        .order("list")
        .order("doc_id")
        .range(a, b),
    ),
    pageAll((a, b) =>
      supabase
        .from("title_states")
        .select("profile_id, doc_id, data")
        .eq("user_id", uid)
        .order("profile_id")
        .order("doc_id")
        .range(a, b),
    ),
  ]);
  await requireAccount(uid);
  const entries: Array<[string, string]> = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    const v = k ? localStorage.getItem(k) : null;
    if (k && v !== null) entries.push([k, v]);
  }
  return {
    kind: EXPORT_KIND,
    version: EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    profiles: profiles.map((p) => ({
      id: p.id,
      name: p.name,
      avatar: p.avatar ?? "",
      kids: !!p.kids,
      createdAt: Number(p.created_at_ms ?? 0),
    })),
    listItems: listRows.map((r) => ({
      profileId: r.profile_id,
      list: r.list,
      docId: r.doc_id,
      data: cleanData(r.data),
    })),
    titleStates: titleRows.map((r) => ({ profileId: r.profile_id, docId: r.doc_id, data: cleanData(r.data) })),
    settings: collectSettings(entries, uid),
  };
}

// Device copies of cloud-synced buckets. On reload, hydration merges these
// back into the cloud, so "Replace" must wipe them along with the cloud rows.
const DEVICE_BUCKET = /_p_.+_(?:list|continue|history|progress|progress_done|liked|titles|collections|collections_deleted)$/;
export function deviceDataKeysToClear(keys: string[], uid: string): string[] {
  const prefix = `pf_u_${uid}_p_`;
  return keys.filter((k) => k.startsWith(prefix) && DEVICE_BUCKET.test(k.slice(`pf_u_${uid}`.length)));
}

export function exportFilename(date = new Date()): string {
  return `watchwave-backup-${date.toISOString().slice(0, 10)}.json`;
}

export interface ImportResult {
  profilesCreated: number;
  skipped: string[];
  items: number;
}

export async function applyImport(
  uid: string,
  file: WatchWaveExport,
  mode: ImportMode,
): Promise<ImportResult> {
  await requireAccount(uid);
  if (mode !== "merge" && mode !== "replace") throw new Error("Invalid import mode.");
  file = parseExportFile(JSON.stringify(file));
  const { data: existing, error } = await supabase
    .from("watch_profiles")
    .select("id, name")
    .eq("user_id", uid);
  if (error) throw error;
  const plan = planImport(file, existing ?? []);

  // One owner-scoped transaction: failures roll back deletions and inserts.
  const { error: importError } = await supabase.rpc("import_watchwave_data", {
    p_profiles: plan.create.map((p) => ({ ...p })),
    p_list_items: plan.listItems.map((r) => ({ ...r, data: cleanData(r.data) })),
    p_title_states: plan.titleStates.map((r) => ({ ...r, data: cleanData(r.data) })),
    p_mode: mode,
  });
  if (importError) throw importError;
  await requireAccount(uid);

  if (mode === "replace") {
    const all: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k) all.push(k);
    }
    for (const k of deviceDataKeysToClear(all, uid)) localStorage.removeItem(k);
  }

  // Device settings: replace overwrites, merge only fills gaps.
  for (const [k, v] of Object.entries(file.settings)) {
    if (!allowedSetting(k)) continue;
    let key = k.startsWith(ACCOUNT_TOKEN)
      ? `pf_u_${uid}${k.slice(ACCOUNT_TOKEN.length)}`
      : k.split(ACCOUNT_TOKEN).join(uid);
    for (const [from, to] of Object.entries(plan.map)) {
      if (from !== to) key = key.split(from).join(to);
    }
    if (mode === "merge" && localStorage.getItem(key) !== null) continue;
    try {
      localStorage.setItem(key, v);
    } catch {
      break; // storage full — cloud data is already saved
    }
  }

  return {
    profilesCreated: plan.create.length,
    skipped: plan.skipped,
    items: plan.listItems.length + plan.titleStates.length,
  };
}
