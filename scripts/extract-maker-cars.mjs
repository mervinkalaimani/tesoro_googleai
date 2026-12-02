/**
 * Read every product on minigt.tsm-models.com (Mini GT, Kaido House, Qube Carz)
 * into public/data/minigt-cars.json, which the site then serves as
 *
 *   https://viiv.si/data/minigt-cars.json
 *
 * Touches no database: scripts/sync-catalog-makers.mjs reads this file to
 * feed the catalogue. Runs weekly from .github/workflows/maker-extract.yml.
 *
 *   node scripts/extract-maker-cars.mjs              # new and pre-order cars (whole site the first time)
 *   node scripts/extract-maker-cars.mjs --pages 2    # first two listing pages only
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const SITE = "https://minigt.tsm-models.com";
const OUT = "public/data/minigt-cars.json";
const args = process.argv.slice(2);
const pi = args.indexOf("--pages");
const maxPages = pi >= 0 ? Number(args[pi + 1]) || Infinity : Infinity;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(path) {
  for (let t = 0; t < 4; t++) {
    try {
      const res = await fetch(`${SITE}/index.php?${path}`, {
        headers: { "user-agent": "Mozilla/5.0 (viiv catalogue sync)" },
        signal: AbortSignal.timeout(60_000),
      });
      if (res.ok) {
        const h = await res.text();
        await sleep(600); // two requests a second at most: it is somebody's shop
        // The site sometimes answers with a bare shell page; that is a retry.
        if (h.includes("Item No.") || path.includes("product-list")) return h;
      }
    } catch {
      /* retry */
    }
    await sleep(2000 * (t + 1));
  }
  return null;
}

// What the maker's titles use; anything else is left as written.
const ENTITIES = {
  nbsp: " ",
  amp: "&",
  quot: '"',
  ndash: "–",
  mdash: "—",
  rsquo: "’",
  lsquo: "‘",
  ldquo: "“",
  rdquo: "”",
  trade: "™",
  reg: "®",
  times: "×",
  acute: "´",
  aacute: "á",
  eacute: "é",
  euml: "ë",
  uuml: "ü",
  atilde: "ã",
};
const text = (h) =>
  h
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(n))
    .replace(/&([a-z]+);/gi, (e, n) => ENTITIES[n] ?? e)
    .replace(/\s+/g, " ")
    .trim();

/** One product page, reduced to what the catalogue uses. */
function parseDetail(h) {
  const flat = text(h);
  const item = /Item No\.\s*(.+?)\s+Scale\b/.exec(flat)?.[1]?.trim() ?? "";
  const marque = /\bMarque\s+(.+?)\s+Status\b/.exec(flat)?.[1]?.trim() ?? "";
  const status = /\bStatus\s+(.+?)\s+Description\b/.exec(flat)?.[1]?.trim() ?? "";
  const title = (
    /Description\s+(.+?)\s+(?:Categories|Select Categories)\b/.exec(flat)?.[1]?.trim() ?? ""
  ).slice(0, 400);
  // Gallery: the cover first, then the extras in page order. Only what comes
  // before "Item No." is the gallery: after it are other products' thumbnails.
  const head = h.slice(0, Math.max(0, h.indexOf("Item No.")));
  const images = [
    ...new Set(
      [
        ...head.matchAll(
          /src="(upload\/(?:picfile|picfile_list|mini_gt\/products_gif\/product_pic_big)\/[^"]+)"/g,
        ),
      ].map((m) => `${SITE}/${m[1]}`),
    ),
  ];
  return { item, marque, status, title, images };
}

// The site can take 20-45 s a page, so only what may have changed is read:
// products not in the file yet, and ones not yet "Released" (pre-orders gain
// pictures and change status). The listing is newest first, so the walk stops
// after three pages that hold nothing to read. The first run reads it all.
const known = new Map(
  existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")).cars.map((c) => [String(c.id), c]) : [],
);
const stale = (id) =>
  !known.has(id) || known.get(id).status !== "Released" || !known.get(id).images.length;

function save() {
  const cars = [...known.values()].sort((a, b) => b.id - a.id);
  mkdirSync("public/data", { recursive: true });
  writeFileSync(
    OUT,
    JSON.stringify(
      { source: SITE, extractedAt: new Date().toISOString(), count: cars.length, cars },
      null,
      1,
    ) + "\n",
  );
  return cars.length;
}

let read = 0;
let failed = 0;
for (let p = 1, quiet = 0, empty = 0; p <= maxPages && quiet < 3 && empty < 3; p++) {
  const l = await get(`action=product-list&p=${p}`);
  const ids = l ? [...new Set([...l.matchAll(/product-detail&id=(\d+)/g)].map((m) => m[1]))] : [];
  empty = ids.length ? 0 : empty + 1;
  const todo = ids.filter(stale);
  quiet = ids.length && !todo.length ? quiet + 1 : 0;
  for (const id of todo) {
    const d = await get(`action=product-detail&id=${id}`);
    const c = d && parseDetail(d);
    if (!c?.item) {
      failed++;
      continue;
    }
    known.set(id, {
      id: Number(id),
      url: `${SITE}/index.php?action=product-detail&id=${id}`,
      ...c,
    });
    read++;
  }
  save(); // a run cut short keeps what it read, and the next one carries on
  console.log(`page ${p}: ${ids.length} listed, ${todo.length} read`);
}

console.log(`${save()} cars in ${OUT}: ${read} read this run, ${failed} pages failed`);
