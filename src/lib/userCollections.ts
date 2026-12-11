import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { getActiveId, getCurrentUserId, isGuestMode } from "@/lib/profileDb";
import {
  beginCloudMutation,
  broadcastLocalChange,
  hasPendingCloudMutation,
  registerCloudRefresher,
} from "@/lib/cloudSync";
import { setItemSafe } from "@/lib/safeStorage";
import type { MediaItem, MediaType } from "@/lib/api";

export interface CollectionItem {
  id: number;
  type: MediaType;
  addedAt: number;
  snapshot?: Pick<MediaItem, "title" | "poster" | "backdrop" | "overview" | "year" | "rating">;
}

export interface UserCollection {
  id: string;
  name: string;
  description: string;
  items: CollectionItem[];
  showOnHome: boolean;
  createdAt: number;
  updatedAt: number;
}

export const MAX_COLLECTIONS = 20;
export const MIN_COLLECTION_ITEMS = 3;
export const MAX_COLLECTION_ITEMS = 200;
const MAX_STORED_COLLECTIONS = 50;
export const USER_COLLECTIONS_EVENT = "ww-user-collections";
const EVENT = USER_COLLECTIONS_EVENT;
const EMPTY_COLLECTIONS: UserCollection[] = [];

let snapshot: UserCollection[] = [];
let snapshotKey: string | null = null;
let initialized = false;
let hydrating = false;
let cloudSyncQueue = Promise.resolve();

function getStorageKey(): string | null {
  const profileId = getActiveId();
  if (!profileId) return null;
  const userId = getCurrentUserId();
  return `${userId ? `pf_u_${userId}` : isGuestMode() ? "pf_guest" : "pf_local"}_p_${profileId}_collections`;
}

function getDeletedStorageKey(): string | null {
  const key = getStorageKey();
  return key ? `${key}_deleted` : null;
}

function readDeletedIds(key = getDeletedStorageKey()): string[] {
  if (typeof window === "undefined") return [];
  if (!key) return [];
  try {
    const raw = window.localStorage.getItem(key);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

function saveDeletedIds(ids: string[], key = getDeletedStorageKey()): boolean {
  if (!key || !setItemSafe(key, JSON.stringify([...new Set(ids)]))) {
    toast.error("Couldn't save the collection deletion on this device.");
    return false;
  }
  emit();
  return true;
}

function clearDeletedIds(ids: string[], key = getDeletedStorageKey()) {
  if (!ids.length) return;
  const removed = new Set(ids);
  saveDeletedIds(
    readDeletedIds(key).filter((id) => !removed.has(id)),
    key,
  );
}

function sanitize(value: unknown): UserCollection[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (row): row is UserCollection =>
        !!row &&
        typeof row === "object" &&
        typeof row.id === "string" &&
        typeof row.name === "string" &&
        Array.isArray(row.items),
    )
    .map((row) => ({
      id: row.id,
      name: row.name.trim().slice(0, 40),
      description: typeof row.description === "string" ? row.description.slice(0, 200) : "",
      items: row.items
        .filter(
          (item): item is CollectionItem =>
            !!item &&
            typeof item === "object" &&
            typeof item.id === "number" &&
            ["movie", "tv", "anime"].includes(item.type) &&
            typeof item.addedAt === "number",
        )
        .slice(0, MAX_COLLECTION_ITEMS),
      showOnHome: row.showOnHome !== false,
      createdAt: typeof row.createdAt === "number" ? row.createdAt : Date.now(),
      updatedAt: typeof row.updatedAt === "number" ? row.updatedAt : Date.now(),
    }))
    .slice(0, MAX_STORED_COLLECTIONS);
}

function readLocal(): UserCollection[] {
  if (typeof window === "undefined") return [];
  const key = getStorageKey();
  if (!key) return [];
  try {
    const raw = window.localStorage.getItem(key);
    const deletedIds = new Set(readDeletedIds());
    return raw
      ? sanitize(JSON.parse(raw)).filter((collection) => !deletedIds.has(collection.id))
      : [];
  } catch {
    return [];
  }
}

function getSnapshot(): UserCollection[] {
  const key = getStorageKey();
  if (!initialized || key !== snapshotKey) {
    snapshotKey = key;
    snapshot = readLocal();
    initialized = true;
  }
  return snapshot;
}

function emit() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(EVENT));
}

function refresh() {
  snapshotKey = getStorageKey();
  snapshot = readLocal();
  initialized = true;
  emit();
}

function subscribe(onChange: () => void) {
  if (typeof window === "undefined") return () => {};
  const onStorage = (event: StorageEvent) => {
    if (event.key === snapshotKey || event.key === getDeletedStorageKey() || event.key === null) {
      refresh();
      onChange();
    }
  };
  const onHydrate = () => void hydrateCollections();
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onStorage);
  window.addEventListener("pf-active-profile", refresh);
  window.addEventListener("pf-db", refresh);
  window.addEventListener("pf-hydrate-done", onHydrate);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onStorage);
    window.removeEventListener("pf-active-profile", refresh);
    window.removeEventListener("pf-db", refresh);
    window.removeEventListener("pf-hydrate-done", onHydrate);
  };
}

export function useUserCollections(): UserCollection[] {
  return useSyncExternalStore(subscribe, getSnapshot, () => EMPTY_COLLECTIONS);
}

export function getUserCollections(): UserCollection[] {
  return getSnapshot();
}

function saveLocal(collections: UserCollection[]): boolean {
  const key = getStorageKey();
  if (!key || !setItemSafe(key, JSON.stringify(collections))) {
    toast.error("Couldn't save collections on this device.");
    return false;
  }
  snapshotKey = key;
  snapshot = collections;
  initialized = true;
  emit();
  return true;
}

function syncCloud(collections: UserCollection[], removedIds: string[] = []) {
  const profileId = getActiveId();
  const userId = getCurrentUserId();
  if (!profileId || !userId) return;
  const deletedStorageKey = getDeletedStorageKey();
  const finish = beginCloudMutation(profileId, "collections");
  const run = async () => {
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      if (sessionData.session?.user.id !== userId) {
        toast.error("Sign in again to sync your collections.");
        return;
      }
      const upserts = collections.map((collection, sortOrder) => ({
        user_id: userId,
        profile_id: profileId,
        list: "collections",
        doc_id: collection.id,
        data: { ...collection, sortOrder } as unknown as NonNullable<Json>,
      }));
      const deletionTombstones = removedIds.map((id) => ({
        user_id: userId,
        profile_id: profileId,
        list: "collections",
        doc_id: `deleted:${id}`,
        data: {
          deleted: true,
          collectionId: id,
          deletedAt: Date.now(),
        } as unknown as NonNullable<Json>,
      }));
      upserts.push(...deletionTombstones);
      if (upserts.length) {
        const { error } = await supabase
          .from("list_items")
          .upsert(upserts, { onConflict: "user_id,profile_id,list,doc_id" });
        if (error) throw error;
      }
      clearDeletedIds(removedIds, deletedStorageKey);
      broadcastLocalChange();
    } catch (error) {
      console.error("[collections] Cloud sync failed", error);
      toast.error("Collections are saved here, but cloud sync failed.");
    } finally {
      finish();
    }
  };
  cloudSyncQueue = cloudSyncQueue.then(run, run);
}

function commit(next: UserCollection[], removedIds: string[] = []): boolean {
  if (isGuestMode()) {
    toast.info("Sign in to create or edit collections.");
    return false;
  }
  if (removedIds.length && getCurrentUserId()) {
    if (!saveDeletedIds([...readDeletedIds(), ...removedIds])) return false;
  }
  if (!saveLocal(next)) return false;
  syncCloud(next, removedIds);
  return true;
}

export function createUserCollection(
  name: string,
  description = "",
  initialItems: MediaItem[] = [],
): UserCollection | null {
  if (isGuestMode()) {
    toast.info("Sign in to create collections.");
    return null;
  }
  const current = getSnapshot();
  const trimmedName = name.trim();
  if (!trimmedName || trimmedName.length > 40) {
    toast.error("Collection name must be between 1 and 40 characters.");
    return null;
  }
  if (description.length > 200) {
    toast.error("Collection descriptions can be up to 200 characters.");
    return null;
  }
  if (current.length >= MAX_COLLECTIONS) {
    toast.error(`You can create up to ${MAX_COLLECTIONS} collections.`);
    return null;
  }
  const uniqueItems = [
    ...new Map(initialItems.map((item) => [`${item.type}:${item.id}`, item])).values(),
  ];
  if (uniqueItems.length < MIN_COLLECTION_ITEMS) {
    toast.error(`Add at least ${MIN_COLLECTION_ITEMS} titles to create a collection.`);
    return null;
  }
  if (uniqueItems.length > MAX_COLLECTION_ITEMS) {
    toast.error(`A collection can hold up to ${MAX_COLLECTION_ITEMS} titles.`);
    return null;
  }
  const now = Date.now();
  const collection: UserCollection = {
    id: crypto.randomUUID(),
    name: trimmedName,
    description: description.trim(),
    items: uniqueItems.map((item) => ({
      id: item.id,
      type: item.type,
      addedAt: now,
      snapshot: {
        title: item.title,
        poster: item.poster,
        backdrop: item.backdrop,
        overview: item.overview,
        year: item.year,
        rating: item.rating,
      },
    })),
    showOnHome: true,
    createdAt: now,
    updatedAt: now,
  };
  return commit([collection, ...current]) ? collection : null;
}

export function updateUserCollection(
  id: string,
  updates: Partial<Pick<UserCollection, "name" | "description" | "showOnHome">>,
): boolean {
  const name = updates.name?.trim();
  if (updates.name !== undefined && (!name || name.length > 40)) return false;
  if (updates.description !== undefined && updates.description.length > 200) return false;
  const current = getSnapshot();
  const collection = current.find((entry) => entry.id === id);
  if (!collection) return false;
  const changed =
    (name !== undefined && name !== collection.name) ||
    (updates.description !== undefined && updates.description.trim() !== collection.description) ||
    (updates.showOnHome !== undefined && updates.showOnHome !== collection.showOnHome);
  if (!changed) return true;
  return commit(
    current.map((collection) =>
      collection.id === id
        ? {
            ...collection,
            ...updates,
            ...(name ? { name } : {}),
            description:
              updates.description === undefined
                ? collection.description
                : updates.description.trim(),
            updatedAt: Date.now(),
          }
        : collection,
    ),
  );
}

export function deleteUserCollection(id: string): boolean {
  return commit(
    getSnapshot().filter((collection) => collection.id !== id),
    [id],
  );
}

export function addItemToCollection(id: string, item: MediaItem): boolean {
  const current = getSnapshot();
  const collection = current.find((entry) => entry.id === id);
  if (
    !collection ||
    collection.items.some((entry) => entry.id === item.id && entry.type === item.type)
  ) {
    return false;
  }
  if (collection.items.length >= MAX_COLLECTION_ITEMS) {
    toast.error(`A collection can hold up to ${MAX_COLLECTION_ITEMS} titles.`);
    return false;
  }
  const now = Date.now();
  return commit(
    current.map((entry) =>
      entry.id === id
        ? {
            ...entry,
            updatedAt: now,
            items: [
              ...entry.items,
              {
                id: item.id,
                type: item.type,
                addedAt: now,
                snapshot: {
                  title: item.title,
                  poster: item.poster,
                  backdrop: item.backdrop,
                  overview: item.overview,
                  year: item.year,
                  rating: item.rating,
                },
              },
            ],
          }
        : entry,
    ),
  );
}

export function removeItemFromCollection(id: string, type: MediaType, itemId: number): boolean {
  return commit(
    getSnapshot().map((collection) =>
      collection.id === id
        ? {
            ...collection,
            updatedAt: Date.now(),
            items: collection.items.filter((item) => item.type !== type || item.id !== itemId),
          }
        : collection,
    ),
  );
}

export function reorderItemsInCollection(id: string, from: number, to: number): boolean {
  const current = getSnapshot();
  const collection = current.find((entry) => entry.id === id);
  if (
    !collection ||
    from < 0 ||
    to < 0 ||
    from >= collection.items.length ||
    to >= collection.items.length ||
    from === to
  ) {
    return false;
  }
  const items = [...collection.items];
  const [moved] = items.splice(from, 1);
  items.splice(to, 0, moved);
  return commit(
    current.map((entry) => (entry.id === id ? { ...entry, items, updatedAt: Date.now() } : entry)),
  );
}

export function reorderUserCollections(order: string[]): boolean {
  const current = getSnapshot();
  const byId = new Map(current.map((collection) => [collection.id, collection]));
  const reordered = order
    .map((id) => byId.get(id))
    .filter((item): item is UserCollection => !!item);
  for (const collection of current) if (!order.includes(collection.id)) reordered.push(collection);
  return commit(reordered);
}

export function titleIsInCollection(collectionId: string, type: MediaType, id: number): boolean {
  return (
    getSnapshot()
      .find((collection) => collection.id === collectionId)
      ?.items.some((item) => item.type === type && item.id === id) ?? false
  );
}

export function collectionsForTitle(type: MediaType, id: number): UserCollection[] {
  return getSnapshot().filter((collection) =>
    collection.items.some((item) => item.type === type && item.id === id),
  );
}

export function isGuestCollectionProfile(): boolean {
  return isGuestMode();
}

export function mergeCloudCollections(
  rows: { doc_id: string; data: Json | null }[],
  local: UserCollection[],
  localDeletedIds: string[] = [],
): { collections: UserCollection[]; hasLocalChanges: boolean } {
  const deletedIds = new Set(localDeletedIds);
  for (const row of rows) {
    if (
      row.data &&
      typeof row.data === "object" &&
      !Array.isArray(row.data) &&
      row.data.deleted === true
    ) {
      deletedIds.add(
        typeof row.data.collectionId === "string" ? row.data.collectionId : row.doc_id,
      );
    }
  }

  const cloud = rows
    .filter((row) => !deletedIds.has(row.doc_id))
    .map((row, index) => {
      const cloudData = row.data;
      const sortOrder =
        cloudData &&
        typeof cloudData === "object" &&
        !Array.isArray(cloudData) &&
        "sortOrder" in cloudData &&
        typeof cloudData.sortOrder === "number"
          ? cloudData.sortOrder
          : index;
      return { collection: sanitize([cloudData])[0], sortOrder };
    })
    .filter(
      (entry): entry is { collection: UserCollection; sortOrder: number } =>
        entry.collection !== undefined,
    )
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((entry) => entry.collection);
  const mergedById = new Map(cloud.map((collection) => [collection.id, collection]));
  let hasLocalChanges = false;
  for (const collection of local) {
    if (deletedIds.has(collection.id)) continue;
    const cloudCollection = mergedById.get(collection.id);
    if (!cloudCollection || collection.updatedAt > cloudCollection.updatedAt) {
      mergedById.set(collection.id, collection);
      hasLocalChanges = true;
    }
  }
  return { collections: [...mergedById.values()], hasLocalChanges };
}

export async function hydrateCollections(): Promise<void> {
  const userId = getCurrentUserId();
  const profileId = getActiveId();
  if (!userId || !profileId || hydrating) return;
  hydrating = true;
  try {
    const { data, error } = await supabase
      .from("list_items")
      .select("doc_id,data")
      .eq("user_id", userId)
      .eq("profile_id", profileId)
      .eq("list", "collections");
    if (error) throw error;
    if (hasPendingCloudMutation(profileId, "collections")) return;
    if (getCurrentUserId() !== userId || getActiveId() !== profileId) return;
    const key = getStorageKey();
    if (!key) return;

    const localDeletedIds = readDeletedIds();
    const { collections: merged, hasLocalChanges } = mergeCloudCollections(
      data ?? [],
      readLocal(),
      localDeletedIds,
    );
    if (!setItemSafe(key, JSON.stringify(merged))) {
      toast.error("Couldn't refresh your cloud collections on this device.");
      return;
    }
    snapshot = merged;
    snapshotKey = key;
    initialized = true;
    emit();
    if (hasLocalChanges || localDeletedIds.length) syncCloud(merged, localDeletedIds);
  } catch (error) {
    console.error("[collections] Cloud refresh failed", error);
    toast.error("Couldn't sync your collections from the cloud.");
  } finally {
    hydrating = false;
  }
}

registerCloudRefresher(() => hydrateCollections());
if (typeof window !== "undefined") {
  window.addEventListener("pf-active-profile", () => void hydrateCollections());
  window.addEventListener("pf-hydrate-done", () => void hydrateCollections());
}
