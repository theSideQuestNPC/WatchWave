import { expect, test } from "bun:test";
import { cachedRequest } from "@/lib/httpCache";

test("bounds resolved response entries in memory", async () => {
  const prefix = `http-cache-bound-${crypto.randomUUID()}`;
  const calls = new Map<number, number>();

  for (let id = 0; id < 320; id += 1) {
    await cachedRequest(
      `${prefix}:${id}`,
      async () => {
        calls.set(id, (calls.get(id) ?? 0) + 1);
        return id;
      },
      60_000,
    );
  }

  window.localStorage.removeItem(`ww:cache:v1:${prefix}:0`);
  await cachedRequest(
    `${prefix}:0`,
    async () => {
      calls.set(0, (calls.get(0) ?? 0) + 1);
      return 0;
    },
    60_000,
  );

  expect(calls.get(0)).toBe(2);
});
