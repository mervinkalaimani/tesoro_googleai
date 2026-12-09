import type { Diecast } from "@/lib/types";

/**
 * -----------------------------------------------------------------------------
 * Tesoro Car Catalog ID
 *
 *   BBMMmm-AA-SSss-N          e.g. 0F1406-01-0E02-1
 *   Brand Make Model - Assortment - Series SubSeries - Copy
 *
 * Crockford base-32 (0-9 A-Z without I, L, O, U). Every part is two characters
 * (up to 1,023), Copy one (up to 31). Codes start at 01 in the order a value
 * first reached the catalogue, and a blank value is always 00. Model is
 * numbered within its make, series within its brand, sub series within its
 * brand and series. Copy tells apart castings that share all six (a different
 * colour, car number or price).
 *
 * A value keeps its code for good: the codes are recorded in
 * tesoro_catalog_codes when a catalogue entry is added, and read back from
 * there. Codes that have not reached the table yet — a car added moments ago,
 * or one earlier in the same batch — are read out of the IDs already assigned.
 * The database resolves any ID not in this form on insert, so an out-of-date
 * app still files its cars correctly.
 *
 * The ID does not change when an admin later corrects a catalogue entry.
 * -----------------------------------------------------------------------------
 */

export type CarIdFields = {
  brand?: string | null;
  make?: string | null;
  model?: string | null;
  assortment?: string | null;
  series?: string | null;
  subSeries?: string | null;
  carNumber?: string | null;
  mrp?: number | string | null;
  variant?: string | null;
  colour?: string | null;
};

export type CatalogCodeKind = "brand" | "make" | "model" | "assortment" | "series" | "sub_series";

export type CatalogCodeRow = {
  kind: CatalogCodeKind;
  parent_key: string;
  value_key: string;
  code: number;
};

/** A catalogue entry as far as IDs are concerned. */
export type CatalogIdEntry = {
  car_id: string;
  brand: string;
  make: string;
  model: string;
  assortment: string;
  series: string;
  sub_series: string;
  car_number: string;
  mrp: number;
  variant?: string;
  colour?: string;
  /** Every colour the casting is known in; the entry's own is the first. */
  colours?: string[];
};

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

const CAR_ID_PATTERN =
  /^[0-9A-HJKMNP-TV-Z]{6}-[0-9A-HJKMNP-TV-Z]{2}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]$/;

/** Where each part sits in the ID, in slot order; the last is Copy. */
const PARTS: [start: number, length: number][] = [
  [0, 2],
  [2, 2],
  [4, 2],
  [7, 2],
  [10, 2],
  [12, 2],
  [15, 1],
];

const MAX_CODE = 1023;
const MAX_COPY = 31;

const encode = (n: number, width: number) => {
  let out = "";
  for (let i = 0; i < width; i++) {
    out = ALPHABET[n % 32] + out;
    n = Math.floor(n / 32);
  }
  return out;
};

const decode = (s: string) => [...s].reduce((n, ch) => n * 32 + ALPHABET.indexOf(ch), 0);

const norm = (v: unknown) =>
  String(v ?? "")
    .trim()
    .toLowerCase();

/** The code lookups for one car: kind, the scope it is numbered in, and its value. */
function slotsFor(car: CarIdFields): [CatalogCodeKind, string, string][] {
  const brand = norm(car.brand);
  const make = norm(car.make);
  const series = norm(car.series);
  return [
    ["brand", "", brand],
    ["make", "", make],
    ["model", make, norm(car.model)],
    ["assortment", "", norm(car.assortment)],
    ["series", brand, series],
    ["sub_series", `${brand}|${series}`, norm(car.subSeries)],
  ];
}

type CodeIndex = {
  byValue: Map<string, number>;
  used: Map<string, Set<number>>;
};

const scopeKey = (kind: string, parent: string) => `${kind}${parent}`;
const valueKey = (kind: string, parent: string, value: string) => `${kind}${parent}${value}`;

function emptyIndex(): CodeIndex {
  return { byValue: new Map(), used: new Map() };
}

function addCode(index: CodeIndex, kind: string, parent: string, value: string, code: number) {
  if (!value || code <= 0) return;
  const vk = valueKey(kind, parent, value);
  const sk = scopeKey(kind, parent);
  const used = index.used.get(sk) ?? new Set<number>();
  // First writer wins, as in the table: a value keeps the code it has, and a
  // code already held by another value is not handed out twice.
  if (index.byValue.has(vk) || used.has(code)) return;
  index.byValue.set(vk, code);
  used.add(code);
  index.used.set(sk, used);
}

function parseCarId(id: string | null | undefined): number[] | null {
  const v = (id ?? "").trim().toUpperCase();
  if (!CAR_ID_PATTERN.test(v)) return null;
  return PARTS.map(([start, length]) => decode(v.slice(start, start + length)));
}

/** Reads the codes out of an assigned ID, against the car it belongs to. */
function addFromId(index: CodeIndex, id: string, car: CarIdFields) {
  const codes = parseCarId(id);
  if (!codes) return;
  slotsFor(car).forEach(([kind, parent, value], i) =>
    addCode(index, kind, parent, value, codes[i]),
  );
}

// ---------------------------------------------------------------------------
// What the app knows: the code table, the catalogue, and IDs assigned since.

let tableCodes: CatalogCodeRow[] = [];
let catalogEntries: CatalogIdEntry[] = [];
const pending: { id: string; car: CarIdFields }[] = [];
let baseIndex: CodeIndex | null = null;

const entryFields = (c: CatalogIdEntry): CarIdFields => ({
  brand: c.brand,
  make: c.make,
  model: c.model,
  assortment: c.assortment,
  series: c.series,
  subSeries: c.sub_series,
  carNumber: c.car_number,
  mrp: c.mrp,
  variant: c.variant,
  colour: c.colour,
});

function getBaseIndex(): CodeIndex {
  if (baseIndex) return baseIndex;
  const index = emptyIndex();
  for (const row of tableCodes) {
    addCode(index, row.kind, row.parent_key, row.value_key, row.code);
  }
  for (const c of catalogEntries) addFromId(index, c.car_id, entryFields(c));
  for (const p of pending) addFromId(index, p.id, p.car);
  baseIndex = index;
  return index;
}

/** The codes as recorded in tesoro_catalog_codes. */
export function setCatalogCodes(rows: CatalogCodeRow[]) {
  tableCodes = rows;
  baseIndex = null;
  resolved = new WeakMap();
}

/** The catalogue as last loaded or saved. */
export function setCatalogIdEntries(entries: CatalogIdEntry[]) {
  catalogEntries = entries;
  baseIndex = null;
  resolved = new WeakMap();
}

/** An ID just given to a car, so the next one cannot claim the same codes. */
export function registerCarId(id: string, car: CarIdFields) {
  if (!parseCarId(id)) return;
  if (pending.some((p) => p.id === id)) return;
  pending.push({ id, car });
  if (baseIndex) addFromId(baseIndex, id, car);
}

// ---------------------------------------------------------------------------

/**
 * The ID a new catalogue entry would get. Pure: nothing is recorded, so it is
 * safe to call while a form is being typed into. `others` are cars whose IDs
 * count as taken too — the rest of a batch, or the collection being added to.
 */
export function generateCatalogCarId(
  car: CarIdFields,
  others: { id: string; car: CarIdFields }[] = [],
): string {
  const base = getBaseIndex();
  let index = base;
  if (others.length) {
    index = {
      byValue: new Map(base.byValue),
      used: new Map([...base.used].map(([k, v]) => [k, new Set(v)])),
    };
    for (const o of others) addFromId(index, o.id, o.car);
  }

  const codes = slotsFor(car).map(([kind, parent, value]) => {
    if (!value) return 0;
    const known = index.byValue.get(valueKey(kind, parent, value));
    if (known) return known;
    const used = index.used.get(scopeKey(kind, parent));
    const next = used && used.size ? Math.max(...used) + 1 : 1;
    if (next > MAX_CODE) throw new Error(`No ${kind} codes left for a new car ID`);
    return next;
  });

  const [brand, make, model, assortment, series, subSeries] = codes.map((c) => encode(c, 2));
  const prefix = `${brand}${make}${model}-${assortment}-${series}${subSeries}`;
  let copy = 0;
  const taken = [
    ...catalogEntries.map((c) => c.car_id),
    ...pending.map((p) => p.id),
    ...others.map((o) => o.id),
  ];
  for (const id of taken) {
    const upper = (id ?? "").trim().toUpperCase();
    if (upper.startsWith(`${prefix}-`) && CAR_ID_PATTERN.test(upper)) {
      copy = Math.max(copy, decode(upper.slice(prefix.length + 1)));
    }
  }
  if (copy + 1 > MAX_COPY) throw new Error("No copy numbers left for this car ID");
  return `${prefix}-${encode(copy + 1, 1)}`;
}

/**
 * True for an ID the app minted as a temporary placeholder rather than one that carries
 * real catalog meaning.
 */
export function isPlaceholderId(id: string | undefined | null): boolean {
  const v = (id ?? "").trim();
  return (
    v === "" ||
    /^user-/i.test(v) ||
    /^car-/i.test(v) ||
    /^guest-/i.test(v) ||
    /^temp-/i.test(v) ||
    /^draft-/i.test(v)
  );
}

/** Checks if a string is a catalogue Car ID in the coded base-32 form. */
export function isCatalogCarId(id: string | undefined | null): boolean {
  return parseCarId(id) !== null;
}

/**
 * A field, reduced to what it says rather than how it was typed.
 *
 * "Hot Wheels" and "Hotwheels" are one brand, and the catalogue holds 713
 * entries spelled the first way while a spreadsheet exported last week spells
 * them the second. Comparing the strings meant every one of those rows failed
 * to find the casting it plainly is, and filed another.
 */
const key = (v: unknown) => norm(v).replace(/[^a-z0-9]+/g, "");

/**
 * Whether a field distinguishes two castings.
 *
 * Only when both sides state it. A column nobody filled in is not evidence of
 * a different car — it is the absence of evidence, and treating it as a
 * difference is what turns one casting into two.
 */
const agrees = (a: unknown, b: unknown) => {
  const x = key(a);
  const y = key(b);
  return !x || !y || x === y;
};

/**
 * The spine is brand, make and model: get one of those wrong and it is a
 * different car. Everything else only argues when it has something to say.
 */
const sameCasting = (a: CarIdFields, b: CarIdFields) =>
  key(a.brand) === key(b.brand) &&
  key(a.make) === key(b.make) &&
  key(a.model) === key(b.model) &&
  agrees(a.assortment, b.assortment) &&
  agrees(a.series, b.series) &&
  agrees(a.subSeries, b.subSeries) &&
  agrees(a.carNumber, b.carNumber) &&
  // Colour, and it argues the same way everything else here does: only when
  // both sides state it. The red one and the blue one are two releases of one
  // tooling and the catalogue lists them separately, each with its own ID --
  // the copy digit at the end of the ID is what tells them apart. A row that
  // says nothing about colour still finds the casting.
  agrees(a.colour, b.colour);
// Deliberately not MRP. A price is not an identity: the same casting sells for
// different money in different shops and different years, and what you paid is
// yours, on your row. Comparing it here meant typing your own price in Add a
// car found no entry and filed a second one — which is where ten of the
// catalogue's duplicate pairs came from, identical but for the rupees.
// The catalogue keeps the first entry's MRP as the reference figure.

/** Whether a car's details still describe this catalogue entry. */
export function catalogEntryMatches(entry: CatalogIdEntry, car: CarIdFields): boolean {
  return sameCasting(entryFields(entry), car) && agrees(entry.variant, car.variant);
}

/**
 * The catalogue entry this car already is: same brand, make, model, assortment,
 * series, sub series, car number and colour, with an agreeing variant.
 *
 * Colour included. Four colours of one tooling are four entries with four IDs,
 * because that is how a collector counts them — the blue one is not the red
 * one with a note. A row that does not say what colour it is still finds the
 * casting, and where the catalogue holds several colours of it, the one whose
 * colour is already on file is preferred over the rest.
 */
export function findCatalogEntry(car: CarIdFields): CatalogIdEntry | undefined {
  if (!norm(car.make) && !norm(car.model)) return undefined;
  const matches = catalogEntries.filter((c) => sameCasting(entryFields(c), car));
  if (!matches.length) return undefined;

  const carCol = key(car.colour);
  const carVar = key(car.variant);

  // sameCasting has already refused anything whose colour disagrees, so these
  // only break a tie: among entries that fit, prefer the one that states this
  // colour outright over one that states none.
  const statesColour = (c: CatalogIdEntry) => Boolean(carCol) && key(c.colour) === carCol;

  return (
    matches.find((c) => statesColour(c) && agrees(c.variant, car.variant)) ??
    matches.find(statesColour) ??
    matches.find((c) => carVar && key(c.variant) === carVar) ??
    matches[0]
  );
}

/**
 * Every catalogue entry a car could be.
 *
 * `findCatalogEntry` has to answer with one, and where a row says too little
 * to choose — no colour, no assortment, a casting the catalogue holds in four
 * colours — it takes the first. That is the right thing to do and the wrong
 * thing to do quietly, so the import preview asks this as well and says when
 * the answer was a guess between several.
 */
export function catalogCandidates(car: CarIdFields): CatalogIdEntry[] {
  if (!norm(car.make) && !norm(car.model)) return [];
  return catalogEntries.filter(
    (c) => sameCasting(entryFields(c), car) && agrees(c.variant, car.variant),
  );
}

const asFields = (car: Diecast | CarIdFields): CarIdFields => car;

/**
 * Which catalogue entry a car is. The entry it already points at wins, then the
 * same casting in this collection, then the catalogue itself; a casting nobody
 * has filed yet gets a new catalogue ID.
 */
export function catalogIdFor(car: Diecast | CarIdFields, existingCars: Diecast[] = []): string {
  const current = "catalogId" in car ? (car.catalogId ?? "") : "";
  if (isCatalogCarId(current)) return current.trim();

  const fields = asFields(car);
  if (norm(fields.make) || norm(fields.model)) {
    const twin = existingCars.find(
      (existing) =>
        isCatalogCarId(existing.catalogId) &&
        sameCasting(existing, fields) &&
        agrees(existing.variant, fields.variant),
    );
    if (twin?.catalogId) return twin.catalogId.trim();

    const entry = findCatalogEntry(fields);
    if (entry) return entry.car_id;
  }

  return generateCatalogCarId(
    fields,
    existingCars
      .filter((c) => isCatalogCarId(c.catalogId))
      .map((c) => ({ id: c.catalogId as string, car: c })),
  );
}

/** Cars with their catalogue ID worked out, until the catalogue changes. */
let resolved = new WeakMap<object, object>();

/**
 * The car with its catalogue ID worked out, for matching it against catalogue entries.
 *
 * `isCarMatchingCatalog` works out the ID of a car that has none, and that reads the whole
 * catalogue: once for every entry it is compared with, so one car against the catalogue was two
 * seconds, and every car against it far longer. A car given this has the ID already, and the
 * matcher takes it as it is. Only for matching: never save the copy, it is not the car.
 */
export function withCatalogId<T extends { catalogId?: string | null }>(car: T): T {
  if (car.catalogId && !isPlaceholderId(car.catalogId)) return car;
  let out = resolved.get(car) as T | undefined;
  if (!out) {
    try {
      out = { ...car, catalogId: catalogIdFor(car as unknown as Diecast) };
    } catch {
      out = car;
    }
    resolved.set(car, out);
  }
  return out;
}

// ---------------------------------------------------------------------------
// The other ID: this car, in this collection.
//
//   MKCCB/MBX/MNL/073   owner - brand - assortment - number
//
// Unique to the row, so owning the same casting five times is five Car IDs
// against one catalogue entry. The number continues that collection's sequence
// for the brand and assortment, which is how the IDs read before the catalogue
// existed.

const CAR_ID_FORM = /^[A-Z0-9]{4,12}\/[A-Z0-9]{3,6}\/[A-Z0-9]{3,6}\/\d{3}$/;

let userIdPrefix = "";
let rawCodes: { kind: "brand" | "assortment"; value_key: string; code: string }[] = [];

/** The signed-in collector's prefix, from their profile. */
export function setUserIdPrefix(prefix: string | null | undefined) {
  userIdPrefix = (prefix ?? "").trim().toUpperCase();
}

/** The brand and assortment codes, as recorded in tesoro_raw_codes. */
export function setRawCodes(rows: typeof rawCodes) {
  rawCodes = rows;
}

export function isRawCarId(id: string | undefined | null): boolean {
  return CAR_ID_FORM.test((id ?? "").trim().toUpperCase());
}

/** A brand or assortment's code: the recorded one, else three letters of its name. */
function rawCode(kind: "brand" | "assortment", value: string | null | undefined): string {
  const key = norm(value);
  const known = rawCodes.find((r) => r.kind === kind && r.value_key === key);
  if (known) return known.code;
  const letters = String(value ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  return (letters || (kind === "brand" ? "GEN" : "STD")).slice(0, 3).padEnd(3, "X");
}

/**
 * The next Car ID in this collection. `others` are the cars it is numbered
 * against — the collection, plus anything already assigned in this batch.
 */
export function generateRawCarId(car: CarIdFields, others: Diecast[] = []): string {
  const prefix = userIdPrefix || "GUEST";
  const brand = rawCode("brand", car.brand);
  const assortment = rawCode("assortment", car.assortment);
  const start = `${prefix}/${brand}/${assortment}/`;
  let highest = 0;
  for (const other of others) {
    const id = (other.id ?? "").trim().toUpperCase();
    if (id.startsWith(start) && isRawCarId(id)) {
      highest = Math.max(highest, Number(id.slice(start.length)) || 0);
    }
  }
  return `${start}${String(highest + 1).padStart(3, "0")}`;
}

/**
 * Both IDs for a car: the row's own Car ID, kept if it already has a real one,
 * and the catalogue entry it points at.
 */
export function carIdFor(
  car: Diecast | CarIdFields,
  existingCars: Diecast[] = [],
): { id: string; catalogId: string } {
  const currentId = "id" in car ? (car.id ?? "") : "";
  const id = isRawCarId(currentId)
    ? currentId.trim().toUpperCase()
    : generateRawCarId(car, existingCars);
  return { id, catalogId: catalogIdFor(car, existingCars) };
}

/**
 * Assigns both IDs to a batch of new cars. Each is recorded as it is given, so
 * the next car in the batch — or the next add — cannot take the same number or
 * the same catalogue codes.
 */
export function assignCarIds(newCars: Diecast[], existing: Diecast[] = []): Diecast[] {
  const pool = [...existing];
  return newCars.map((car) => {
    const { id, catalogId } = carIdFor(car, pool);
    const next = { ...car, id, catalogId };
    registerCarId(catalogId, next);
    pool.push(next);
    return next;
  });
}
