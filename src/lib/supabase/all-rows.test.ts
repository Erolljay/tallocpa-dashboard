import { describe, expect, it } from "vitest";
import { allRows, PAGE_SIZE } from "./all-rows";

/** A table of `n` rows behind an API that returns at most `cap` rows per request. */
function api(n: number, cap = PAGE_SIZE) {
  const calls: [number, number][] = [];
  const page = async (from: number, to: number) => {
    calls.push([from, to]);
    const end = Math.min(to + 1, n, from + cap);
    return { data: Array.from({ length: Math.max(0, end - from) }, (_, i) => from + i), error: null };
  };
  return { page, calls };
}

describe("allRows", () => {
  it("reads past the 1,000-row cap, in order and without repeats", async () => {
    const { page, calls } = api(5_250);
    const { data, error } = await allRows(page);
    expect(error).toBeNull();
    expect(data).toEqual(Array.from({ length: 5_250 }, (_, i) => i));
    expect(calls).toEqual([[0, 999], [1000, 1999], [2000, 2999], [3000, 3999], [4000, 4999], [5000, 5999]]);
  });

  it("asks once when everything fits on a page", async () => {
    const { page, calls } = api(12);
    expect((await allRows(page)).data).toHaveLength(12);
    expect(calls).toHaveLength(1);
  });

  it("asks once more when the rows end exactly on a page", async () => {
    const { page, calls } = api(2_000);
    expect((await allRows(page)).data).toHaveLength(2_000);
    expect(calls).toHaveLength(3);
  });

  it("returns an error, with the rows read so far, when a page fails", async () => {
    let n = 0;
    const { data, error } = await allRows<number>(async () =>
      n++ === 0 ? { data: Array.from({ length: PAGE_SIZE }, (_, i) => i), error: null } : { data: null, error: { message: "timeout" } },
    );
    expect(error?.message).toBe("timeout");
    expect(data).toHaveLength(PAGE_SIZE);
  });
});
