/**
 * A stand-in for the Supabase client used by the portal's demo mode (see ./mode.ts).
 *
 * It answers the PostgREST-style queries the portal makes from in-memory sample
 * tables, and never opens a connection: a demo page cannot read or write the firm's
 * database. Writes succeed without doing anything (the proxy also refuses any
 * non-GET request in demo mode). Unknown tables and functions answer empty.
 *
 * Supported: select (columns are not projected; extra fields are harmless), eq, neq,
 * gt, gte, lt, lte, in, is, not(col, "in" | "is" | op, value), like/ilike, order,
 * limit, range, single, maybeSingle, count with head, and filters on embedded
 * objects by dotted path ("registration_cases.status").
 */

export type Row = Record<string, unknown>;
export type Tables = Record<string, Row[]>;
export type RpcHandler = (args: Record<string, unknown>) => unknown;
export type Rpcs = Record<string, RpcHandler>;

type Filter = (row: Row) => boolean;

const valueAt = (row: Row, path: string): unknown => {
  let v: unknown = row;
  for (const key of path.split(".")) {
    if (v == null) return undefined;
    if (Array.isArray(v)) v = v[0];
    v = (v as Row)[key];
  }
  return v;
};

const cmp = (a: unknown, b: unknown): number => {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  const na = Number(a);
  const nb = Number(b);
  if (typeof a !== "string" && typeof b !== "string" && !Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
  return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
};

const same = (a: unknown, b: unknown) => a === b || (a != null && b != null && String(a) === String(b));

/** "(a,b,c)" or ["a","b"] as a list. */
const listOf = (v: unknown): unknown[] =>
  Array.isArray(v)
    ? v
    : String(v)
        .replace(/^\(|\)$/g, "")
        .split(",")
        .map((s) => s.trim().replace(/^"|"$/g, ""))
        .filter((s) => s.length > 0);

const likeToRegex = (pattern: string, flags: string) => new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*").replace(/_/g, ".")}$`, flags);

function opFilter(col: string, op: string, value: unknown): Filter {
  switch (op) {
    case "eq":
      return (r) => same(valueAt(r, col), value);
    case "neq":
      return (r) => !same(valueAt(r, col), value);
    case "gt":
      return (r) => valueAt(r, col) != null && cmp(valueAt(r, col), value) > 0;
    case "gte":
      return (r) => valueAt(r, col) != null && cmp(valueAt(r, col), value) >= 0;
    case "lt":
      return (r) => valueAt(r, col) != null && cmp(valueAt(r, col), value) < 0;
    case "lte":
      return (r) => valueAt(r, col) != null && cmp(valueAt(r, col), value) <= 0;
    case "in": {
      const list = listOf(value);
      return (r) => list.some((x) => same(valueAt(r, col), x));
    }
    case "is":
      return (r) => (value === null || value === "null" ? valueAt(r, col) == null : same(valueAt(r, col), value));
    case "like":
      return (r) => likeToRegex(String(value), "").test(String(valueAt(r, col) ?? ""));
    case "ilike":
      return (r) => likeToRegex(String(value), "i").test(String(valueAt(r, col) ?? ""));
    default:
      return () => true;
  }
}

interface Result {
  data: unknown;
  error: null;
  count: number | null;
  status: number;
  statusText: string;
}

class Query implements PromiseLike<Result> {
  private filters: Filter[] = [];
  private orders: { col: string; ascending: boolean }[] = [];
  private max: number | null = null;
  private from = 0;
  private mode: "many" | "single" | "maybe" = "many";
  private head = false;
  private counting = false;
  private writing = false;

  constructor(private readonly rows: Row[]) {}

  select(_columns?: string, opts?: { count?: string; head?: boolean }) {
    if (opts?.count) this.counting = true;
    if (opts?.head) this.head = true;
    return this;
  }
  insert(...values: unknown[]) {
    void values;
    this.writing = true;
    return this;
  }
  update(...values: unknown[]) {
    void values;
    this.writing = true;
    return this;
  }
  upsert(...values: unknown[]) {
    void values;
    this.writing = true;
    return this;
  }
  delete(...values: unknown[]) {
    void values;
    this.writing = true;
    return this;
  }
  eq(col: string, v: unknown) {
    this.filters.push(opFilter(col, "eq", v));
    return this;
  }
  neq(col: string, v: unknown) {
    this.filters.push(opFilter(col, "neq", v));
    return this;
  }
  gt(col: string, v: unknown) {
    this.filters.push(opFilter(col, "gt", v));
    return this;
  }
  gte(col: string, v: unknown) {
    this.filters.push(opFilter(col, "gte", v));
    return this;
  }
  lt(col: string, v: unknown) {
    this.filters.push(opFilter(col, "lt", v));
    return this;
  }
  lte(col: string, v: unknown) {
    this.filters.push(opFilter(col, "lte", v));
    return this;
  }
  in(col: string, v: unknown[]) {
    this.filters.push(opFilter(col, "in", v));
    return this;
  }
  is(col: string, v: unknown) {
    this.filters.push(opFilter(col, "is", v));
    return this;
  }
  like(col: string, v: string) {
    this.filters.push(opFilter(col, "like", v));
    return this;
  }
  ilike(col: string, v: string) {
    this.filters.push(opFilter(col, "ilike", v));
    return this;
  }
  not(col: string, op: string, v: unknown) {
    const f = opFilter(col, op, v);
    this.filters.push((r) => !f(r));
    return this;
  }
  filter(col: string, op: string, v: unknown) {
    this.filters.push(opFilter(col, op, v));
    return this;
  }
  match(values: Row) {
    for (const [k, v] of Object.entries(values)) this.filters.push(opFilter(k, "eq", v));
    return this;
  }
  /** Not used by the portal's reads; accepted so a query never throws. */
  or() {
    return this;
  }
  order(col: string, opts?: { ascending?: boolean }) {
    this.orders.push({ col, ascending: opts?.ascending ?? true });
    return this;
  }
  limit(n: number) {
    this.max = n;
    return this;
  }
  range(from: number, to: number) {
    this.from = from;
    this.max = to - from + 1;
    return this;
  }
  single() {
    this.mode = "single";
    return this;
  }
  maybeSingle() {
    this.mode = "maybe";
    return this;
  }
  returns() {
    return this;
  }
  abortSignal() {
    return this;
  }

  private run(): Result {
    if (this.writing) return { data: null, error: null, count: null, status: 200, statusText: "OK" };
    let out = this.rows.filter((r) => this.filters.every((f) => f(r)));
    for (const o of [...this.orders].reverse()) {
      out = [...out].sort((a, b) => (o.ascending ? 1 : -1) * cmp(valueAt(a, o.col), valueAt(b, o.col)));
    }
    const total = out.length;
    out = out.slice(this.from, this.max == null ? undefined : this.from + this.max);
    const count = this.counting ? total : null;
    if (this.head) return { data: null, error: null, count, status: 200, statusText: "OK" };
    if (this.mode !== "many") return { data: structuredClone(out[0] ?? null), error: null, count, status: 200, statusText: "OK" };
    return { data: structuredClone(out), error: null, count, status: 200, statusText: "OK" };
  }

  then<A = Result, B = never>(ok?: ((v: Result) => A | PromiseLike<A>) | null, fail?: ((e: unknown) => B | PromiseLike<B>) | null): PromiseLike<A | B> {
    return Promise.resolve(this.run()).then(ok, fail);
  }
}

class RpcCall implements PromiseLike<Result> {
  private mode: "as-is" | "single" | "maybe" = "as-is";
  constructor(private readonly value: unknown) {}
  single() {
    this.mode = "single";
    return this;
  }
  maybeSingle() {
    this.mode = "maybe";
    return this;
  }
  select() {
    return this;
  }
  returns() {
    return this;
  }
  private run(): Result {
    const v = structuredClone(this.value ?? null);
    const data = this.mode !== "as-is" && Array.isArray(v) ? (v[0] ?? null) : v;
    return { data, error: null, count: null, status: 200, statusText: "OK" };
  }
  then<A = Result, B = never>(ok?: ((v: Result) => A | PromiseLike<A>) | null, fail?: ((e: unknown) => B | PromiseLike<B>) | null): PromiseLike<A | B> {
    return Promise.resolve(this.run()).then(ok, fail);
  }
}

export interface DemoUser {
  id: string;
  email: string;
}

/** The demo client: `from` and `rpc` over the sample data, a signed-in demo user, and file links that open nothing. */
export function createFakeSupabase(tables: Tables, rpcs: Rpcs, user: DemoUser) {
  const claims = { sub: user.id, email: user.email, role: "authenticated", session_id: "demo" };
  const ok = <T>(data: T) => Promise.resolve({ data, error: null });
  const bucket = {
    createSignedUrl: () => ok({ signedUrl: "#demo" }),
    createSignedUrls: (paths: string[]) => ok(paths.map((path) => ({ path, signedUrl: "#demo", error: null }))),
    createSignedUploadUrl: () => Promise.resolve({ data: null, error: { message: "This is a demo: nothing is saved." } }),
    upload: () => Promise.resolve({ data: null, error: { message: "This is a demo: nothing is saved." } }),
    download: () => Promise.resolve({ data: null, error: { message: "This is a demo." } }),
    remove: () => ok([]),
    list: () => ok([]),
    getPublicUrl: () => ({ data: { publicUrl: "#demo" } }),
  };
  return {
    from: (table: string) => new Query(tables[table] ?? []),
    rpc: (name: string, args: Record<string, unknown> = {}) => new RpcCall(rpcs[name] ? rpcs[name](args) : null),
    auth: {
      getClaims: () => ok({ claims }),
      getUser: () => ok({ user: { id: user.id, email: user.email } }),
      getSession: () => ok({ session: null }),
      signOut: () => Promise.resolve({ error: null }),
    },
    storage: { from: () => bucket },
    channel: () => ({ on() { return this; }, subscribe() { return this; } }),
    removeChannel: () => Promise.resolve("ok"),
  };
}

export type FakeSupabase = ReturnType<typeof createFakeSupabase>;
