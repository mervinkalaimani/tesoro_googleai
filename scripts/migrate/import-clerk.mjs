// One-off: create every Neon auth.users row in Clerk (bcrypt hashes kept, so passwords still work),
// then store the Clerk id in auth.users.clerk_id. Safe to re-run: only rows without a clerk_id are sent.
//   node scripts/migrate/import-clerk.mjs [--dry] [--all]
// --all also re-sends users that already have a clerk_id and overwrites it: use it once when moving
// from the development Clerk instance to production (ids differ between instances).
//       (asks for the secret key, or reads CLERK_SECRET_KEY)
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import readline from "node:readline";

async function ask(q) { // hidden input
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  rl._writeToOutput = (t) => { if (t.includes(q)) process.stdout.write(t); };
  return new Promise((res) => rl.question(q, (a) => { rl.close(); process.stdout.write("\n"); res(a.trim()); }));
}

const dry = process.argv.includes("--dry");
const all = process.argv.includes("--all");
let key = process.env.CLERK_SECRET_KEY?.trim();
if (!key) try { key = readFileSync(".migration/clerk.key", "utf8").trim(); } catch {}
const db = process.env.NEON_URL || readFileSync(".migration/neon.url", "utf8").trim();
if (!dry && !key) key = await ask("Clerk secret key (sk_test_…, input hidden): ");
if (!dry && !key?.startsWith("sk_")) throw new Error(`That is not a secret key: got ${key ? `"${key.slice(0, 3)}…" (${key.length} chars)` : "nothing"}. It must start with sk_test_ or sk_live_ (not pk_).`);

const psql = (q) => execFileSync("psql", [db, "-At", "-c", q], { encoding: "utf8" }).trim();
const rows = JSON.parse(psql(`select coalesce(json_agg(r),'[]') from (
  select u.id, u.email, u.encrypted_password pw, u.created_at, t.first_name, t.last_name
  from auth.users u left join public.tesoro_users t on t.auth_uid = u.id
  where ${all ? "true" : "u.clerk_id is null"} and u.deleted_at is null order by u.created_at) r`));
console.log(`${rows.length} users to import${dry ? " (dry run: nothing sent)" : ""}`);
if (dry) process.exit(0);

async function clerk(path, init) {
  for (let i = 0; i < 5; i++) {
    const r = await fetch(`https://api.clerk.com/v1${path}`, { ...init, headers: { Authorization: `Bearer ${key}`, "content-type": "application/json" } });
    if (r.status !== 429) return { r, body: await r.json().catch(() => ({})) };
    await new Promise((s) => setTimeout(s, 1500 * (i + 1)));
  }
  throw new Error("rate limited");
}

let ok = 0, failed = 0;
for (const u of rows) {
  const body = { external_id: u.id, email_address: [u.email], first_name: u.first_name || undefined, last_name: u.last_name || undefined,
    created_at: new Date(u.created_at).toISOString(), skip_password_checks: true,
    ...(u.pw ? { password_digest: u.pw, password_hasher: "bcrypt" } : { skip_password_requirement: true }) };
  let { r, body: res } = await clerk("/users", { method: "POST", body: JSON.stringify(body) });
  if (!r.ok && res.errors?.[0]?.code === "form_identifier_exists") { // a re-run, or made by hand: link by email
    const f = await clerk(`/users?email_address=${encodeURIComponent(u.email)}`);
    if (f.body[0]) { r = { ok: true }; res = f.body[0]; }
  }
  if (!r.ok) { failed++; console.log(`FAIL ${u.email}: ${res.errors?.[0]?.long_message || r.status}`); continue; }
  psql(`update auth.users set clerk_id = '${res.id}' where id = '${u.id}'`);
  ok++;
}
console.log(`imported ${ok}, failed ${failed}`);
const left = psql("select count(*) from auth.users where clerk_id is null and deleted_at is null");
console.log(`${left} users still without a clerk_id`);
