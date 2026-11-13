import { describe, expect, it } from "bun:test";

import {
  createUserCollection,
  MAX_COLLECTIONS,
  MIN_COLLECTION_ITEMS,
  mergeCloudCollections,
} from "../userCollections";

const collection = (id: string, updatedAt = 1) => ({
  id,
  name: id,
  description: "",
  items: [],
  showOnHome: true,
  createdAt: 1,
  updatedAt,
});

describe("collection cloud merging", () => {
  it("does not restore a locally deleted collection from stale cloud data", () => {
    const result = mergeCloudCollections(
      [{ doc_id: "deleted", data: { ...collection("deleted"), sortOrder: 0 } }],
      [collection("deleted", 2)],
      ["deleted"],
    );

    expect(result.collections).toEqual([]);
  });

  it("honors cloud deletion tombstones over stale local copies", () => {
    const result = mergeCloudCollections(
      [
        { doc_id: "deleted", data: { ...collection("deleted"), sortOrder: 0 } },
        {
          doc_id: "deleted:deleted",
          data: { deleted: true, collectionId: "deleted", deletedAt: 3 },
        },
      ],
      [collection("deleted", 2)],
    );

    expect(result.collections).toEqual([]);
  });

  it("keeps the existing merge behavior for collections that are not deleted", () => {
    const result = mergeCloudCollections(
      [{ doc_id: "cloud", data: { ...collection("cloud", 2), sortOrder: 0 } }],
      [collection("local")],
    );

    expect(result.collections.map((entry) => entry.id)).toEqual(["cloud", "local"]);
    expect(result.hasLocalChanges).toBe(true);
  });
});

describe("collection creation limits", () => {
  it("limits new collections to 20 and requires three distinct titles", () => {
    const item = {
      id: 1,
      type: "movie" as const,
      title: "First title",
      poster: "",
      backdrop: "",
      overview: "",
    };

    expect(MAX_COLLECTIONS).toBe(20);
    expect(MIN_COLLECTION_ITEMS).toBe(3);
    expect(
      createUserCollection("Too small", "", [item, item, { ...item, id: 2, title: "Second" }]),
    ).toBeNull();
  });
});
