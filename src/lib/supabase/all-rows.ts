/**
 * Every row of a query, read a page at a time.
 *
 * The Supabase API returns at most "Max rows" rows per request (1,000 by default)
 * and drops the rest without an error. A client with 5,000 transactions a month
 * passes that in a single month, so anything that must see every row (the books
 * of account, the registers behind a return, invoice lists) reads through here.
 *
 * `page(from, to)` runs the query for rows `from`…`to` (inclusive), i.e. ends in
 * `.range(from, to)`. The query must have a total order (end its `.order()` on a
 * unique column such as `id`) or rows can repeat or go missing between pages.
 * Reading stops at the first page shorter than PAGE_SIZE, so the project's Max
 * rows must be at least PAGE_SIZE.
 */
export const PAGE_SIZE = 1000;

/** Stops a runaway read (a query without a total order, say) at a million rows. */
const MAX_PAGES = 1000;

export async function allRows<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<{ data: T[]; error: { message: string } | null }> {
  const rows: T[] = [];
  for (let i = 0; i < MAX_PAGES; i++) {
    const { data, error } = await page(i * PAGE_SIZE, (i + 1) * PAGE_SIZE - 1);
    if (error) return { data: rows, error };
    rows.push(...(data ?? []));
    if ((data?.length ?? 0) < PAGE_SIZE) return { data: rows, error: null };
  }
  return { data: rows, error: { message: `More than ${MAX_PAGES * PAGE_SIZE} rows` } };
}
