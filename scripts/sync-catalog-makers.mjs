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
 *   - maker_url      ← the car's product page on the maker's site
 *
 * A car on the site with no catalogue row gets one (make, model and year read
 * from the maker's title), and a pre-order the site now calls released is
 * marked released. A row whose number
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
const found = (c) => c && { item: c.item, desc: c.title, second: c.images[1] ?? null, url: c.url };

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

  const patch = {
    synced_at: new Date().toISOString(),
    synced_source: SOURCE,
    maker_url: found.url,
  };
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

// ---------------------------------------------------------------------------
// Cars on the site with no catalogue row get one. Sets, accessories and event
// exclusives (MGTS…, MGTAC…, …-BL2) are not cars and stay out. Make, model and
// year are read from the maker's title; colour, type and assortment are left
// for a person to fill in. The trigger on the table gives each row its id.
const MAKES = [
  "Alfa Romeo",
  "Aston Martin",
  "Land Rover",
  "Range Rover",
  "Mercedes-Benz",
  "Mercedes-AMG",
  "Red Bull Racing",
  "Western Star",

  "Abarth",
  "AMC",
  "AlphaTauri",
  "Eunos",
  "Mercedes-Maybach",
  "Red Bull",
  "Scania",
  "Toleman",
  "RB",
  "Acura",
  "Audi",
  "Bentley",
  "BMW",
  "Bugatti",
  "Cadillac",
  "Chevrolet",
  "Datsun",
  "Dodge",
  "Ducati",
  "Ferrari",
  "Ford",
  "Honda",

  "Hyundai",
  "Isuzu",
  "Jaguar",
  "Kenworth",
  "Lamborghini",
  "Lancia",
  "Lexus",
  "Lincoln",
  "Lotus",
  "Mazda",
  "McLaren",
  "Mitsubishi",
  "Nissan",
  "Pagani",

  "Peugeot",
  "Porsche",
  "Renault",
  "RUF",
  "Shelby",
  "Subaru",
  "Tesla",

  "Toyota",

  "Volkswagen",
  "Volvo",
];
const isCar = (c) =>
  /^MGT\d+(-BL)?$|^KHMG\d+$|^\d+\s*-\s*QZ/i.test(c.item) && !/\btent\b|figurine/i.test(c.title);
/** Catalogue key of a site car: the same keys plan() makes from a row. */
const siteKey = (c) => {
  const q = /^(\d+)\s*-\s*QZ/i.exec(c.item);
  if (q) return `Q${Number(q[1])}`;
  return c.item.toUpperCase().replace(/-BL$/, "");
};
const rowKey = (r) => {
  const p = plan(r);
  return !p ? null : p.kind === "qube" ? `Q${Number(p.number)}` : p.itemNo;
};

function newRow(c) {
  const name = c.title
    // Qube's blurb, "[ China Exclusive ]" notes, LHD/RHD notes, and the
    // film blurbs ("MINI GT proudly presents…", quotes) end the name.
    .split(
      /\s*QubeCarz™|\s*\[|\s+(?:LHD|RHD)\b|\s+MINI GT proudly|\s+[“"]|\s+Kaido House x MINI GT|\s+The\s|\s+Special model|\s+\/\/\//i,
    )[0]
    .replace(/^MGT\d+\s+/, "")
    .replace(/\s+/g, " ")
    .trim();
  // ponytail: the first make named in the title wins, and the model is the
  // word after it; a person corrects the odd one in the catalogue.
  let make = "";
  let at = Infinity;
  for (const m of MAKES) {
    const i = name.search(new RegExp(`(?<![a-z])${m.replace(/[-]/g, "\\-")}(?![a-z])`, "i"));
    if (i >= 0 && i < at) [make, at] = [m, i];
  }
  // As the catalogue files them: model is the word after the make, variant
  // the rest ("Nissan Skyline GT-R (R34) Kaido Works" → Skyline, GT-R (R34) Kaido Works).
  const [model = "", ...rest] = make ? name.slice(at + make.length).trim().split(" ") : [];
  const variant = rest.join(" ");
  // The tuner named in the title is the series, spelt as the catalogue has it;
  // series is part of the Car ID, so tuned cars don't crowd the plain ones.
  const series =
    [
      [/kaido/i, "Kaido House"],
      [/\bLB\b|liberty walk/i, "Liberty Walk"],
      [/pandem/i, "Pandem"],
      [/top secret/i, "Top Secret"],
      [/veilside/i, "Veilside"],
      [/\bHKS\b/i, "HKS"],
    ].find(([re]) => re.test(name))?.[1] ?? "";
  const qube = /^(\d+)\s*-\s*QZ/i.exec(c.item);
  return {
    car_id: "",
    brand: qube ? "Qube Carz" : "Mini GT",
    make,
    model,
    variant,
    series,
    name,
    car_number: qube ? String(Number(qube[1])) : c.item.replace(/^MGT0*|-BL$/gi, ""),
    year: /\b(19[3-9]\d|20[0-3]\d)\b/.exec(name)?.[1] ?? null,
    release_status: /pre/i.test(c.status) ? "Pre Order" : "Released",
    image_url: c.images[1] ?? c.images[0] ?? null,
    maker_url: c.url,
    synced_at: new Date().toISOString(),
    synced_source: SOURCE,
  };
}

if (!only) {
  const have = new Set();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from("tesoro_car_catalog")
      .select("brand,car_number")
      .in("brand", ["Mini GT", "Qube Carz"])
      .range(from, from + 999);
    if (error) throw error;
    data.forEach((r) => have.add(rowKey(r)));
    if (data.length < 1000) break;
  }
  report.added = [];
  for (const c of api.cars.filter(isCar).sort((a, b) => a.item.length - b.item.length)) {
    const k = siteKey(c);
    if (have.has(k)) continue; // already there, or its -BL twin was just added
    have.add(k);
    if (report.added.length >= limit) break;
    const row = newRow(c);
    report.added.push({ item: c.item, ...row });
    if (apply) {
      const { error } = await db.from("tesoro_car_catalog").insert(row);
      if (error) {
        report.added.pop();
        report.skipped.push({ car_id: "", name: row.name, why: `add failed: ${error.message}` });
      }
    }
  }

  // Rows synced before the product link was kept get it now, and nothing else.
  const byKey = new Map(api.cars.filter(isCar).map((c) => [siteKey(c), c]));
  const { data: linkless, error: le } = await db
    .from("tesoro_car_catalog")
    .select("car_id,brand,car_number")
    .in("brand", ["Mini GT", "Qube Carz"])
    .eq("synced_source", SOURCE)
    .is("maker_url", null);
  if (le) throw le;
  report.linked = [];
  for (const r of linkless) {
    const c = byKey.get(rowKey(r));
    if (!c) continue;
    report.linked.push(r.car_id);
    if (apply)
      await db.from("tesoro_car_catalog").update({ maker_url: c.url }).eq("car_id", r.car_id);
  }

  // A pre-order the site now calls released is released in the catalogue too.
  const released = new Set(api.cars.filter((c) => c.status === "Released").map(siteKey));
  const { data: pre } = await db
    .from("tesoro_car_catalog")
    .select("car_id,brand,name,car_number")
    .in("brand", ["Mini GT", "Qube Carz"])
    .eq("synced_source", SOURCE)
    .eq("release_status", "Pre Order");
  report.released = (pre ?? []).filter((r) => released.has(rowKey(r))).map((r) => r.car_id);
  if (apply && report.released.length)
    await db
      .from("tesoro_car_catalog")
      .update({ release_status: "Released" })
      .in("car_id", report.released);
}

const file = `sync-report-${apply ? "applied" : "dry-run"}.json`;
writeFileSync(file, JSON.stringify(report, null, 2));
const noPhoto = report.updated.filter((u) => u.noSecondImage).length;
console.log(
  `${report.updated.length} ${apply ? "updated" : "would update"} (${noPhoto} without a second picture), ` +
    `${report.skipped.length} skipped, ${report.added?.length ?? 0} ${apply ? "added" : "would add"}, ` +
    `${report.released?.length ?? 0} pre-orders now released, ${report.linked?.length ?? 0} given their product link. Report: ${file}`,
);
