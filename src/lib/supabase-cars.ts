import { supabase } from "@/integrations/supabase/client";
import type { Diecast } from "@/lib/types";
import { buildCarName } from "@/lib/car-name";
import { getSupabaseTableName } from "@/lib/supabase-config";
import { parseCurrency } from "@/lib/format";
import { catalogIdFor } from "@/lib/car-id";
import { monthEtaToDate, toDateInputValue } from "@/lib/date-utils";
import { normaliseRarity, rarityOf } from "@/lib/rarity";
import {
  diecastToCatalogCar,
  saveCatalogCarToSupabase,
  seedCatalogToSupabase,
  extractCatalogFromCars,
  savePackMembers,
  getLocalCatalog,
  syncUserCarImageToCatalog,
} from "@/lib/catalog";

export type TesoroRawRow = {
  SNO?: number | null;
  user_id?: string | null;
  "Car ID"?: string | null;
  "Catalog ID"?: string | null;
  "Case Number"?: string | null;
  "Pack Of"?: string | null;
  Name?: string | null;
  Make?: string | null;
  Model?: string | null;
  Variant?: string | null;
  Year?: string | null;
  Type?: string | null;
  Series?: string | null;
  "Sub Series"?: string | null;
  "Car Number"?: string | null;
  Colour?: string | null;
  Brand?: string | null;
  Assortment?: string | null;
  Size?: string | null;
  Spent?: number | null;
  MRP?: number | null;
  "Shipping Cost"?: number | null;
  Seller?: string | null;
  Status?: string | null;
  Payment?: string | null;
  Paid?: number | null;
  Month?: string | null;
  Date?: string | null;
  O_Date?: string | null;
  O_Month?: string | null;
  "Transit Info / ETA"?: string | null;
  "Expected Date"?: string | null;
  "Delivery Partner"?: string | null;
  "Tracking ID"?: string | null;
  "Shipping ID"?: string | null;
  "Order ID"?: string | null;
  Balance?: number | null;
  Chase?: boolean | null;
  Rarity?: string | null;
  "Car Condition"?: string | null;
  "Card Condition"?: string | null;
  "Car Rating"?: number | null;
  "Card Rating"?: number | null;
  Favourite?: boolean | null;
  Official?: boolean | null;
  "Image URL"?: string | null;
  image_url?: string | null;
  Image?: string | null;
  /** Set by the database. Read here, never written. */
  created_at?: string | null;
  /** While set, this car's casting is held back from the shared catalogue. */
  catalog_pending_at?: string | null;
  admin_changed_at?: string | null;
  owner_seen_at?: string | null;
  [key: string]: unknown;
};

/**
 * Blank becomes NULL rather than "". `Year` is a numeric column and
 * `Date`/`O_Date` hold dates, so an empty string is not an empty value to
 * Postgres — it is a parse error (22P02) that rejects the whole upsert. Any car
 * with no year recorded silently failed to save because of this.
 */
/** A whole number of stars, 0–5. Anything else is 0: not rated. */
function clampRating(value: unknown): number {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.min(5, Math.max(0, n)) : 0;
}

function nullIfBlank(value: string | undefined): string | null {
  const v = (value ?? "").trim();
  return v === "" ? null : v;
}

export function diecastToTesoroRaw(car: Diecast): TesoroRawRow {
  const row: TesoroRawRow = {
    "Car ID": car.id,
    // Which casting this is. Blank lets the database work it out — an old ID, or
    // a car matched to the catalogue by its details.
    "Catalog ID": car.catalogId || "",
    "Case Number": car.caseNumber || "",
    Name: car.name,
    Make: car.make,
    Model: car.model,
    Variant: car.variant || "",
    Year: nullIfBlank(car.year),
    Type: car.type || "",
    Series: car.series || "",
    "Sub Series": car.subSeries || "",
    "Car Number": car.carNumber || "",
    Colour: car.colour || "",
    Brand: car.brand || "",
    Assortment: car.assortment || "",
    Size: car.size || "1:64",
    Spent: Number(car.spent) || 0,
    MRP: Number(car.mrp) || 0,
    "Shipping Cost": car.shippingCost !== undefined ? Number(car.shippingCost) : 0,
    Seller: car.seller || "",
    Status: car.status || "",
    Payment: car.payment || "",
    Paid: Number(car.paid) || 0,
    Month: car.month || "",
    Date: nullIfBlank(car.date),
    O_Date: nullIfBlank(car.orderDate),
    O_Month: car.orderMonth || "",
    "Transit Info / ETA": car.transitInfo || "",
    // Stored ISO so the string sorts, whatever shape the form or the sheet
    // handed over. Text column, so a value that will not parse survives as-is
    // rather than failing the whole upsert.
    "Expected Date": toDateInputValue(car.expectedDate) || car.expectedDate || "",
    "Delivery Partner": car.deliveryPartner || "",
    "Tracking ID": car.trackingId || "",
    "Shipping ID": car.shippingId || "",
    "Order ID": car.orderId || "",
    Balance: Number(car.balance) || 0,
    Chase: rarityOf(car) !== "Normal",
    Rarity: rarityOf(car),
    "Car Condition": car.carCondition || "",
    "Card Condition": car.cardCondition || "",
    "Car Rating": clampRating(car.carRating),
    "Card Rating": clampRating(car.cardRating),
    Favourite: Boolean(car.favourite),
    Official: Boolean(car.official),
  };
  if (car.imageUrl) {
    row["Image URL"] = car.imageUrl;
  }
  // Only sent when the car is being held. Absent leaves whatever the row has,
  // which matters because the promotion sweep clears this column in the
  // database and an ordinary save must not put it back.
  if (car.catalogPendingAt) {
    row.catalog_pending_at = car.catalogPendingAt;
  }
  // "SNO" is NOT NULL. PostgREST upserts are INSERT ... ON CONFLICT, so the
  // proposed row is checked against every NOT NULL constraint *before* the
  // conflict resolves into an UPDATE. Omitting it made even a plain status edit
  // fail with 23502, so send the value back for rows we already know. New cars
  // have no SNO yet and rely on the column's identity default.
  if (typeof car.sno === "number" && Number.isFinite(car.sno)) {
    row.SNO = car.sno;
  }
  // Only sent when there is a box, so an ordinary car saves exactly as it did
  // before the column existed, migration run or not.
  if (car.packOf) row["Pack Of"] = car.packOf;
  return row;
}

/**
 * True when two cars would write an identical row. Used to retire a local
 * overlay entry once Supabase has caught up with it — SNO is excluded because a
 * freshly added car carries none until the database assigns one.
 */
export function savedFieldsMatch(a: Diecast, b: Diecast): boolean {
  const norm = (car: Diecast) => {
    const { SNO: _sno, ...rest } = diecastToTesoroRaw(car);
    return JSON.stringify(Object.entries(rest).sort(([x], [y]) => x.localeCompare(y)));
  };
  return norm(a) === norm(b);
}

export function tesoroRawToDiecast(row: TesoroRawRow): Diecast {
  const id = String(row["Car ID"] || "").trim();
  const catalogId = String(row["Catalog ID"] || "").trim();
  const localCat = getLocalCatalog();
  const catalogMatch = catalogId ? localCat.find((c) => c.car_id === catalogId) : null;

  const make = String(row.Make || catalogMatch?.make || "").trim();
  const model = String(row.Model || catalogMatch?.model || "").trim();
  const variant = String(row.Variant || catalogMatch?.variant || "").trim();
  const year = String(row.Year || catalogMatch?.year || "").trim();
  const type = String(row.Type || catalogMatch?.type || "").trim();
  const series = String(row.Series || catalogMatch?.series || "").trim();
  const name =
    String(row.Name || catalogMatch?.name || "").trim() ||
    buildCarName({ make, model, variant, year, type, series });

  const rawSpent =
    row.Spent ?? (row as Record<string, unknown>).Cost ?? (row as Record<string, unknown>).Price;
  const spent = parseCurrency(rawSpent);
  const mrp = parseCurrency(row.MRP ?? catalogMatch?.mrp);
  const rawShipping =
    row["Shipping Cost"] ??
    (row as Record<string, unknown>).shipping_cost ??
    (row as Record<string, unknown>)["shipping cost"];
  const shippingCost = parseCurrency(rawShipping);
  const paid = parseCurrency(row.Paid);
  const hasRawBalance =
    row.Balance !== null && row.Balance !== undefined && String(row.Balance).trim() !== "";
  const balance = hasRawBalance ? parseCurrency(row.Balance) : Math.max(0, spent - paid);

  const imageUrl =
    String(
      row["Image URL"] ||
        row.image_url ||
        row.Image ||
        row.image ||
        (row as Record<string, unknown>).photo ||
        catalogMatch?.image_url ||
        "",
    ).trim() || undefined;

  const snoRaw = Number(row.SNO);

  return {
    id,
    catalogId: catalogId || undefined,
    // Identity column, carried through so views can order by insertion.
    sno: Number.isFinite(snoRaw) ? snoRaw : undefined,
    name,
    make,
    model,
    variant,
    year,
    series,
    subSeries: String(row["Sub Series"] || catalogMatch?.sub_series || "").trim(),
    carNumber: String(row["Car Number"] || catalogMatch?.car_number || "").trim(),
    caseNumber: String(row["Case Number"] || "").trim() || undefined,
    packOf: String(row["Pack Of"] || "").trim() || undefined,
    colour: String(row.Colour || catalogMatch?.colour || "").trim(),
    type,
    brand: String(row.Brand || catalogMatch?.brand || "").trim(),
    assortment: String(row.Assortment || catalogMatch?.assortment || "").trim(),
    size: String(row.Size || catalogMatch?.size || "1:64").trim(),
    spent,
    mrp,
    shippingCost,
    seller: String(row.Seller || "").trim(),
    status: String(row.Status || "").trim(),
    payment: String(row.Payment || "").trim(),
    paid,
    date: String(row.Date || "").trim(),
    month: String(row.Month || "").trim(),
    orderDate: String(row.O_Date || "").trim(),
    orderMonth: String(row.O_Month || "").trim(),
    // Its own column now. The month-ETA fallback covers rows the backfill has
    // not reached — a collection loaded before the migration ran still shows
    // "Mar 2027" as a real date rather than nothing at all.
    expectedDate:
      String(row["Expected Date"] || "").trim() ||
      monthEtaToDate(String(row["Transit Info / ETA"] || "")),
    transitInfo: String(row["Transit Info / ETA"] || "").trim(),
    shippingId: String(row["Shipping ID"] || "").trim(),
    orderId: String(row["Order ID"] || "").trim(),
    deliveryPartner: String(row["Delivery Partner"] || "").trim() || undefined,
    trackingId: String(row["Tracking ID"] || "").trim() || undefined,
    balance,
    chase: Boolean(row.Chase) || (normaliseRarity(row.Rarity) ?? "Normal") !== "Normal",
    rarity: normaliseRarity(row.Rarity) ?? (row.Chase ? "Chase" : "Normal"),
    carCondition: String(row["Car Condition"] || "").trim(),
    cardCondition: String(row["Card Condition"] || "").trim(),
    carRating: clampRating(row["Car Rating"]),
    cardRating: clampRating(row["Card Rating"]),
    favourite: Boolean(row.Favourite),
    official: Boolean(row.Official),
    imageUrl,
    createdAt: String(row.created_at || "").trim() || undefined,
    catalogPendingAt: String(row.catalog_pending_at || "").trim() || undefined,
    adminChangedAt: String(row.admin_changed_at || "").trim() || undefined,
    ownerSeenAt: String(row.owner_seen_at || "").trim() || undefined,
  };
}

/**
 * Columns added by a later migration than the one the deployed schema may have
 * reached. Dropped and retried rather than allowed to fail a save.
 */
const OPTIONAL_COLUMNS = [
  "catalog_pending_at",
  "Image URL",
  "Expected Date",
  "Delivery Partner",
  "Tracking ID",
  "Order ID",
  "Rarity",
  "Car Condition",
  "Card Condition",
  "Car Rating",
  "Card Rating",
] as const satisfies readonly (keyof TesoroRawRow)[];

function isMissingColumnError(message: string): boolean {
  const m = message.toLowerCase();
  return (
    m.includes("schema cache") ||
    m.includes("column") ||
    OPTIONAL_COLUMNS.some((c) => message.includes(c))
  );
}

/**
 * Resolve the signed-in user from the locally cached session. RLS is the real
 * boundary; scoping the queries here keeps the client from asking for rows it
 * will never be allowed to read, and gives the upsert its conflict target.
 */
async function getCurrentUserId(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user?.id ?? null;
}

/**
 * Fetch the signed-in user's rows from the configured Supabase table.
 * Paginates in chunks of 1000 to bypass Supabase's default 1000-row limit.
 * Returns null if the initial query fails, or an array of Diecast items.
 */
export async function fetchCarsFromSupabase(): Promise<Diecast[] | null> {
  try {
    const userId = await getCurrentUserId();
    if (!userId) return null;

    const tableName = getSupabaseTableName();
    const pageSize = 1000;
    let allRows: TesoroRawRow[] = [];
    let page = 0;

    while (true) {
      const from = page * pageSize;
      const to = from + pageSize - 1;
      const { data, error } = await supabase
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .from(tableName as any)
        .select(
          `
          SNO,
          "Car ID",
          "Catalog ID",
          "Case Number",
          Name,
          Make,
          Model,
          Variant,
          Year,
          Type,
          Series,
          "Sub Series",
          "Car Number",
          Colour,
          Brand,
          Assortment,
          Size,
          Spent,
          MRP,
          "Shipping Cost",
          Seller,
          Status,
          Payment,
          Paid,
          Month,
          Date,
          O_Date,
          O_Month,
          "Transit Info / ETA",
          "Expected Date",
          "Delivery Partner",
          "Tracking ID",
          "Shipping ID",
          "Order ID",
          Balance,
          Chase,
          Rarity,
          "Car Condition",
          "Card Condition",
          "Car Rating",
          "Card Rating",
          Favourite,
          Official,
          "Image URL",
          created_at,
          catalog_pending_at,
          admin_changed_at,
          owner_seen_at
        `,
        )
        .eq("user_id", userId)
        // Put away by the free-tier sweep. Still in the table, still theirs,
        // and back the moment the account is Pro again — but not part of the
        // collection while it is hidden, or the count that decides the ceiling
        // would include the rows the ceiling already removed.
        .is("archived_at", null)
        // SNO is the identity column, so ascending SNO is the order rows were
        // actually added — what the unsorted ("raw") views should show. It is
        // also unique and monotonic, which makes range() paging stable in a way
        // ordering by "Car ID" was not.
        .order("SNO", { ascending: true })
        .range(from, to);

      if (error) {
        console.warn(`Supabase fetch ${tableName} error:`, error.message);
        if (allRows.length > 0) break;
        return null;
      }

      if (!data || data.length === 0) break;
      allRows = allRows.concat(data as unknown as TesoroRawRow[]);
      if (data.length < pageSize) break;
      page++;
    }

    return allRows.filter((r) => r["Car ID"]).map(tesoroRawToDiecast);
  } catch (err) {
    console.error("fetchCarsFromSupabase failed:", err);
    return null;
  }
}

/**
 * Rows that are already in the table but reached this code without their SNO —
 * a car added a moment ago and edited before the list reloaded — would be
 * checked against NOT NULL as an INSERT and fail with 23502 on "SNO". Look the
 * number up by Car ID and send it back; a row that is genuinely new has none to
 * find and keeps the identity default.
 */
async function withKnownSno(tableName: string, rows: TesoroRawRow[]): Promise<TesoroRawRow[]> {
  const missing = rows.filter((r) => r.SNO == null && r["Car ID"]);
  if (missing.length === 0) return rows;
  const { data } = await supabase
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    .from(tableName as any)
    .select('"Car ID", "SNO"')
    .in(
      "Car ID",
      missing.map((r) => String(r["Car ID"])),
    );
  const sno = new Map<string, number>();
  for (const d of (data ?? []) as unknown as { "Car ID": string; SNO: number }[]) {
    if (typeof d.SNO === "number") sno.set(String(d["Car ID"]), d.SNO);
  }
  return rows.map((r) =>
    r.SNO == null && sno.has(String(r["Car ID"])) ? { ...r, SNO: sno.get(String(r["Car ID"])) } : r,
  );
}

/**
 * One upsert of whole rows, retried without the optional columns when the
 * deployed schema has not reached them yet. Returns the error, if any.
 */
async function upsertRaw(tableName: string, rows: TesoroRawRow[]) {
  const up = (r: TesoroRawRow[]) =>
    supabase
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .from(tableName as any)
      .upsert(r, { onConflict: "Car ID" });
  const known = await withKnownSno(tableName, rows);
  // One request cannot mix rows that carry an SNO with rows that do not: the
  // request fills every column any row mentions, and a row that left one out
  // gets NULL rather than the identity default. A pack added to a collection is
  // exactly that mix — new cars beside existing ones renumbered with it — so
  // the two kinds go separately.
  const groups = [known.filter((r) => r.SNO != null), known.filter((r) => r.SNO == null)].filter(
    (g) => g.length > 0,
  );
  for (const group of groups) {
    let { error } = await up(group);
    if (error && isMissingColumnError(error.message)) {
      error = (
        await up(
          group.map((row) => {
            const copy = { ...row };
            for (const key of OPTIONAL_COLUMNS) delete copy[key];
            return copy;
          }),
        )
      ).error;
    }
    if (error) return error;
  }
  return null;
}

/**
 * A box saved together with the cars inside it is a multipack in the catalogue
 * too. The owned rows already say so (`packOf`), but the catalogue entry made
 * from the box was an ordinary casting: no multipack flag, no size, no members,
 * so the catalogue listed eight separate cars and a pack that held nothing.
 * Uses the same IDs the entries above were filed under.
 */
async function flagPacksInCatalogue(filed: Diecast[]): Promise<void> {
  try {
    const boxes = new Map<string, Diecast[]>();
    for (const c of filed) {
      if (c.packOf) boxes.set(c.packOf, [...(boxes.get(c.packOf) ?? []), c]);
    }
    for (const [boxId, inside] of boxes) {
      const box = filed.find((c) => c.id === boxId);
      if (!box || inside.length < 2) continue;
      const boxCid = catalogIdFor(box);
      const memberIds = [...new Set(inside.map((c) => catalogIdFor(c)))].filter(
        (id) => id && id !== boxCid,
      );
      if (!boxCid || memberIds.length < 2) continue;
      await supabase
        .from("tesoro_car_catalog")
        .update({ is_multipack: true, pack_size: inside.length })
        .eq("car_id", boxCid);
      await savePackMembers(boxCid, memberIds);
    }
  } catch (e) {
    console.warn("flagPacksInCatalogue warning:", (e as Error).message);
  }
}

/**
 * Save many cars in one round trip per 100, instead of one upsert, one session
 * lookup and one catalogue upsert per car. Same contract as saveCarToSupabase,
 * one result per car, in order.
 */
export async function saveCarsToSupabase(
  cars: Diecast[],
): Promise<{ success: boolean; error?: string }[]> {
  const failAll = (error: string) => cars.map(() => ({ success: false, error }));
  try {
    const userId = await getCurrentUserId();
    if (!userId) return failAll("Not signed in");

    const tableName = getSupabaseTableName();
    const results: { success: boolean; error?: string }[] = [];
    for (let i = 0; i < cars.length; i += 100) {
      const slice = cars.slice(i, i + 100);
      const error = await upsertRaw(
        tableName,
        slice.map((c) => ({ ...diecastToTesoroRaw(c), user_id: userId })),
      );
      results.push(
        ...slice.map(() => (error ? { success: false, error: error.message } : { success: true })),
      );
    }

    // Held cars keep their casting unfiled, as in saveCarToSupabase.
    const filed = cars.filter((c, i) => results[i].success && !c.catalogPendingAt);
    if (filed.length) {
      void seedCatalogToSupabase(extractCatalogFromCars(filed)).then(() =>
        flagPacksInCatalogue(filed),
      );
    }
    return results;
  } catch (err) {
    return failAll((err as Error).message);
  }
}

/**
 * Insert or upsert a car in the configured Supabase table.
 */
export async function saveCarToSupabase(
  car: Diecast,
): Promise<{ success: boolean; error?: string }> {
  try {
    const userId = await getCurrentUserId();
    if (!userId) return { success: false, error: "Not signed in" };

    const tableName = getSupabaseTableName();
    const [payload] = await withKnownSno(tableName, [
      { ...diecastToTesoroRaw(car), user_id: userId },
    ]);
    let { error } = await supabase
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .from(tableName as any)
      .upsert(payload, { onConflict: "Car ID" });

    // A column the migrations have not added yet must not take the whole save
    // down with it. Deployments and migrations do not land at the same instant,
    // so drop the newest fields and retry rather than losing the edit outright.
    if (error && isMissingColumnError(error.message)) {
      console.warn(
        `Supabase upsert failed on an optional column, retrying without ${OPTIONAL_COLUMNS.join(", ")}:`,
        error.message,
      );
      const fallbackPayload = { ...payload };
      for (const key of OPTIONAL_COLUMNS) delete fallbackPayload[key];
      const res = await supabase
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .from(tableName as any)
        .upsert(fallbackPayload, { onConflict: "Car ID" });
      error = res.error;
    }

    if (error) {
      return { success: false, error: error.message };
    }
    // Keep tesoro_car_catalog in sync with this car's casting specification —
    // unless the car is still being held, when the whole point is that its
    // casting has not been filed yet and editing it must not file it early.
    if (!car.catalogPendingAt) {
      void saveCatalogCarToSupabase(diecastToCatalogCar(car));
    }
    if (car.imageUrl) {
      void syncUserCarImageToCatalog(car, car.imageUrl);
    }
    return { success: true };
  } catch (err) {
    return { success: false, error: (err as Error).message };
  }
}

/**
 * Delete a car by Car ID in the configured Supabase table.
 */
export async function deleteCarFromSupabase(
  carId: string,
): Promise<{ success: boolean; error?: string }> {
  try {
    const userId = await getCurrentUserId();
    if (!userId) return { success: false, error: "Not signed in" };

    const tableName = getSupabaseTableName();
    const { error } = await supabase
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .from(tableName as any)
      .delete()
      .eq("user_id", userId)
      .eq("Car ID", carId);

    if (error) {
      return { success: false, error: error.message };
    }
    return { success: true };
  } catch (err) {
    return { success: false, error: (err as Error).message };
  }
}

/**
 * Batch seed rows into the configured Supabase table.
 */
export async function seedCarsToSupabase(
  cars: Diecast[],
  onProgress?: (inserted: number, total: number) => void,
  options: { hold?: boolean } = {},
): Promise<{ success: boolean; count: number; error?: string }> {
  try {
    // A held import stamps every row, and the trigger that would otherwise mint
    // a catalogue entry reads that stamp and mints nothing. The rows are still
    // the owner's cars from this moment; it is the casting that waits.
    const heldAt = options.hold ? new Date().toISOString() : "";
    if (heldAt) cars = cars.map((c) => ({ ...c, catalogPendingAt: heldAt }));
    const userId = await getCurrentUserId();
    if (!userId) return { success: false, count: 0, error: "Not signed in" };

    const tableName = getSupabaseTableName();
    const chunkSize = 100;
    let count = 0;
    for (let i = 0; i < cars.length; i += chunkSize) {
      const slice = cars.slice(i, i + chunkSize);
      const rows = slice.map((c) => ({ ...diecastToTesoroRaw(c), user_id: userId }));
      // Same reasoning as saveCarToSupabase: a column the schema has not caught
      // up to should cost those fields, not the entire sync.
      const error = await upsertRaw(tableName, rows);

      if (error) {
        return { success: false, count, error: error.message };
      }
      count += slice.length;
      if (onProgress) {
        onProgress(count, cars.length);
      }
    }

    // Seed unique casting specifications to tesoro_car_catalog. Skipped for a
    // held import: filing the castings here is the exact thing the hold exists
    // to delay, and promote_staged_cars does it a day later from the same rows.
    if (!heldAt) {
      const catalogEntries = extractCatalogFromCars(cars);
      void seedCatalogToSupabase(catalogEntries);
    }

    return { success: true, count };
  } catch (err) {
    return { success: false, count: 0, error: (err as Error).message };
  }
}

/**
 * Remove many rows in one go, for undoing an import.
 *
 * Chunked because a `Car ID in (...)` list of 1,500 makes a URL no proxy wants
 * to forward.
 */
export async function deleteCarsFromSupabase(
  carIds: string[],
): Promise<{ success: boolean; error?: string }> {
  if (!carIds.length) return { success: true };
  try {
    const userId = await getCurrentUserId();
    if (!userId) return { success: false, error: "Not signed in" };

    const tableName = getSupabaseTableName();
    for (let i = 0; i < carIds.length; i += 100) {
      const { error } = await supabase
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .from(tableName as any)
        .delete()
        .eq("user_id", userId)
        .in("Car ID", carIds.slice(i, i + 100));
      if (error) return { success: false, error: error.message };
    }
    return { success: true };
  } catch (err) {
    return { success: false, error: (err as Error).message };
  }
}

/**
 * Record that the owner has looked at a car an admin changed.
 *
 * Fire and forget by design: the dot is a courtesy, and a failed call costs one
 * extra dot on the next load rather than anything the owner has to deal with.
 * The database scopes the write to the caller's own rows.
 */
export async function markCarSeen(carId: string): Promise<void> {
  if (!carId) return;
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (supabase as any).rpc("tesoro_mark_car_seen", { _car_id: carId });
    if (error) console.warn("markCarSeen failed:", error.message);
  } catch (err) {
    console.warn("markCarSeen failed:", (err as Error).message);
  }
}
