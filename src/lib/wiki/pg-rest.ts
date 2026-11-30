/**
 * The small part of the supabase-js query API the wiki loaders use (client-load.ts,
 * load.ts and the benchmark and risk check loaders), run as SQL on a connector
 * connection (src/lib/mcp/types.ts Queryable). It lets the connector build an AI
 * employee's wiki with the very loaders the Owner's download uses, so the two cannot
 * drift, while the SQL runs as the AI employee under row-level security.
 *
 * Supported: from(table).select("col, rel(col, …)").eq / in / is(null) / order / limit,
 * awaited or .maybeSingle(), and rpc(name, named args). Rows come back as JSON, the way
 * PostgREST returns them (numbers as JSON numbers, timestamps as ISO text). An embedded
 * relation is found from the foreign key between the two tables: an object when the
 * outer table holds the key, an array when the embedded table does.
 *
 * Every statement runs inside its own savepoint, one at a time, so a refused function
 * call (books access, say) returns { error } as supabase-js would, and does not abort
 * the rest of the read.
 */
import type { Queryable } from "@/lib/mcp/types";

export interface PgRestResult<T = unknown> {
  data: T | null;
  error: { message: string } | null;
}

const IDENT = /^[a-z_][a-z0-9_]*$/;

function ident(name: string): string {
  if (!IDENT.test(name)) throw new Error(`Not a plain name: ${name}`);
  return `"${name}"`;
}

/** Splits a select list at top-level commas: "a, b(c, d)" → ["a", "b(c, d)"]. */
export function splitColumns(select: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of select) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      out.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

type Embed = { many: boolean; outerCol: string; innerCol: string };

class Runner {
  private chain: Promise<unknown> = Promise.resolve();
  private seq = 0;
  private embeds = new Map<string, Embed>();
  private sets = new Map<string, boolean>();

  constructor(private db: Queryable) {}

  /** Runs one statement after the ones before it, inside a savepoint. */
  run<T>(sql: string, params: unknown[]): Promise<PgRestResult<T>> {
    const next = this.chain.then(async (): Promise<PgRestResult<T>> => {
      const sp = `pgrest_${++this.seq}`;
      await this.db.query(`savepoint ${sp}`);
      try {
        const { rows } = await this.db.query<{ j: T }>(sql, params);
        await this.db.query(`release savepoint ${sp}`);
        return { data: (rows[0]?.j ?? null) as T | null, error: null };
      } catch (e) {
        await this.db.query(`rollback to savepoint ${sp}`);
        await this.db.query(`release savepoint ${sp}`);
        return { data: null, error: { message: (e as Error).message } };
      }
    });
    this.chain = next.catch(() => undefined);
    return next;
  }

  /** How `inner` embeds into `outer`, from the foreign key between them (cached). */
  async embed(outer: string, inner: string): Promise<Embed> {
    const key = `${outer}>${inner}`;
    const known = this.embeds.get(key);
    if (known) return known;
    const r = await this.run<{ outer_holds: boolean; child_col: string; parent_col: string }[]>(
      `select coalesce(json_agg(x), '[]'::json) as j from (
         select c.conrelid = to_regclass($1) as outer_holds, a.attname as child_col, af.attname as parent_col
         from pg_constraint c
         join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
         join pg_attribute af on af.attrelid = c.confrelid and af.attnum = c.confkey[1]
         where c.contype = 'f' and cardinality(c.conkey) = 1
           and ((c.conrelid = to_regclass($1) and c.confrelid = to_regclass($2)) or (c.conrelid = to_regclass($2) and c.confrelid = to_regclass($1)))
         order by c.conrelid = to_regclass($1) desc, c.conname
         limit 1
       ) x`,
      [`public.${outer}`, `public.${inner}`],
    );
    const fk = r.data?.[0];
    if (!fk) throw new Error(`No relation between ${outer} and ${inner}`);
    const e: Embed = fk.outer_holds ? { many: false, outerCol: fk.child_col, innerCol: fk.parent_col } : { many: true, outerCol: fk.parent_col, innerCol: fk.child_col };
    this.embeds.set(key, e);
    return e;
  }

  /** Whether a public function returns a set of rows (cached). */
  async returnsSet(fn: string): Promise<boolean> {
    const known = this.sets.get(fn);
    if (known !== undefined) return known;
    const r = await this.run<boolean>(`select bool_or(p.proretset) as j from pg_proc p where p.proname = $1 and p.pronamespace = 'public'::regnamespace`, [fn]);
    if (r.error || r.data === null) throw new Error(`No function public.${fn}`);
    this.sets.set(fn, r.data);
    return r.data;
  }
}

type Filter = { col: string; op: "eq" | "in" | "is"; value: unknown };
type Order = { col: string; ascending: boolean; nullsFirst?: boolean };

class Query<T = unknown> implements PromiseLike<PgRestResult<T>> {
  private filters: Filter[] = [];
  private orders: Order[] = [];
  private max: number | null = null;
  private single = false;

  constructor(
    private runner: Runner,
    private table: string,
    private columns = "*",
  ) {}

  select(columns: string) {
    this.columns = columns;
    return this;
  }
  eq(col: string, value: unknown) {
    this.filters.push({ col, op: "eq", value });
    return this;
  }
  in(col: string, value: readonly unknown[]) {
    this.filters.push({ col, op: "in", value: [...value] });
    return this;
  }
  is(col: string, value: null) {
    this.filters.push({ col, op: "is", value });
    return this;
  }
  order(col: string, opts: { ascending?: boolean; nullsFirst?: boolean } = {}) {
    this.orders.push({ col, ascending: opts.ascending ?? true, nullsFirst: opts.nullsFirst });
    return this;
  }
  limit(n: number) {
    this.max = n;
    return this;
  }
  maybeSingle(): PromiseLike<PgRestResult<T>> {
    this.single = true;
    return this;
  }

  /** The select list for one table, embeds included, as SQL over the alias `t`. */
  private async selectList(table: string, columns: string, t: string, depth: number): Promise<string> {
    const parts: string[] = [];
    for (const c of splitColumns(columns)) {
      if (c === "*") {
        parts.push(`${t}.*`);
        continue;
      }
      const m = /^([a-z_][a-z0-9_]*)\(([\s\S]*)\)$/.exec(c);
      if (!m) {
        parts.push(`${t}.${ident(c)}`);
        continue;
      }
      const [, rel, inner] = m;
      const e = await this.runner.embed(table, rel);
      const a = `e${depth}_${parts.length}`;
      const list = await this.selectList(rel, inner, a, depth + 1);
      const rows = `select ${list} from public.${ident(rel)} ${a} where ${a}.${ident(e.innerCol)} = ${t}.${ident(e.outerCol)}`;
      parts.push(e.many ? `(select coalesce(json_agg(x), '[]'::json) from (${rows}) x) as ${ident(rel)}` : `(select row_to_json(x) from (${rows} limit 1) x) as ${ident(rel)}`);
    }
    return parts.join(", ");
  }

  private async sql(): Promise<{ sql: string; params: unknown[] }> {
    const params: unknown[] = [];
    const where = this.filters.map((f) => {
      if (f.op === "is") return `t.${ident(f.col)} is null`;
      params.push(f.value);
      return f.op === "eq" ? `t.${ident(f.col)} = $${params.length}` : `t.${ident(f.col)}::text = any($${params.length}::text[])`;
    });
    const order = this.orders.map((o) => `t.${ident(o.col)} ${o.ascending ? "asc" : "desc"}${o.nullsFirst === undefined ? "" : o.nullsFirst ? " nulls first" : " nulls last"}`);
    const inner = [
      `select ${await this.selectList(this.table, this.columns, "t", 0)} from public.${ident(this.table)} t`,
      where.length ? `where ${where.join(" and ")}` : "",
      order.length ? `order by ${order.join(", ")}` : "",
      this.single ? "limit 1" : this.max !== null ? `limit ${Math.max(0, Math.floor(this.max))}` : "",
    ].filter(Boolean).join(" ");
    return {
      sql: this.single ? `select row_to_json(x) as j from (${inner}) x` : `select coalesce(json_agg(x), '[]'::json) as j from (${inner}) x`,
      params,
    };
  }

  private async execute(): Promise<PgRestResult<T>> {
    let q;
    try {
      q = await this.sql();
    } catch (e) {
      return { data: null, error: { message: (e as Error).message } };
    }
    return this.runner.run<T>(q.sql, q.params);
  }

  then<A = PgRestResult<T>, B = never>(onfulfilled?: ((value: PgRestResult<T>) => A | PromiseLike<A>) | null, onrejected?: ((reason: unknown) => B | PromiseLike<B>) | null): Promise<A | B> {
    return this.execute().then(onfulfilled, onrejected);
  }
}

export interface PgRest {
  from(table: string): { select(columns: string): Query };
  rpc(fn: string, args?: Record<string, unknown>): Promise<PgRestResult>;
}

/** A supabase-js look-alike over one connector connection (see the file comment). */
export function pgRest(db: Queryable): PgRest {
  const runner = new Runner(db);
  return {
    from: (table: string) => ({ select: (columns: string) => new Query(runner, table, columns) }),
    async rpc(fn: string, args: Record<string, unknown> = {}) {
      let set: boolean;
      try {
        ident(fn);
        set = await runner.returnsSet(fn);
      } catch (e) {
        return { data: null, error: { message: (e as Error).message } };
      }
      const names = Object.keys(args);
      const call = `public.${ident(fn)}(${names.map((n, i) => `${ident(n)} => $${i + 1}`).join(", ")})`;
      const sql = set ? `select coalesce(json_agg(x), '[]'::json) as j from ${call} x` : `select to_json(${call}) as j`;
      return runner.run(sql, names.map((n) => args[n]));
    },
  };
}
