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
 * Reading stops at the first empty page, and each page starts after the rows the
 * last one returned, so a project whose Max rows is below PAGE_SIZE still gets every
 * row (in smaller pages). A short list costs one extra request that returns nothing.
 */
export const PAGE_SIZE = 1000;

/** Stops a runaway read (a query without a total order, say) at a million rows. */
const MAX_ROWS = 1_000_000;

export async function allRows<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<{ data: T[]; error: { message: string } | null }> {
  const rows: T[] = [];
  while (rows.length < MAX_ROWS) {
    const { data, error } = await page(rows.length, rows.length + PAGE_SIZE - 1);
    if (error) return { data: rows, error };
    if (!data?.length) return { data: rows, error: null };
    rows.push(...data);
  }
  return { data: rows, error: { message: `More than ${MAX_ROWS} rows` } };
}
