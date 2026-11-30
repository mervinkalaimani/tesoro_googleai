/**
 * Fill catalogue cars from our maker-cars API, and mark them synced.
 *
 * Mini GT, Kaido House (sold by Mini GT, numbers like KHMG241) and Qube Carz
 * all live on minigt.tsm-models.com. scripts/extract-maker-cars.mjs reads that
 * site weekly into https://viiv.si/data/minigt-cars.json; this script reads
 * that API (MAKER_CARS_URL overrides it), finds each catalogue row's product
 * by item number, then:
 *
 *   - image_url      ← the second gallery picture (replaces what was there)
 *   - car_number     ← the item number, only when the row has none
 *   - colour         ← what follows the casting name in the maker's title,
 *                      only when the row has none
 *   - synced_at / synced_source ← so the app can show "Synced"
 *
 * It only touches rows that exist; it never adds cars. A row whose number
 * finds nothing, or finds a product that does not agree, is left alone and
 * listed in the report. The report also keeps every old value, which is the
 * undo.
 *
 *   node scripts/sync-catalog-makers.mjs                 # dry run, writes nothing
 *   node scripts/sync-catalog-makers.mjs --limit 10      # first ten rows only
 *   node scripts/sync-catalog-makers.mjs --only-new      # skip rows already synced (the fortnightly run)
 *   SUPABASE_SERVICE_ROLE_KEY=… node scripts/sync-catalog-makers.mjs --apply
 *
 * Run the migration that adds synced_at / synced_source first.
 *
 * BBR: the catalogue has no BBR rows, so there is nothing to update; add an
 * adapter here when it does.
 */
import { createClient } from "@supabase/supabase-js";
import { readFileSync, writeFileSync } from "node:fs";

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const onlyNew = args.includes("--only-new"); // the fortnightly run: skip rows already synced
const ci = args.indexOf("--cars"); // --cars ID,ID: only these catalogue ids
const only = ci >= 0 ? new Set(args[ci + 1].split(",")) : null;
const li = args.indexOf("--limit");
const limit = li >= 0 ? Number(args[li + 1]) || Infinity : Infinity;

const SOURCE = "minigt.tsm-models.com";

const url = process.env.SUPABASE_URL || "https://matekrbcflojjooswoha.supabase.co";
const key =
  process.env.SUPABASE_SERVICE_ROLE_KEY || "sb_publishable_t8mahOsDrNTnt-YeFGkgTA_ugnPJrpu";
if (apply && !process.env.SUPABASE_SERVICE_ROLE_KEY) {
  console.error("--apply needs SUPABASE_SERVICE_ROLE_KEY. Nothing was done.");
  process.exit(1);
}
const db = createClient(url, key);

// The cars come from our own API, filled weekly by scripts/extract-maker-cars.mjs;
// this script never visits the maker's site.
const API = process.env.MAKER_CARS_URL || "https://viiv.si/data/minigt-cars.json";
let api;
if (API.startsWith("http")) {
  const res = await fetch(API, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) {
    console.error(`${API} answered ${res.status}. Nothing was done.`);
    process.exit(1);
  }
  api = await res.json();
} else api = JSON.parse(readFileSync(API, "utf8")); // a local file, for testing
console.log(`${api.count} cars from ${API} (extracted ${api.extractedAt})`);
const byItem = new Map(api.cars.map((c) => [c.item.toUpperCase(), c]));
// Qube Carz items read "027 - QZ01401": the catalogue's number is the first part.
const byQube = new Map();
for (const c of api.cars) {
  const n = /^(\d+)\s*-\s*QZ/i.exec(c.item)?.[1];
  if (n && !byQube.has(n)) byQube.set(n, c);
}

const norm = (s) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** The shape the rest of this script used when it read pages itself. */
const found = (c) => c && { item: c.item, desc: c.title, second: c.images[1] ?? null };

// The site lists a blister release as MGT01250-BL, and an event exclusive of
// the same casting as -BL2. The plain number wins; -BL is the fallback;
// -BL2 and the rest are somebody else's car.
const findByItemNo = (itemNo) => found(byItem.get(itemNo) ?? byItem.get(`${itemNo}-BL`));
const qube = (number) => found(byQube.get(number));

/** The item number to look for, and the car_number it implies. */
function plan(row) {
  const n = (row.car_number || "").trim();
  if (row.brand === "Qube Carz") return /^\d+$/.test(n) ? { kind: "qube", number: n } : null;
  if (/^KHMG\d+$/i.test(n))
    return { kind: "item", itemNo: n.toUpperCase(), number: n.toUpperCase() };
  if (/^\d+$/.test(n)) return { kind: "item", itemNo: `MGT${n.padStart(5, "0")}`, number: n };
  return null;
}

async function rows() {
  const out = [];
  for (let from = 0; ; from += 1000) {
    let q = db
      .from("tesoro_car_catalog")
      .select("car_id,brand,name,colour,car_number,image_url")
      .in("brand", ["Mini GT", "Qube Carz"]);
    if (onlyNew) q = q.is("synced_at", null);
    const { data, error } = await q.order("car_id").range(from, from + 999);
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) break;
  }
  return out;
}

const report = { when: new Date().toISOString(), apply, updated: [], skipped: [] };
const all = (await rows()).filter((r) => !only || only.has(r.car_id)).slice(0, limit);
console.log(
  `${all.length} catalogue rows (Mini GT, Kaido House, Qube Carz). ${apply ? "APPLYING" : "dry run"}`,
);

for (const row of all) {
  const p = plan(row);
  if (!p) {
    report.skipped.push({ car_id: row.car_id, name: row.name, why: "no usable item number" });
    continue;
  }
  const found = p.kind === "qube" ? qube(p.number) : findByItemNo(p.itemNo);
  if (!found) {
    report.skipped.push({ car_id: row.car_id, name: row.name, why: "not found on the site" });
    continue;
  }
  // The number alone could point at a different car if the site reused it:
  // at least one word of the catalogue name must appear in the maker's title.
  const words = norm(row.name)
    .split(" ")
    .filter((w) => w.length > 2);
  const title = norm(found.desc);
  if (words.length && !words.some((w) => title.includes(w))) {
    report.skipped.push({
      car_id: row.car_id,
      name: row.name,
      why: `title disagrees: "${found.desc}"`,
    });
    continue;
  }

  const patch = { synced_at: new Date().toISOString(), synced_source: SOURCE };
  if (found.second) patch.image_url = found.second;
  if (!row.car_number) patch.car_number = p.number;
  if (
    !row.colour &&
    norm(found.desc).startsWith(norm(row.name)) &&
    norm(found.desc) !== norm(row.name)
  ) {
    patch.colour = found.desc.slice(row.name.length).trim();
  }
  report.updated.push({
    car_id: row.car_id,
    name: row.name,
    before: { image_url: row.image_url, car_number: row.car_number, colour: row.colour },
    after: patch,
    noSecondImage: !found.second,
  });
  if (apply) {
    const { error } = await db.from("tesoro_car_catalog").update(patch).eq("car_id", row.car_id);
    if (error) {
      console.error(`${row.car_id}: ${error.message}`);
      report.skipped.push({
        car_id: row.car_id,
        name: row.name,
        why: `write failed: ${error.message}`,
      });
      report.updated.pop();
    }
  }
}

const file = `sync-report-${apply ? "applied" : "dry-run"}.json`;
writeFileSync(file, JSON.stringify(report, null, 2));
const noPhoto = report.updated.filter((u) => u.noSecondImage).length;
console.log(
  `${report.updated.length} ${apply ? "updated" : "would update"} (${noPhoto} without a second picture), ` +
    `${report.skipped.length} skipped. Report: ${file}`,
);
