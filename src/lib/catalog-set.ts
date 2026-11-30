import { sameCasting, type CatalogCar } from "@/lib/catalog";
import { formatDayMonthYear } from "@/lib/format";

/**
 * Which cars come out together, as a set.
 *
 * Nothing in the catalogue says "set" outright, so it is read from what each
 * maker already prints, strongest first:
 *   - a Case / Mix the entry carries, which is the collector's own word for it;
 *   - a release date, which is how Mini GT and Kaido House drop: one dated
 *     batch, bought as a pre-order;
 *   - a series and its sub-series, which is how a Premium comes: Car Culture
 *     "Power Trip", five cars to a card back;
 *   - a series whose cars are numbered out of a small total ("6/6"), which is
 *     how Majorette's JDM Legends says it is a set of six.
 * Anything that says none of these is not in a set, and gets no picker.
 */
export type SetFields = Pick<
  CatalogCar,
  "brand" | "series" | "sub_series" | "case_number" | "expected_date" | "car_number"
>;

const norm = (v?: string | null) => (v || "").trim().toLowerCase();

/** The set a car belongs to, as a key to compare and a name to show. */
export function setOf(c: Partial<SetFields>): { key: string; label: string } | null {
  const brand = norm(c.brand);
  if (!brand) return null;
  const mix = (c.case_number || "").trim();
  if (mix) return { key: `case|${brand}|${norm(mix)}`, label: mix };
  const on = (c.expected_date || "").trim();
  if (on) return { key: `date|${brand}|${on}`, label: `${c.brand} · ${formatDayMonthYear(on)}` };
  const series = (c.series || "").trim();
  const sub = (c.sub_series || "").trim();
  if (series && sub)
    return { key: `sub|${brand}|${norm(series)}|${norm(sub)}`, label: `${series} · ${sub}` };
  const of = /^\s*\d+\s*\/\s*(\d+)\s*$/.exec(c.car_number || "")?.[1];
  // Out of 12 or fewer is a set; out of 250 is a mainline's place in its year.
  if (series && of && Number(of) <= 12)
    return { key: `num|${brand}|${norm(series)}|${of}`, label: series };
  return null;
}

/**
 * A car's name with the year and the punctuation taken off: "'84 Ford Mustang
 * SVO" and "1984 Ford Mustang SVO" are one car, filed twice, and a set of five
 * must not read as ten because of it.
 */
const nameKey = (c: CatalogCar) =>
  `${c.make} ${c.model} ${c.variant || ""}`
    .toLowerCase()
    .replace(/^\s*(?:'\d{2}|\d{4})\s+/, "")
    .replace(/[^a-z0-9]/g, "");

/** The same car, however it was spelled: equal names, or one the start of the other. */
const sameCar = (a: CatalogCar, b: CatalogCar) => {
  if (sameCasting(a, b)) return true;
  const x = nameKey(a);
  const y = nameKey(b);
  return x.length > 2 && y.length > 2 && (x.startsWith(y) || y.startsWith(x));
};

/** One car of the set, with every catalogue id it has been filed under. */
export type SetMate = { car: CatalogCar; ids: string[] };

/**
 * The other cars in the same set: one row per car (a Blister and its Box, or a
 * car filed twice, are one), never the car itself, never a box of several.
 *
 * `me` is the casting being added, when the catalogue has it. The row that
 * stands for a car is its numbered entry, the one with a photograph; the
 * others ride along in `ids` so "you already have it" still finds it.
 */
export function setMates(
  catalog: CatalogCar[],
  set: { key: string },
  me: CatalogCar | null,
): SetMate[] {
  const out: SetMate[] = [];
  for (const c of catalog) {
    if (c.is_multipack || setOf(c)?.key !== set.key) continue;
    if (me && (c.car_id === me.car_id || sameCar(me, c))) continue;
    const at = out.find((o) => sameCar(o.car, c));
    if (!at) {
      out.push({ car: c, ids: [c.car_id] });
      continue;
    }
    at.ids.push(c.car_id);
    const score = (x: CatalogCar) =>
      (x.car_number ? 2 : 0) +
      (x.image_url ? 1 : 0) +
      (me && norm(x.assortment) === norm(me.assortment) ? 1 : 0);
    if (score(c) > score(at.car)) at.car = c;
  }
  return out;
}
