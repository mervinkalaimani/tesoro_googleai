/**
 * What a casting says about itself on a page anyone can read.
 *
 * Kept away from the route because all of it is decisions rather than markup:
 * what the tab says, what a search result shows underneath it, which photo may
 * be published, and whether there is enough purchase history to quote a price
 * without quoting a person.
 */
import { inrPriceFull } from "@/lib/format";
import type { CatalogCar } from "@/lib/catalog";

/** What the database's public stats function returns, one row. */
export type CastingStats = {
  owners: number;
  copies: number;
  prices: number | null;
  paid_min: number | null;
  paid_max: number | null;
  last_seen: string | null;
};

const clean = (v: unknown): string => String(v ?? "").trim();

/** The casting's own name, falling back to make and model. */
export function castingName(c: Pick<CatalogCar, "name" | "make" | "model" | "variant">): string {
  return (
    clean(c.name) || [clean(c.make), clean(c.model), clean(c.variant)].filter(Boolean).join(" ")
  );
}

/**
 * The tab, and the blue line in a search result.
 *
 * Name first because that is what was typed into the search box; the brand and
 * the collector number after it, because two castings share a name often and a
 * number almost never.
 */
export function castingTitle(c: CatalogCar): string {
  const tail = [clean(c.brand), clean(c.assortment), clean(c.car_number)].filter(Boolean).join(" ");
  return [castingName(c), tail].filter(Boolean).join(" — ") + " | VIIV";
}

/**
 * The grey line under it. A sentence rather than a list of fields: a search
 * result is read, and "Yellow · Construction Vehicle · 2024" is not read.
 */
/** "a" or "an", by how the next word sounds as written. */
function article(word: string): "a" | "an" {
  return /^[aeiou]/i.test(word.trim()) ? "an" : "a";
}

export function castingDescription(c: CatalogCar): string {
  const name = castingName(c) || "This casting";
  const what = [clean(c.colour).toLowerCase(), clean(c.brand), clean(c.type)]
    .filter(Boolean)
    .join(" ");
  const series = clean(c.series);
  const number = clean(c.car_number);
  const year = clean(c.year);

  const subject = what || "die-cast model";
  const bits = [`${name} is ${article(subject)} ${subject}`];
  if (series) bits.push(`from the ${series} series`);
  if (number) bits.push(`numbered ${number}`);
  if (year) bits.push(`released in ${year}`);
  return `${bits.join(", ")}. Catalogued on VIIV.`;
}

/**
 * Whether a photo is ours to publish.
 *
 * Most of the catalogue's pictures were found on the die-cast wikis and stored
 * as links. Behind a login that is a bookmark; on an indexed page it is
 * somebody else's bandwidth serving somebody else's file. Only a copy on our
 * own storage goes out, and the backfill script is what makes copies.
 */
export function isPublishablePhoto(url: unknown): boolean {
  const u = clean(url);
  if (!u) return false;
  if (u.startsWith("/files/")) return true;
  try {
    return new URL(u).hostname.endsWith(".supabase.co");
  } catch {
    return false;
  }
}

/**
 * What the casting typically sold for: "₹300 – ₹1,250", or one figure when
 * everybody paid the same, or null when too few people have bought one.
 *
 * The database withholds the numbers below two independent buyers, so null here
 * means the page should fall back to the MRP instead — the maker's list price,
 * which is nobody's receipt.
 */
export function typicalPrice(s: CastingStats | null | undefined): string | null {
  if (!s || s.paid_min == null || s.paid_max == null || !s.prices) return null;
  if (s.paid_min === s.paid_max) return inrPriceFull(s.paid_min);
  return `${inrPriceFull(s.paid_min)} – ${inrPriceFull(s.paid_max)}`;
}

/** "over 4 purchases · last seen Apr 2026", the footnote under that figure. */
export function typicalPriceNote(s: CastingStats | null | undefined): string | null {
  if (!s || !s.prices) return null;
  const over = `over ${s.prices} ${s.prices === 1 ? "purchase" : "purchases"}`;
  return s.last_seen ? `${over} · last seen ${s.last_seen}` : over;
}

/** "3 collectors here own one", or null when nobody does. */
export function ownersLine(s: CastingStats | null | undefined): string | null {
  if (!s || !s.owners) return null;
  const who = `${s.owners} ${s.owners === 1 ? "collector" : "collectors"} here`;
  const copies = s.copies > s.owners ? ` — ${s.copies} copies between them` : "";
  return `${who} own${s.owners === 1 ? "s" : ""} one${copies}`;
}
