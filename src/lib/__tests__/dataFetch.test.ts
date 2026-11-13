import { expect, test } from "bun:test";
import { readQuery, setQueryData } from "@/lib/dataFetch";

test("evicts old settled query entries from the in-memory cache", async () => {
  const prefix = `cache-bound-${crypto.randomUUID()}`;
  for (let id = 0; id < 320; id += 1) {
    setQueryData([prefix, id], id);
  }

  expect(readQuery([prefix, 0])).toBeUndefined();
  expect(readQuery([prefix, 319])?.data).toBe(319);
});
