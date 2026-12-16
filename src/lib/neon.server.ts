/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Server-side access to Neon, R2 and Clerk.
 *
 * `adminDb()` answers the same calls the Supabase service-role client did
 * (`from().select().eq()…`, `rpc()`, `storage`, `auth.getUser`) so the routes
 * that used it read the same. It connects as the table owner, which bypasses
 * row-level security — treat it exactly like the old service-role key.
 */
import { neon } from "@neondatabase/serverless";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { PUBLISHABLE_KEY } from "@/lib/clerk";

type Row = Record<string, unknown>;
type Err = { message: string; code?: string } | null;

const env = (k: string) => {
  const v = process.env[k]?.trim();
  return v && v !== "[SENSITIVE]" ? v : undefined;
};

let _sql: ReturnType<typeof neon<false, true>> | undefined;
export function sql(text: string, params: unknown[] = []) {
  const url = env("DATABASE_URL");
  if (!url) throw new Error("DATABASE_URL is not set");
  _sql ??= neon(url, { fullResults: true });
  return _sql.query(text, params);
}

// ── Clerk ───────────────────────────────────────────────────────────────────

/** pk_test_<base64 of "<frontend-api-host>$"> → that host. */
function clerkHost(): string {
  const pk = env("CLERK_PUBLISHABLE_KEY") || env("VITE_CLERK_PUBLISHABLE_KEY") || PUBLISHABLE_KEY;
  return atob(pk.split("_").slice(2).join("_")).replace(/\$$/, "");
}

let _jwks: ReturnType<typeof createRemoteJWKSet> | undefined;

/** The Clerk user id (`sub`) inside a verified session token, or null. */
export async function verifyClerk(token: string): Promise<string | null> {
  try {
    _jwks ??= createRemoteJWKSet(new URL(`https://${clerkHost()}/.well-known/jwks.json`));
    const { payload } = await jwtVerify(token, _jwks);
    return typeof payload.sub === "string" ? payload.sub : null;
  } catch (e) {
    console.warn("[clerk] session token rejected:", (e as Error).message);
    return null;
  }
}

/** The app's uuid for a Clerk user, from the link import-clerk.mjs and /api/auth/sync keep. */
export async function uidForClerk(clerkId: string): Promise<string | null> {
  const r = await sql("select id from auth.users where clerk_id = $1 and deleted_at is null", [
    clerkId,
  ]);
  return (r.rows[0]?.id as string | undefined) ?? null;
}

export async function clerkApi<T>(path: string): Promise<T> {
  const key = env("CLERK_SECRET_KEY");
  if (!key) throw new Error("CLERK_SECRET_KEY is not set");
  const res = await fetch(`https://api.clerk.com/v1${path}`, {
    headers: { authorization: `Bearer ${key}` },
  });
  if (!res.ok) throw new Error(`Clerk ${path}: ${res.status}`);
  return (await res.json()) as T;
}

// ── R2 ──────────────────────────────────────────────────────────────────────

type R2 = {
  put(key: string, body: ArrayBuffer | Uint8Array | Blob | ReadableStream, o?: unknown): Promise<unknown>;
  get(key: string): Promise<{ body: ReadableStream; httpEtag: string; httpMetadata?: { contentType?: string } } | null>;
  delete(key: string | string[]): Promise<void>;
};

/** The FILES bucket binding (wrangler.jsonc). Only exists inside a Worker. */
export async function files(): Promise<R2> {
  try {
    const mod = (await import(/* @vite-ignore */ "cloudflare:workers" as string)) as {
      env: { FILES?: R2 };
    };
    if (mod.env.FILES) return mod.env.FILES;
  } catch {
    /* not running in a Worker */
  }
  throw new Error("The FILES R2 binding is missing — run on Cloudflare (wrangler dev) to use files.");
}

export const BUCKETS = ["car-photos", "avatars"] as const;
export const publicUrl = (bucket: string, path: string) => `/files/${bucket}/${path}`;

const storage = {
  from: (bucket: string) => ({
    async upload(
      path: string,
      body: ArrayBuffer | Uint8Array | Blob,
      opts?: { contentType?: string },
    ) {
      try {
        await (await files()).put(`${bucket}/${path}`, body, {
          httpMetadata: { contentType: opts?.contentType || "application/octet-stream" },
        });
        return { data: { path }, error: null as Err };
      } catch (e) {
        return { data: null, error: { message: (e as Error).message } as Err };
      }
    },
    getPublicUrl: (path: string) => ({ data: { publicUrl: publicUrl(bucket, path) } }),
    async remove(paths: string[]) {
      try {
        await (await files()).delete(paths.map((p) => `${bucket}/${p}`));
        return { data: paths, error: null as Err };
      } catch (e) {
        return { data: null, error: { message: (e as Error).message } as Err };
      }
    },
  }),
};

// ── PostgREST-shaped queries over SQL ───────────────────────────────────────

const q = (id: string) => `"${id.replace(/"/g, '""')}"`;
const bare = (s: string) => s.trim().replace(/^"(.*)"$/, "$1").replace(/""/g, '"');

/** Splits on commas that are not inside double quotes. */
function split(s: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (const ch of s) {
    if (ch === '"') quoted = !quoted;
    if (ch === "," && !quoted) {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out;
}

const colList = (s: string) =>
  split(s)
    .map((c) => (c.trim() === "*" ? "*" : q(bare(c))))
    .join(", ");

class Query implements PromiseLike<{ data: any; error: Err; count: number | null }> {
  private op: "select" | "insert" | "update" | "delete" = "select";
  private cols = "*";
  private body: Row = {};
  private wh: string[] = [];
  private args: unknown[] = [];
  private returning = false;
  private single = false;
  private max?: number;
  private wantCount = false;

  constructor(private table: string) {}

  private p(v: unknown) {
    this.args.push(v);
    return `$${this.args.length}`;
  }
  private lit(v: unknown) {
    if (v === null || v === "null") return "null";
    if (v === true || v === "true") return "true";
    if (v === false || v === "false") return "false";
    throw new Error(`is: unsupported value ${String(v)}`);
  }

  select(c = "*") {
    if (this.op !== "select") this.returning = true;
    this.cols = colList(c);
    return this;
  }
  insert(r: Row) {
    this.op = "insert";
    this.body = r;
    return this;
  }
  update(r: Row, o?: { count?: string }) {
    this.op = "update";
    this.body = r;
    this.wantCount = Boolean(o?.count);
    return this;
  }
  delete() {
    this.op = "delete";
    return this;
  }
  eq(c: string, v: unknown) {
    this.wh.push(`${q(c)} = ${this.p(v)}`);
    return this;
  }
  in(c: string, vs: unknown[]) {
    this.wh.push(`${q(c)} = any(${this.p(vs)})`);
    return this;
  }
  is(c: string, v: unknown) {
    this.wh.push(`${q(c)} is ${this.lit(v)}`);
    return this;
  }
  not(c: string, op: string, v: unknown) {
    if (op !== "is") throw new Error(`not: unsupported operator ${op}`);
    this.wh.push(`${q(c)} is not ${this.lit(v)}`);
    return this;
  }
  ilike(c: string, v: string) {
    this.wh.push(`${q(c)} ilike ${this.p(v)}`);
    return this;
  }
  /** `col.eq.v,"Col Name".ilike.v` — the PostgREST or() syntax, for the ops used here. */
  or(spec: string) {
    const parts = split(spec).map((s) => {
      const m = /^("(?:[^"]|"")*"|\w+)\.(eq|ilike|is)\.([\s\S]*)$/.exec(s.trim());
      if (!m) throw new Error(`or: cannot read "${s}"`);
      const [, col, op, v] = m;
      if (op === "is") return `${q(bare(col))} is ${this.lit(v)}`;
      return `${q(bare(col))} ${op === "eq" ? "=" : "ilike"} ${this.p(v)}`;
    });
    this.wh.push(`(${parts.join(" or ")})`);
    return this;
  }
  limit(n: number) {
    this.max = n;
    return this;
  }
  maybeSingle() {
    this.single = true;
    return this;
  }

  private build(): string {
    const where = this.wh.length ? ` where ${this.wh.join(" and ")}` : "";
    const ret = this.returning ? ` returning ${this.cols}` : "";
    const t = q(this.table);
    if (this.op === "select")
      return `select ${this.cols} from ${t}${where}${this.max ? ` limit ${this.max}` : ""}`;
    if (this.op === "insert") {
      const keys = Object.keys(this.body);
      return `insert into ${t} (${keys.map(q).join(", ")}) values (${keys.map((k) => this.p(this.body[k])).join(", ")})${ret}`;
    }
    if (!where) throw new Error(`${this.op} on ${this.table} needs a filter`);
    if (this.op === "update") {
      const sets = Object.keys(this.body).map((k) => `${q(k)} = ${this.p(this.body[k])}`);
      return `update ${t} set ${sets.join(", ")}${where}${ret}`;
    }
    return `delete from ${t}${where}${ret}`;
  }

  then<R1, R2>(
    ok?: ((v: { data: any; error: Err; count: number | null }) => R1 | PromiseLike<R1>) | null,
    bad?: ((e: unknown) => R2 | PromiseLike<R2>) | null,
  ): Promise<R1 | R2> {
    const run = async () => {
      try {
        const text = this.build();
        const r = await sql(text, this.args);
        const rows = r.rows as Row[];
        const shaped = this.op === "select" || this.returning;
        return {
          data: shaped ? (this.single ? (rows[0] ?? null) : rows) : null,
          error: null as Err,
          count: this.wantCount ? (r.rowCount ?? rows.length) : null,
        };
      } catch (e) {
        const err = e as { message: string; code?: string };
        return { data: null, error: { message: err.message, code: err.code } as Err, count: null };
      }
    };
    return run().then(ok, bad);
  }
}

/** Same gate as the old service client: this is the privileged path. */
export function adminDb() {
  return {
    from: (table: string) => new Query(table),
    async rpc(fn: string, args: Record<string, unknown> = {}) {
      if (!/^[a-z_][a-z0-9_]*$/.test(fn)) return { data: null, error: { message: "bad function name" } as Err };
      const names = Object.keys(args);
      const call = `${q(fn)}(${names.map((n, i) => `${q(n)} := $${i + 1}`).join(", ")})`;
      try {
        const r = await sql(`select to_jsonb(${call}) as r`, names.map((n) => args[n]));
        return { data: (r.rows[0] as Row | undefined)?.r ?? null, error: null as Err };
      } catch (e) {
        return { data: null, error: { message: (e as Error).message, code: (e as { code?: string }).code } as Err };
      }
    },
    storage,
    auth: {
      /** Who a Clerk session token belongs to, as the app's uuid. */
      async getUser(token: string) {
        const sub = await verifyClerk(token);
        const id = sub ? await uidForClerk(sub) : null;
        return id
          ? { data: { user: { id } }, error: null as Err }
          : { data: { user: null }, error: { message: "invalid token" } as Err };
      },
    },
  };
}
