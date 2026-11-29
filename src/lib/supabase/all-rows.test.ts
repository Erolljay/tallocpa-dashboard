import { describe, expect, it } from "vitest";
import { allRows, PAGE_SIZE } from "./all-rows";

/** A table of `n` rows behind an API that returns at most `cap` rows per request ("Max rows"). */
function api(n: number, cap = PAGE_SIZE) {
  const calls: [number, number][] = [];
  const page = async (from: number, to: number) => {
    calls.push([from, to]);
    const end = Math.min(to + 1, n, from + cap);
    return { data: Array.from({ length: Math.max(0, end - from) }, (_, i) => from + i), error: null };
  };
  return { page, calls };
}
const all = (n: number) => Array.from({ length: n }, (_, i) => i);

describe("allRows", () => {
  it("reads past the 1,000-row cap, in order and without repeats", async () => {
    const { page, calls } = api(5_250);
    const { data, error } = await allRows(page);
    expect(error).toBeNull();
    expect(data).toEqual(all(5_250));
    expect(calls).toEqual([[0, 999], [1000, 1999], [2000, 2999], [3000, 3999], [4000, 4999], [5000, 5999], [5250, 6249]]);
  });

  it("asks once more to be sure a short list is complete", async () => {
    const { page, calls } = api(12);
    expect((await allRows(page)).data).toHaveLength(12);
    expect(calls).toEqual([[0, 999], [12, 1011]]);
    const empty = api(0);
    expect((await allRows(empty.page)).data).toEqual([]);
    expect(empty.calls).toHaveLength(1);
  });

  it("gets every row when the project's Max rows is below the page size", async () => {
    const { page, calls } = api(1_200, 500);
    expect((await allRows(page)).data).toEqual(all(1_200));
    expect(calls.map(([from]) => from)).toEqual([0, 500, 1000, 1200]);
  });

  it("returns an error, with the rows read so far, when a page fails", async () => {
    let n = 0;
    const { data, error } = await allRows<number>(async () =>
      n++ === 0 ? { data: all(PAGE_SIZE), error: null } : { data: null, error: { message: "timeout" } },
    );
    expect(error?.message).toBe("timeout");
    expect(data).toHaveLength(PAGE_SIZE);
  });
});
