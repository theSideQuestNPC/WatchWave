// Account-wide export/import ("Your data" in Settings → Account).
// The cloud is the source of truth for profiles, lists, progress and title
// states; device-only settings ride along from localStorage. PINs, sign-in
// details and connected-service tokens are never written to the file.
import { supabase } from "@/integrations/supabase/client";
import { MAX_PROFILES } from "./profileDb";

export const EXPORT_KIND = "watchwave-export";
export const EXPORT_VERSION = 1;
const ACCOUNT_TOKEN = "{account}";
const MAX_SETTING_CHARS = 200_000;
const CHUNK = 500;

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

const LISTS = new Set(["list", "continue", "history", "liked", "progress"]);
// Cloud-backed buckets and session bookkeeping inside an account namespace.
const ACCOUNT_SKIP = /(_db|_active|_profile|_p_[^_]+_(list|continue|history|liked|progress|progress_done|titles))$/;
const SENSITIVE = /(token|auth|session|password|recovery|secret|pin|cache|alive|sb-)/i;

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
    if (k === "pf_guest" || k.startsWith("pf_guest_")) continue;
    if (k.startsWith("pf_u_")) {
      if (!k.startsWith(`${own}_`) || ACCOUNT_SKIP.test(k)) continue;
      out[ACCOUNT_TOKEN + k.slice(own.length)] = v;
      continue;
    }
    // Keys like ww_onboarding_genres_<uid> carry the account id inline.
    out[k.split(uid).join(ACCOUNT_TOKEN)] = v;
  }
  return out;
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown, max = 200) => (typeof v === "string" && v.length <= max ? v : null);

/** Validate an uploaded file. Throws a readable message for anything else. */
export function parseExportFile(text: string): WatchWaveExport {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("That file isn't a WatchWave export.");
  }
  if (!isObj(raw) || raw.kind !== EXPORT_KIND) throw new Error("That file isn't a WatchWave export.");
  if (typeof raw.version !== "number" || raw.version > EXPORT_VERSION) {
    throw new Error("This export came from a newer WatchWave. Update the app and try again.");
  }
  const profiles: ExportProfile[] = [];
  for (const p of Array.isArray(raw.profiles) ? raw.profiles : []) {
    if (!isObj(p)) continue;
    const id = str(p.id, 80);
    const name = str(p.name, 60)?.trim();
    if (!id || !name) continue;
    profiles.push({
      id,
      name,
      avatar: str(p.avatar, 2000) ?? "",
      kids: p.kids === true,
      createdAt: typeof p.createdAt === "number" ? p.createdAt : Date.now(),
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
    listItems.push({ profileId, list, docId, data: r.data });
  }
  const titleStates: ExportTitleState[] = [];
  for (const r of Array.isArray(raw.titleStates) ? raw.titleStates : []) {
    if (!isObj(r)) continue;
    const profileId = str(r.profileId, 80);
    const docId = str(r.docId, 200);
    if (!profileId || !ids.has(profileId) || !docId || !isObj(r.data)) continue;
    titleStates.push({ profileId, docId, data: r.data });
  }
  const settings: Record<string, string> = {};
  if (isObj(raw.settings)) {
    for (const [k, v] of Object.entries(raw.settings)) {
      if (typeof v !== "string" || v.length > MAX_SETTING_CHARS || SENSITIVE.test(k)) continue;
      if (k.startsWith("pf_u_") || k.startsWith("pf_guest")) continue;
      if (/^(pf_|ww_)/.test(k) || k.startsWith(ACCOUNT_TOKEN + "_")) settings[k] = v;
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
  const map: Record<string, string> = {};
  const create: ExportProfile[] = [];
  const skipped: string[] = [];
  const byName = new Map(existing.map((p) => [p.name.trim().toLowerCase(), p.id]));
  const taken = new Set(existing.map((p) => p.id));
  let count = existing.length;
  for (const p of file.profiles) {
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
    create.push(p);
    map[p.id] = p.id;
  }
  const remap = <T extends { profileId: string }>(rows: T[]) =>
    rows.filter((r) => map[r.profileId]).map((r) => ({ ...r, profileId: map[r.profileId] }));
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

export async function buildExport(uid: string): Promise<WatchWaveExport> {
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
      data: r.data,
    })),
    titleStates: titleRows.map((r) => ({ profileId: r.profile_id, docId: r.doc_id, data: r.data })),
    settings: collectSettings(entries, uid),
  };
}

// Device copies of cloud-synced buckets. On reload, hydration merges these
// back into the cloud, so "Replace" must wipe them along with the cloud rows.
const DEVICE_BUCKET = /_p_[^_]+_(?:list|continue|history|progress|liked|titles)$/;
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
  const { data: existing, error } = await supabase
    .from("watch_profiles")
    .select("id, name")
    .eq("user_id", uid);
  if (error) throw error;
  const plan = planImport(file, existing ?? []);

  if (plan.create.length) {
    const now = Date.now();
    const { error: e } = await supabase.from("watch_profiles").insert(
      plan.create.map((p) => ({
        user_id: uid,
        id: p.id,
        name: p.name,
        avatar: p.avatar,
        kids: p.kids,
        has_pin: false,
        created_at_ms: p.createdAt || now,
        updated_at_ms: now,
      })),
    );
    if (e) throw e;
  }

  if (mode === "replace") {
    const del1 = await supabase.from("list_items").delete().eq("user_id", uid);
    if (del1.error) throw del1.error;
    const del2 = await supabase.from("title_states").delete().eq("user_id", uid);
    if (del2.error) throw del2.error;
    const all: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k) all.push(k);
    }
    for (const k of deviceDataKeysToClear(all, uid)) localStorage.removeItem(k);
  }

  // Merge keeps what's already saved and only adds what's missing.
  const ignoreDuplicates = mode === "merge";
  for (let i = 0; i < plan.listItems.length; i += CHUNK) {
    const rows = plan.listItems.slice(i, i + CHUNK).map((r) => ({
      user_id: uid,
      profile_id: r.profileId,
      list: r.list,
      doc_id: r.docId,
      data: r.data as never,
    }));
    const { error: e } = await supabase
      .from("list_items")
      .upsert(rows, { onConflict: "user_id,profile_id,list,doc_id", ignoreDuplicates });
    if (e) throw e;
  }
  for (let i = 0; i < plan.titleStates.length; i += CHUNK) {
    const rows = plan.titleStates.slice(i, i + CHUNK).map((r) => ({
      user_id: uid,
      profile_id: r.profileId,
      doc_id: r.docId,
      data: r.data as never,
    }));
    const { error: e } = await supabase
      .from("title_states")
      .upsert(rows, { onConflict: "user_id,profile_id,doc_id", ignoreDuplicates });
    if (e) throw e;
  }

  // Device settings: replace overwrites, merge only fills gaps.
  for (const [k, v] of Object.entries(file.settings)) {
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
