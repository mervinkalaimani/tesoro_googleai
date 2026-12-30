import { isInHand, isIso } from "@/lib/status";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { Diecast } from "@/lib/types";
import { deriveMonth } from "@/lib/date-utils";
import { allShippingIdFixes, resyncShippingIds, shippingInputsChanged } from "@/lib/shipping-id";
import { allOrderIdFixes, orderInputsChanged, resyncOrderIds } from "@/lib/order-id";
import { assignCarIds, catalogIdFor, withCatalogId } from "@/lib/car-id";
import { sortCars } from "@/lib/status-order";
import { canonicaliseSpellings } from "@/lib/canonical-spellings";
import { useAuth } from "@/lib/auth-store";
import { makeGuestCars } from "@/lib/guest-seed";
import { toast } from "sonner";
import { syncUserCarImageToCatalog } from "@/lib/catalog";
import { takesSyncedPhoto } from "@/lib/photo-sync";
import { applyCatalogToCar, isCarInstanceOfCatalog, CATALOG_SYNC_EVENT } from "@/lib/catalog-sync";
import {
  fetchCarsFromSupabase,
  saveCarToSupabase,
  saveCarsToSupabase,
  deleteCarFromSupabase,
  seedCarsToSupabase,
  savedFieldsMatch,
} from "@/lib/supabase-cars";

/**
 * The Supabase helpers resolve with `{ success: false, error }` rather than
 * rejecting, so the `.catch()` handlers these calls used to carry were dead
 * code: a rejected write left no trace anywhere. Combined with the overlay
 * masking `base`, that let the app show an edit as applied for as long as
 * localStorage survived while the row never actually moved.
 */
function reportSaveFailure(
  scope: string,
  failures: { error?: string }[],
  total: number,
  undone = false,
) {
  if (!failures.length) return;
  const first = failures[0]?.error ?? "unknown error";
  console.error(`Supabase ${scope} failed (${failures.length}/${total}):`, first);
  const tail = undone ? " and was undone" : "";
  toast.error(
    failures.length === total
      ? `Change was not saved${tail}`
      : `${failures.length} of ${total} changes were not saved${undone ? " and were undone" : ""}`,
    { description: first },
  );
}

async function persistCars(
  cars: Diecast[],
  scope: string,
  report = true,
  undone = false,
): Promise<{ error?: string; id: string }[]> {
  // A lone edit keeps the full per-car path (catalogue write-through, image
  // broadcast); two or more go in batches rather than one request set each.
  const results =
    cars.length === 1 ? [await saveCarToSupabase(cars[0])] : await saveCarsToSupabase(cars);
  const failures = results.flatMap((r, i) => (r.success ? [] : [{ ...r, id: cars[i].id }]));
  if (report) reportSaveFailure(scope, failures, cars.length, undone);
  else if (failures.length) console.error(`Supabase ${scope} failed:`, failures[0]?.error);
  return failures;
}

// Collections are cached in localStorage, so every key is namespaced by user id:
// two accounts on the same browser must never see each other's cars.
// Bumped when Car IDs moved to the coded hex form: a cache or overlay holding
// the old IDs would show every car twice next to the renamed rows. v7 also
// drops caches written before mix numbers moved to Case Number.
const lsKey = (uid: string) => `dg.carsOverlay.v4.${uid}`;
const cacheKey = (uid: string) => `dg.carsCache.v7.${uid}`;
const tsKey = (uid: string) => `dg.carsCache.ts.v7.${uid}`;

type Overlay = {
  added: Diecast[];
  updated: Record<string, Diecast>;
  deleted: string[];
};

const EMPTY: Overlay = { added: [], updated: {}, deleted: [] };

function readOverlay(uid: string): Overlay {
  if (typeof window === "undefined") return EMPTY;
  try {
    const v = window.localStorage.getItem(lsKey(uid));
    if (!v) return EMPTY;
    const parsed = JSON.parse(v);
    return {
      added: Array.isArray(parsed.added) ? parsed.added : [],
      updated: parsed.updated && typeof parsed.updated === "object" ? parsed.updated : {},
      deleted: Array.isArray(parsed.deleted) ? parsed.deleted : [],
    };
  } catch {
    return EMPTY;
  }
}

function writeOverlay(uid: string, o: Overlay) {
  try {
    localStorage.setItem(lsKey(uid), JSON.stringify(o));
  } catch (_error) {
    // Ignore storage write failures (e.g. storage full or restricted)
  }
}

function readCache(uid: string): { data: Diecast[]; ts: number } | null {
  if (typeof window === "undefined") return null;
  try {
    const d = window.localStorage.getItem(cacheKey(uid));
    const t = window.localStorage.getItem(tsKey(uid));
    if (!d || !t) return null;
    return { data: JSON.parse(d), ts: Number(t) };
  } catch {
    return null;
  }
}

function writeCache(uid: string, data: Diecast[], ts: number) {
  try {
    localStorage.setItem(cacheKey(uid), JSON.stringify(data));
    localStorage.setItem(tsKey(uid), String(ts));
  } catch (_error) {
    // Ignore storage write failures
  }
}

export type ShippingBatchUpdates = {
  status?: string;
  /** Arrival date. Set directly rather than inferred from the expected date. */
  date?: string;
  /** When the order was placed. Moves the Order ID with it, like any date edit. */
  orderDate?: string;
  expectedDate?: string;
  transitInfo?: string;
  deliveryPartner?: string;
  trackingId?: string;
  seller?: string;
  /** What each car cost, and its list price. */
  spent?: number;
  mrp?: number;
  /**
   * "settle" records the full cost as paid and zeroes the balance; "clear"
   * resets the paid amount to nothing; `{ partial }` says how much of the whole
   * order has been paid, shared out across its cars by what each cost. Left
   * alone when absent.
   */
  payment?: "settle" | "clear" | { partial: number };
};

/**
 * One reversible step. `before` is the affected cars exactly as they were, and
 * `created` lists ids that did not exist beforehand and so have to be removed
 * rather than restored.
 *
 * Held in memory only. Undo is for the mistake you just noticed, and an entry
 * that outlived a reload would be offering to reverse an edit against a
 * collection that has since moved on — including on another device.
 */
type UndoEntry = {
  id: number;
  /** When the edit happened, so the button can retire on its own. */
  at: number;
  label: string;
  before: Diecast[];
  created: string[];
};

/** Enough to walk back a bad run of edits; not a version history. */
const MAX_UNDO = 25;

export type ShippingBatchOptions = {
  /**
   * Leave cars already marked Available untouched. The caller decides, because
   * the caller is what the person is looking at: a batch dialog that says
   * "3 cars" has to update those three and no others. It used to say three and
   * quietly rewrite every delivered car sharing the ID.
   */
  excludeAvailable?: boolean;
  /** What the undo button should offer to reverse. Defaults to the batch ID. */
  label?: string;
  /**
   * Which ID groups the batch. A shipping ID is the parcel a car turns up in;
   * an order ID is the purchase it came from, and the same dialog edits either.
   */
  /** "id" picks the cars themselves rather than the orders they are in. */
  idField?: "shippingId" | "orderId" | "id";
};

/**
 * Both ID sequences, recomputed for the runs that `touched` disturbs.
 *
 * In sequence rather than side by side, because one car can appear in both fix
 * lists and each list carries a whole row — a shipping fix holds the old order
 * ID, and an order fix the old shipping ID. Running the second pass over the
 * output of the first means its rows already carry the new shipping ID, so the
 * merge cannot drop one correction while applying the other.
 */
function resyncIds(all: Diecast[], touched: Diecast[]): Diecast[] {
  const shipFixes = resyncShippingIds(all, touched);
  const orderFixes = resyncOrderIds(mergeById(all, shipFixes), touched);
  return mergeById(shipFixes, orderFixes);
}

/**
 * The rows a change has to write: the ones the caller changed, with their
 * shipping and order IDs re-derived, followed by any *other* car whose number
 * moved because of them.
 *
 * The second half is the part that is easy to forget. Both IDs are a rank
 * within a run — a seller's shipping days, a seller's order days in one month —
 * so a car given a date between two existing ones inserts a day into the middle
 * of that run and pushes every later entry up by one. Deriving only the edited
 * car left the rest of the sheet disagreeing with the formula it came from.
 *
 * `before` is those same cars as they were. A car that changes seller or date
 * leaves one run and joins another; both have to be recounted.
 *
 * `orderIdsOnly` leaves the shipping IDs exactly as they are and derives the
 * order IDs regardless. That combination is real: a car added from inside an
 * order arrives already carrying the batch's shipping ID and must keep it, but
 * it still belongs to an order and still needs numbering.
 */
/*
 * Exported so an import can show the IDs it is about to write. The preview and
 * the write then come from the same function, which is the only way the numbers
 * on screen can be trusted.
 */
export function withRenumbering(
  changed: Diecast[],
  all: Diecast[],
  before: Diecast[] = [],
  orderIdsOnly = false,
): Diecast[] {
  if (!changed.length) return changed;

  const changedById = new Map(changed.map((c) => [c.id, c]));
  const known = new Set(all.map((c) => c.id));
  const after = all.map((c) => changedById.get(c.id) ?? c);
  // Rows being added are not in the collection yet.
  for (const c of changed) if (!known.has(c.id)) after.push(c);

  const touched = [...before, ...changed];
  const fixes = orderIdsOnly ? resyncOrderIds(after, touched) : resyncIds(after, touched);
  const fixById = new Map(fixes.map((f) => [f.id, f]));

  const out = changed.map((c) => fixById.get(c.id) ?? c);
  const written = new Set(out.map((c) => c.id));
  for (const f of fixes) if (!written.has(f.id)) out.push(f);
  return out;
}

/** `base`, with every row in `extra` replacing its match or appended. */
function mergeById(base: Diecast[], extra: Diecast[]): Diecast[] {
  if (!extra.length) return base;
  const extraById = new Map(extra.map((c) => [c.id, c]));
  const out = base.map((c) => extraById.get(c.id) ?? c);
  const seen = new Set(base.map((c) => c.id));
  for (const c of extra) if (!seen.has(c.id)) out.push(c);
  return out;
}

/**
 * Folds rows into an overlay, each one landing in the half it already lives in:
 * a car added this session is edited in place in `added`, anything else is
 * recorded in `updated`. Putting a row in both halves would leave the merge to
 * decide which version wins.
 */
function applyRows(prev: Overlay, rows: Diecast[]): Overlay {
  if (!rows.length) return prev;
  const updated = { ...prev.updated };
  let added = [...prev.added];
  const addedIds = new Set(added.map((a) => a.id));
  for (const row of rows) {
    if (addedIds.has(row.id)) added = added.map((a) => (a.id === row.id ? row : a));
    else updated[row.id] = row;
  }
  return { ...prev, added, updated };
}

type Ctx = {
  cars: Diecast[];
  /** Null when the free limit refuses it; the toast has already been shown. */
  addCar: (car: Diecast) => Diecast | null;
  /** Empty when the free limit refuses the batch. It is all or none. */
  bulkAddCars: (cars: Diecast[]) => Diecast[];
  updateCar: (car: Diecast) => void;
  /** `label` names the change in the undo button ("marking 3 cars delayed"). */
  bulkUpdateCars: (cars: Diecast[], label?: string) => void;
  updateCarsByShippingId: (
    shippingId: string | string[],
    updates: ShippingBatchUpdates,
    options?: ShippingBatchOptions,
  ) => Promise<number>;
  deleteCar: (id: string) => void;
  /**
   * Recomputes every shipping ID from the formula and writes the ones that
   * changed. Returns how many rows moved.
   */
  renumberShippingIds: () => Promise<number>;
  /** The same pass for order IDs. Returns how many rows moved. */
  renumberOrderIds: () => Promise<number>;
  /** How many rows `renumberShippingIds` would rewrite, without writing them. */
  shippingIdDrift: () => Diecast[];
  undo: () => void;
  /** What the next undo would reverse, or null when there is nothing to undo. */
  undoLabel: string | null;
  /** When that edit was made, so the offer can expire rather than linger. */
  undoAt: number | null;
  resetOverlay: () => void;
  refresh: () => Promise<void>;
  syncAllToSupabase: (
    onProgress?: (inserted: number, total: number) => void,
  ) => Promise<{ success: boolean; count: number; error?: string }>;
  lastUpdated: number | null;
  refreshing: boolean;
  source: "supabase" | "sheet";
};

/**
 * Exported so a locked section can be shown over a collection that is nobody’s.
 * The only other provider is SampleCars, which serves the demo seed and
 * refuses every write.
 */
export type CarsContextValue = Ctx;
export const CarsCtx = createContext<Ctx | null>(null);

export function CarsProvider({ children }: { children: ReactNode }) {
  const { user, status: authStatus, isGuest, carCeiling } = useAuth();
  // Guests get their own namespace, so their edits never mix with a real
  // account's cache on a shared browser.
  const uid = isGuest ? "guest" : (user?.id ?? "anon");
  // The provider is mounted for signed-out visitors too, so every read is
  // gated on an approved session rather than on being rendered. A guest never
  // loads: their cars are generated, and Supabase would refuse them anyway.
  const canLoad = !isGuest && authStatus === "ready" && Boolean(user?.id);

  // Starts empty rather than from the bundled seed: a new account owns nothing
  // until Supabase says otherwise.
  const [base, setBase] = useState<Diecast[]>([]);
  const [overlay, setOverlay] = useState<Overlay>(EMPTY);
  /**
   * The overlay as it stands *now*, including writes made earlier in this same
   * tick. Every mutator builds its next overlay from here rather than from the
   * `overlay` its render closed over: two writes in one turn — adding cars to an
   * order and updating the rest of it, say — each started from the same stale
   * snapshot, so the second silently threw away the first.
   */
  const overlayRef = useRef(overlay);
  overlayRef.current = overlay;
  const [hydrated, setHydrated] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [source, setSource] = useState<"supabase" | "sheet">("supabase");
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);

  const loadData = useCallback(async () => {
    if (!canLoad) return;

    // Supabase is the only source now. The previous Google Sheet fallback was
    // a single shared document, so serving it to a signed-in user would hand
    // them somebody else's collection.
    const fromSupabase = await fetchCarsFromSupabase();
    if (!fromSupabase) return;

    setBase(fromSupabase);
    setSource("supabase");
    const ts = Date.now();
    setLastUpdated(ts);
    writeCache(uid, fromSupabase, ts);

    // Retire overlay entries the database has caught up with. The overlay
    // unconditionally wins over `base`, so without this an edit stays "applied"
    // in this browser forever — including one whose write failed, which is how a
    // whole shipment could read as Available here and Transit everywhere else.
    setOverlay((prev) => {
      const byId = new Map(fromSupabase.map((c) => [c.id, c]));
      const updated: Record<string, Diecast> = {};
      let pruned = 0;
      for (const [id, car] of Object.entries(prev.updated)) {
        const remote = byId.get(id);
        if (remote && savedFieldsMatch(remote, car)) {
          pruned++;
          continue;
        }
        updated[id] = car;
      }

      // A new car sits in `added` until its insert comes back from Supabase.
      // Once the row is in `base` the overlay copy is a second rendering of the
      // same record, so retire it on the same terms as an edit: the database
      // has to actually agree before the local copy is dropped.
      const added = prev.added.filter((car) => {
        const remote = byId.get(car.id);
        if (remote && savedFieldsMatch(remote, car)) {
          pruned++;
          return false;
        }
        return true;
      });

      // A tombstone only has to outlive the row it hides. Once the delete has
      // landed the id is gone from `base` too, and keeping the entry forever
      // just grows the overlay.
      const deleted = prev.deleted.filter((id) => {
        if (byId.has(id)) return true;
        pruned++;
        return false;
      });

      if (!pruned) return prev;
      const next = { added, updated, deleted };
      overlayRef.current = next;
      writeOverlay(uid, next);
      return next;
    });
  }, [uid, canLoad]);

  useEffect(() => {
    if (isGuest) {
      // Generated fresh per visit, then cached so a reload doesn't reshuffle
      // the demo out from under whoever is looking at it.
      const cached = readCache(uid);
      const cars = cached?.data?.length ? cached.data : makeGuestCars();
      setBase(cars);
      setOverlay(readOverlay(uid));
      const ts = cached?.ts ?? Date.now();
      setLastUpdated(ts);
      writeCache(uid, cars, ts);
      setHydrated(true);
      setRefreshing(false);
      return;
    }

    if (!canLoad) {
      setBase([]);
      setOverlay(EMPTY);
      setLastUpdated(null);
      setHydrated(false);
      return;
    }

    let cancelled = false;
    setOverlay(readOverlay(uid));
    const cached = readCache(uid);
    setBase(cached?.data ?? []);
    setLastUpdated(cached?.ts ?? null);
    setHydrated(true);
    setRefreshing(true);
    loadData()
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setRefreshing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [loadData, uid, canLoad, isGuest]);

  // Periodic refresh
  useEffect(() => {
    if (!hydrated || !canLoad) return;
    let cancelled = false;
    let inFlight = false;
    const id = setInterval(() => {
      if (inFlight || document.hidden) return;
      inFlight = true;
      loadData()
        .catch(() => {})
        .finally(() => {
          inFlight = false;
        });
    }, 15000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [hydrated, loadData, canLoad]);

  // Listen to Supabase configuration changes
  useEffect(() => {
    const handleConfigChange = () => {
      setRefreshing(true);
      loadData()
        .catch(() => {})
        .finally(() => {
          setRefreshing(false);
        });
    };
    window.addEventListener("tesoro:supabase-config-changed", handleConfigChange);
    return () => {
      window.removeEventListener("tesoro:supabase-config-changed", handleConfigChange);
    };
  }, [loadData]);

  // Real-time auto-sync of car images when catalogue or user cars update
  useEffect(() => {
    const handleImageSynced = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (!detail?.catalogId || !detail?.imageUrl) return;
      const cleanCatId = String(detail.catalogId).trim().toUpperCase();
      const newUrl = String(detail.imageUrl).trim();

      // Who this photo may touch is decided in one place, photo-sync.ts, which
      // has a self-check beside it. It used to be decided here, inline, with a
      // second test that matched on make and model alone — so photographing one
      // Charger repainted every Charger on screen until the page was reloaded.
      const takes = (c: Diecast) =>
        takesSyncedPhoto(
          { catalogId: c.catalogId || catalogIdFor(c), imageUrl: c.imageUrl },
          cleanCatId,
        );

      setBase((prev) => {
        let changed = false;
        const next = prev.map((c) => {
          if (takes(c) && c.imageUrl !== newUrl) {
            changed = true;
            return { ...c, imageUrl: newUrl };
          }
          return c;
        });

        if (changed) {
          writeCache(uid, next, Date.now());
          return next;
        }
        return prev;
      });

      setOverlay((prev) => {
        let changed = false;
        const updatedEntries = { ...prev.updated };
        for (const [id, car] of Object.entries(updatedEntries)) {
          if (takes(car) && car.imageUrl !== newUrl) {
            changed = true;
            updatedEntries[id] = { ...car, imageUrl: newUrl };
          }
        }
        const nextAdded = prev.added.map((car) => {
          if (takes(car) && car.imageUrl !== newUrl) {
            changed = true;
            return { ...car, imageUrl: newUrl };
          }
          return car;
        });
        if (changed) {
          const next = { ...prev, updated: updatedEntries, added: nextAdded };
          writeOverlay(uid, next);
          overlayRef.current = next;
          return next;
        }
        return prev;
      });
    };

    window.addEventListener("tesoro:image-synced", handleImageSynced);
    return () => {
      window.removeEventListener("tesoro:image-synced", handleImageSynced);
    };
  }, [uid]);

  // Real-time background sync when any car is edited in the catalogue
  // Updates all instances of that casting across user collections and pre-orders instantly
  useEffect(() => {
    const handleCatalogCarUpdated = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      const catalogCar = detail?.catalogCar;
      if (!catalogCar || !catalogCar.car_id) return;

      setBase((prev) => {
        let changed = false;
        const next = prev.map((c) => {
          if (isCarInstanceOfCatalog(c, catalogCar)) {
            const { car: updatedCar, changed: carChanged } = applyCatalogToCar(c, catalogCar);
            if (carChanged) {
              changed = true;
              return updatedCar;
            }
          }
          return c;
        });

        if (changed) {
          writeCache(uid, next, Date.now());
          return next;
        }
        return prev;
      });

      setOverlay((prev) => {
        let changed = false;
        const updatedEntries = { ...prev.updated };
        for (const [id, car] of Object.entries(updatedEntries)) {
          if (isCarInstanceOfCatalog(car, catalogCar)) {
            const { car: updatedCar, changed: carChanged } = applyCatalogToCar(car, catalogCar);
            if (carChanged) {
              changed = true;
              updatedEntries[id] = updatedCar;
            }
          }
        }
        const nextAdded = prev.added.map((car) => {
          if (isCarInstanceOfCatalog(car, catalogCar)) {
            const { car: updatedCar, changed: carChanged } = applyCatalogToCar(car, catalogCar);
            if (carChanged) {
              changed = true;
              return updatedCar;
            }
          }
          return car;
        });
        if (changed) {
          const next = { ...prev, updated: updatedEntries, added: nextAdded };
          writeOverlay(uid, next);
          overlayRef.current = next;
          return next;
        }
        return prev;
      });
    };

    window.addEventListener(CATALOG_SYNC_EVENT, handleCatalogCarUpdated);
    return () => {
      window.removeEventListener(CATALOG_SYNC_EVENT, handleCatalogCarUpdated);
    };
  }, [uid]);

  const cars = useMemo<Diecast[]>(() => {
    // Spellings are merged here, once, so every page groups "KA Diecast" and
    // "KA diecast" together without having to know that they might differ.
    if (!hydrated) return canonicaliseSpellings(sortCars(base));
    const del = new Set(overlay.deleted);
    const addedIds = new Set(overlay.added.map((c) => c.id));
    const merged: Diecast[] = [];
    for (const c of base) {
      if (del.has(c.id)) continue;
      // Belt and braces against the overlay and the database describing the
      // same car at once — an added row whose insert has landed but whose
      // overlay entry has not been pruned yet, or one carrying a local edit
      // that has not saved. Without this the id renders twice, and since both
      // rows address the same record, deleting either takes both away.
      if (addedIds.has(c.id)) continue;
      merged.push(overlay.updated[c.id] ?? c);
    }
    // Sorted once here so every view — dashboard, collection, inventory,
    // orders — sees the same status-then-insertion order.
    return canonicaliseSpellings(sortCars([...overlay.added, ...merged]));
  }, [base, overlay, hydrated]);

  const commit = useCallback(
    (next: Overlay) => {
      // The ref moves first so a second write in the same tick sees this one.
      overlayRef.current = next;
      setOverlay(next);
      writeOverlay(uid, next);
    },
    [uid],
  );

  /**
   * The single door to the database. Guest Mode is entirely local, so it stops
   * here — every edit still lands in the overlay and survives a reload, but
   * nothing a guest does is ever written to Supabase.
   */
  const persist = useCallback(
    async (
      toSave: Diecast[],
      scope: string,
      report = true,
      undone = false,
    ): Promise<{ error?: string; id: string }[]> => {
      if (isGuest) return [];
      return persistCars(toSave, scope, report, undone);
    },
    [isGuest],
  );

  /**
   * The other half of an optimistic edit: puts back what it replaced, for the
   * cars whose save the database refused. A car edited again since is left
   * alone, because what is on screen is then somebody's newer decision.
   */
  const rollBack = useCallback(
    (failures: { id: string }[], sent: Diecast[], before: Diecast[]) => {
      if (!failures.length) return;
      const failed = new Set(failures.map((f) => f.id));
      const o = overlayRef.current;
      const stillOurs = (id: string) => {
        const now = o.updated[id] ?? o.added.find((a) => a.id === id);
        return now === sent.find((c) => c.id === id);
      };
      const back = before.filter((c) => failed.has(c.id) && stillOurs(c.id));
      if (back.length) commit(applyRows(o, back));
    },
    [commit],
  );

  /**
   * Record how to reverse what is about to happen. Called before the mutation,
   * so `before` is genuinely the previous state.
   */
  const pushUndo = useCallback((label: string, before: Diecast[], created: string[] = []) => {
    if (!before.length && !created.length) return;
    const at = Date.now();
    setUndoStack((prev) =>
      [...prev, { id: at + prev.length, at, label, before, created }].slice(-MAX_UNDO),
    );
  }, []);

  /** Undoing is itself a write, so it must never record an entry of its own. */
  const undo = useCallback(() => {
    const entry = undoStack[undoStack.length - 1];
    if (!entry) return;
    setUndoStack((prev) => prev.slice(0, -1));

    const baseIds = new Set(base.map((c) => c.id));
    const restoreIds = new Set(entry.before.map((c) => c.id));
    const dropIds = new Set(entry.created);

    // Rebuild the overlay in one pass rather than three, so the restore and the
    // removal cannot race each other through separate commits.
    const prev = overlayRef.current;
    const added = prev.added.filter((c) => !dropIds.has(c.id) && !restoreIds.has(c.id));
    const updated = { ...prev.updated };
    for (const id of dropIds) delete updated[id];

    for (const car of entry.before) {
      // A car the database has since forgotten — one being restored from a
      // delete after a refresh — has no row in `base` to sit on top of, so it
      // goes back as an addition instead of an edit.
      if (baseIds.has(car.id)) updated[car.id] = car;
      else added.unshift(car);
    }

    const deleted = prev.deleted
      .filter((id) => !restoreIds.has(id))
      .concat([...dropIds].filter((id) => baseIds.has(id) && !prev.deleted.includes(id)));

    commit({ added, updated, deleted });

    if (!isGuest) {
      // Upsert restores the row whether it was edited or deleted outright.
      if (entry.before.length) void persistCars(entry.before, "undo", true);
      for (const id of dropIds) {
        void deleteCarFromSupabase(id).then((res) => {
          if (res.success) return;
          console.error("Supabase undo delete failed:", res.error);
          toast.error("Undo did not reach the database", { description: res.error });
        });
      }
    }

    toast.success(`Undid ${entry.label}`);
  }, [undoStack, base, commit, isGuest]);

  /**
   * Whether this many more cars would break the free ceiling.
   *
   * The RLS policy is the actual wall. This exists so somebody meets a sentence
   * instead of `new row violates row-level security policy`, and so a bulk
   * import is refused whole rather than half-written.
   */
  const refusedByLimit = useCallback(
    (adding: number) => {
      if (isGuest || carCeiling === null) return false;
      if (cars.length + adding <= carCeiling) return false;
      const room = Math.max(0, carCeiling - cars.length);
      toast.error(
        room === 0
          ? `Your plan keeps ${carCeiling} cars`
          : `Room for ${room} more car${room === 1 ? "" : "s"}`,
        {
          description:
            adding === 1
              ? "Upgrade to keep adding."
              : `This would add ${adding}. Upgrade for a bigger collection.`,
        },
      );
      return true;
    },
    [carCeiling, isGuest, cars.length],
  );

  /** The wishlist rows these adds answer: same casting, and no longer to be looked for. */
  const wishesFor = useCallback(
    (added: Diecast[]) => {
      const idOf = (c: Diecast) => (withCatalogId(c).catalogId || "").toUpperCase();
      const got = new Set(added.filter((c) => !isIso(c.status) && c.catalogId).map((c) => idOf(c)));
      if (!got.size) return [];
      // The overlay, not `cars`: a wish converted a moment ago is a car now, and stays.
      return cars.filter((c) => {
        const now = overlayRef.current.updated[c.id] ?? c;
        return isIso(now.status) && got.has(idOf(now));
      });
    },
    [cars],
  );

  const dropWishes = useCallback(
    (prev: Overlay, wishes: Diecast[]): Overlay => {
      if (!wishes.length) return prev;
      const ids = new Set(wishes.map((c) => c.id));
      if (!isGuest) {
        for (const id of ids) {
          void deleteCarFromSupabase(id).then((res) => {
            if (res.success) return;
            console.error("Supabase wishlist delete failed:", res.error);
            toast.error("Still on your wishlist in the database", { description: res.error });
          });
        }
      }
      return {
        added: prev.added.filter((c) => !ids.has(c.id)),
        updated: Object.fromEntries(Object.entries(prev.updated).filter(([id]) => !ids.has(id))),
        deleted: [...prev.deleted, ...[...ids].filter((id) => !prev.deleted.includes(id))],
      };
    },
    [isGuest],
  );

  const addCar = useCallback(
    (car: Diecast): Diecast | null => {
      if (refusedByLimit(1)) return null;
      // Both IDs are derived, never typed: the car ID from brand and
      // assortment, the shipping ID from seller and dates. The car ID is
      // assigned first so the shipping rank is computed against the final row.
      const [identified] = assignCarIds([car], cars);

      // A car that arrives already assigned to a batch — added from inside an
      // order — keeps that ID. Deriving one regardless would have numbered it
      // into a batch of its own and dropped it out of the order it was added
      // to. It also cannot disturb anyone else's number: it joins a shipping
      // day that sequence already has. Everything else is numbered from the
      // seller and the dates, and takes its neighbours with it.
      //
      // It still needs an order ID either way. Skipping the pass entirely left
      // every car added from inside an order without one — the shipping ID it
      // came with said nothing about which order it was bought in.
      const written = identified.shippingId?.trim()
        ? withRenumbering([identified], cars, [], true)
        : withRenumbering([identified], cars);
      const next = written[0];

      // Undo restores the neighbours as they were, and removes the new car.
      const byId = new Map(cars.map((c) => [c.id, c]));
      const movedBefore = written
        .slice(1)
        .map((w) => byId.get(w.id))
        .filter((c): c is Diecast => Boolean(c));
      const wishes = wishesFor([next]);
      pushUndo(
        `adding “${next.name || next.model || "the car"}”`,
        [...movedBefore, ...wishes],
        [next.id],
      );

      const prev = dropWishes(overlayRef.current, wishes);
      commit(applyRows({ ...prev, added: [next, ...prev.added] }, written.slice(1)));
      void persist(written, "addCar");
      if (next.imageUrl) void syncUserCarImageToCatalog(next, next.imageUrl);
      return next;
    },
    [commit, cars, persist, pushUndo, refusedByLimit, wishesFor, dropWishes],
  );

  const bulkAddCars = useCallback(
    (newCars: Diecast[]): Diecast[] => {
      if (!newCars.length) return [];
      if (refusedByLimit(newCars.length)) return [];
      // Numbered as a batch, so two cars sharing a brand and assortment cannot
      // both claim the same number. Rows that arrive with a real ID — a CSV
      // re-import, say — keep the one they came with.
      const numbered = assignCarIds(newCars, cars);
      // A car filed inside a box in this same batch cannot name the box yet — its
      // ID is only just worked out above — so it says "@0" for the first row of
      // the batch, "@1" for the second, and the real ID goes in here.
      const identified = numbered.map((c) => {
        const at = /^@(\d+)$/.exec(c.packOf ?? "");
        return at ? { ...c, packOf: numbered[Number(at[1])]?.id } : c;
      });
      // Same rule as a single add: rows that came with an ID keep it, the rest
      // are numbered from the seller and dates — and numbering them can move
      // existing orders, so the writes are whatever that returns.
      const needIds = identified.filter((c) => !c.shippingId?.trim() || !c.orderId?.trim());
      const written = needIds.length
        ? mergeById(identified, withRenumbering(needIds, cars))
        : identified;
      const addedIdSet = new Set(identified.map((c) => c.id));
      const fresh = written.filter((c) => addedIdSet.has(c.id));
      const moved = written.filter((c) => !addedIdSet.has(c.id));

      const byId = new Map(cars.map((c) => [c.id, c]));
      const wishes = wishesFor(fresh);
      pushUndo(
        `adding ${fresh.length} car${fresh.length === 1 ? "" : "s"}`,
        [...moved.map((m) => byId.get(m.id)).filter((c): c is Diecast => Boolean(c)), ...wishes],
        fresh.map((c) => c.id),
      );
      const prev = dropWishes(overlayRef.current, wishes);
      commit(applyRows({ ...prev, added: [...fresh, ...prev.added] }, moved));
      // Previously omitted entirely, so a bulk import lived in localStorage and
      // nowhere else.
      void persist(written, "bulkAddCars");
      for (const c of fresh) {
        if (c.imageUrl) void syncUserCarImageToCatalog(c, c.imageUrl);
      }
      return fresh;
    },
    [commit, persist, cars, pushUndo, refusedByLimit, wishesFor, dropWishes],
  );

  const updateCar = useCallback(
    (car: Diecast) => {
      // Only re-derive when the inputs actually moved. Renaming a car or
      // ticking favourite has nothing to do with which order it came in, and
      // recomputing regardless would make every edit a candidate for rewriting
      // its neighbours.
      const prev = cars.find((c) => c.id === car.id);
      const needsId =
        !car.shippingId?.trim() ||
        !car.orderId?.trim() ||
        (prev && (shippingInputsChanged(prev, car) || orderInputsChanged(prev, car)));

      const written = needsId ? withRenumbering([car], cars, prev ? [prev] : []) : [car];

      let before: Diecast[] = [];
      if (prev) {
        // Anything else the renumbering moved is part of this edit as far as
        // undo is concerned: reversing it has to put those numbers back too.
        const byId = new Map(cars.map((c) => [c.id, c]));
        const alsoMoved = written
          .filter((w) => w.id !== car.id)
          .map((w) => byId.get(w.id))
          .filter((c): c is Diecast => Boolean(c));
        before = [prev, ...alsoMoved];
        pushUndo(`editing “${prev.name || prev.model || "the car"}”`, before);
      }

      commit(applyRows(overlayRef.current, written));
      void persist(written, "updateCar", true, before.length > 0).then((failed) =>
        rollBack(failed, written, before),
      );
      if (car.imageUrl) void syncUserCarImageToCatalog(car, car.imageUrl);
    },
    [commit, cars, persist, pushUndo, rollBack],
  );

  /** Applies rows to the local overlay only. Persistence is the caller's job. */
  const commitCars = useCallback(
    (updatedCars: Diecast[]) => {
      commit(applyRows(overlayRef.current, updatedCars));
    },
    [commit],
  );

  const bulkUpdateCars = useCallback(
    (updatedCars: Diecast[], label?: string) => {
      if (!updatedCars.length) return;
      const byId = new Map(cars.map((c) => [c.id, c]));
      const before = updatedCars.map((c) => byId.get(c.id)).filter((c): c is Diecast => Boolean(c));

      const written = withRenumbering(updatedCars, cars, before);
      const renumbered = written.filter((w) => !updatedCars.some((u) => u.id === w.id));
      const undoable = [
        ...before,
        ...renumbered.map((r) => byId.get(r.id)).filter((c): c is Diecast => Boolean(c)),
      ];
      pushUndo(label ?? `editing ${before.length} car${before.length === 1 ? "" : "s"}`, undoable);
      commitCars(written);
      void persist(written, "bulkUpdate", true, true).then((failed) =>
        rollBack(failed, written, undoable),
      );
      for (const c of written) {
        if (c.imageUrl) void syncUserCarImageToCatalog(c, c.imageUrl);
      }
    },
    [commitCars, persist, cars, pushUndo, rollBack],
  );

  const updateCarsByShippingId = useCallback(
    async (
      shippingId: string | string[],
      updates: ShippingBatchUpdates,
      options: ShippingBatchOptions = {},
    ): Promise<number> => {
      const cleanIds = new Set(
        [shippingId]
          .flat()
          .map((id) => (id || "").trim().toLowerCase())
          .filter(Boolean),
      );
      if (!cleanIds.size) return 0;

      const idField = options.idField ?? "shippingId";
      const matched = cars.filter((c) => {
        if (!cleanIds.has((c[idField] || "").trim().toLowerCase())) return false;
        if (options.excludeAvailable && isInHand(c.status)) {
          return false;
        }
        return true;
      });
      if (matched.length === 0) return 0;

      // A part payment is for the order, so it is shared out by cost; the last car takes the
      // rounding so the shares add up to exactly what was entered.
      const partial = typeof updates.payment === "object" ? updates.payment.partial : null;
      const orderCost = matched.reduce((t, c) => t + (updates.spent ?? (c.spent || 0)), 0);
      let sharedOut = 0;
      const updatedCars: Diecast[] = matched.map((car, i) => {
        const next: Diecast = { ...car };
        if (updates.status !== undefined && updates.status !== "" && updates.status !== "keep") {
          next.status = updates.status;
          if (isInHand(updates.status)) {
            const arrDate =
              updates.date ||
              updates.expectedDate ||
              next.expectedDate ||
              next.date ||
              new Date().toISOString().slice(0, 10);
            next.date = arrDate;
            next.month = deriveMonth(arrDate) || next.month;
          }
        }
        // An explicit arrival date wins over anything inferred above.
        if (updates.date) {
          next.date = updates.date;
          next.month = deriveMonth(updates.date) || next.month;
        }
        if (updates.orderDate) {
          next.orderDate = updates.orderDate;
          next.orderMonth = deriveMonth(updates.orderDate) || next.orderMonth;
        }
        if (updates.expectedDate !== undefined && updates.expectedDate !== "") {
          next.expectedDate = updates.expectedDate;
        }
        if (updates.mrp !== undefined) next.mrp = updates.mrp;
        if (updates.spent !== undefined) {
          next.spent = updates.spent;
          if (next.payment === "Paid") next.paid = updates.spent;
          // A car nothing was ever said about paying for does not start owing.
          if (next.payment || next.paid || next.balance) {
            next.balance = Math.max(0, updates.spent - (next.paid || 0));
          }
        }
        if (updates.payment === "settle") {
          next.paid = next.spent || 0;
          next.balance = 0;
          next.payment = "Paid";
        } else if (updates.payment === "clear") {
          next.paid = 0;
          next.balance = Math.max(0, next.spent || 0);
          next.payment = next.balance > 0 ? "Pending" : next.payment;
        } else if (partial !== null) {
          const total = Math.min(Math.max(partial, 0), orderCost);
          const share =
            i === matched.length - 1
              ? total - sharedOut
              : orderCost > 0
                ? Math.round((total * (next.spent || 0)) / orderCost)
                : 0;
          const paid = Math.min(Math.max(share, 0), next.spent || 0);
          sharedOut += paid;
          next.paid = paid;
          next.balance = Math.max(0, (next.spent || 0) - paid);
          next.payment =
            paid >= (next.spent || 0) && paid > 0 ? "Paid" : paid > 0 ? "Partial" : "Pending";
        }
        if (updates.seller) next.seller = updates.seller.trim();
        if (updates.transitInfo !== undefined) {
          next.transitInfo = updates.transitInfo.trim();
        }
        if (updates.deliveryPartner !== undefined) {
          next.deliveryPartner = updates.deliveryPartner.trim() || undefined;
        }
        if (updates.trackingId !== undefined) {
          next.trackingId = updates.trackingId.trim() || undefined;
        }
        return next;
      });

      // Marking an order delivered is exactly the change that moves its ID:
      // once the cars carry an arrival date they stop being pre-orders, which
      // takes them out of the seller's /PO/ run and into the plain one. The
      // sheet always worked this way; the app used to leave the old number in
      // place, so a delivered order kept advertising itself as pending.
      const written = withRenumbering(updatedCars, cars, matched);
      const byId = new Map(cars.map((c) => [c.id, c]));
      const alsoMoved = written
        .filter((w) => !updatedCars.some((u) => u.id === w.id))
        .map((w) => byId.get(w.id))
        .filter((c): c is Diecast => Boolean(c));

      pushUndo(options.label ?? `updating ${[shippingId].flat().join(", ")}`, [
        ...matched,
        ...alsoMoved,
      ]);
      commitCars(written);

      // Awaited rather than fired and forgotten: both callers announce "updated
      // N cars" on the resolved value, so that claim has to be backed by the
      // database. Failures surface through their own error UI, not a toast.
      const failures = await persist(written, "updateCarsByShippingId", false);
      if (failures.length) {
        throw new Error(
          `${failures.length} of ${written.length} cars could not be saved: ${
            failures[0]?.error ?? "unknown error"
          }`,
        );
      }
      // The count the caller announces is the cars it asked about, not the
      // neighbours whose numbers shifted alongside them.
      return updatedCars.length;
    },
    [cars, commitCars, persist, pushUndo],
  );

  const deleteCar = useCallback(
    (id: string) => {
      const existing = cars.find((c) => c.id === id);

      // Removing the last car of a shipping day — or of an order day — closes
      // that gap in the seller's run, so everything after it counts one lower.
      const remaining = cars.filter((c) => c.id !== id);
      const moved = existing ? resyncIds(remaining, [existing]) : [];

      if (existing) {
        const byId = new Map(cars.map((c) => [c.id, c]));
        pushUndo(`deleting “${existing.name || existing.model || "the car"}”`, [
          existing,
          ...moved.map((m) => byId.get(m.id)).filter((c): c is Diecast => Boolean(c)),
        ]);
      }

      const prev = overlayRef.current;
      const { [id]: _drop, ...rest } = prev.updated;
      commit(
        applyRows(
          {
            ...prev,
            added: prev.added.filter((a) => a.id !== id),
            updated: rest,
            // The tombstone is recorded whichever half the car came from. A
            // freshly added car whose insert has already landed exists in
            // `base` as well, so dropping it from `added` alone would let the
            // next refresh hand it straight back.
            deleted: prev.deleted.includes(id) ? prev.deleted : [...prev.deleted, id],
          },
          moved,
        ),
      );
      if (isGuest) return;
      if (moved.length) void persist(moved, "deleteCar renumber");
      void deleteCarFromSupabase(id).then((res) => {
        if (res.success) return;
        console.error("Supabase deleteCar failed:", res.error);
        toast.error("Car was not deleted from the database", { description: res.error });
      });
    },
    [commit, isGuest, cars, persist, pushUndo],
  );

  /**
   * Rebuilds every shipping ID from the formula and writes the ones that moved.
   *
   * The per-edit renumbering above only touches the sequences an edit disturbs,
   * which is right for an edit and leaves nothing to correct rows that drifted
   * before the app derived these at all — imported from the sheet, or written
   * by a version that numbered only the car in front of it. This is the pass
   * that squares the whole collection with the formula.
   */
  const shippingIdDrift = useCallback(() => allShippingIdFixes(cars), [cars]);

  const renumberShippingIds = useCallback(async () => {
    const fixes = allShippingIdFixes(cars);
    if (!fixes.length) return 0;

    pushUndo(
      `renumbering ${fixes.length} shipping ID${fixes.length === 1 ? "" : "s"}`,
      fixes.map((f) => cars.find((c) => c.id === f.id)).filter((c): c is Diecast => Boolean(c)),
    );
    commitCars(fixes);

    const failures = await persist(fixes, "renumberShippingIds", false);
    if (failures.length) {
      throw new Error(
        `${failures.length} of ${fixes.length} rows could not be saved: ${
          failures[0]?.error ?? "unknown error"
        }`,
      );
    }
    return fixes.length;
  }, [cars, commitCars, persist, pushUndo]);

  /** The same pass, for order IDs. Separate because they are separate runs: a
   *  collection can have every shipping ID right and no order IDs at all. */
  const renumberOrderIds = useCallback(async () => {
    const fixes = allOrderIdFixes(cars);
    if (!fixes.length) return 0;

    pushUndo(
      `renumbering ${fixes.length} order ID${fixes.length === 1 ? "" : "s"}`,
      fixes.map((f) => cars.find((c) => c.id === f.id)).filter((c): c is Diecast => Boolean(c)),
    );
    commitCars(fixes);

    const failures = await persist(fixes, "renumberOrderIds", false);
    if (failures.length) {
      throw new Error(
        `${failures.length} of ${fixes.length} rows could not be saved: ${
          failures[0]?.error ?? "unknown error"
        }`,
      );
    }
    return fixes.length;
  }, [cars, commitCars, persist, pushUndo]);

  const top = undoStack.length ? undoStack[undoStack.length - 1] : null;
  const undoLabel = top?.label ?? null;
  const undoAt = top?.at ?? null;

  const resetOverlay = useCallback(() => {
    setUndoStack([]);
    commit(EMPTY);
  }, [commit]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await loadData();
    } finally {
      setRefreshing(false);
    }
  }, [loadData]);

  const syncAllToSupabase = useCallback(
    async (onProgress?: (inserted: number, total: number) => void) => {
      if (isGuest) {
        return { success: false, count: 0, error: "Guest Mode is local only — sign in to sync." };
      }
      const res = await seedCarsToSupabase(cars, onProgress);
      if (res.success) {
        setSource("supabase");
      }
      return res;
    },
    [cars, isGuest],
  );

  const value = useMemo<Ctx>(
    () => ({
      cars,
      addCar,
      bulkAddCars,
      updateCar,
      bulkUpdateCars,
      updateCarsByShippingId,
      deleteCar,
      renumberShippingIds,
      renumberOrderIds,
      shippingIdDrift,
      undo,
      undoLabel,
      undoAt,
      resetOverlay,
      refresh,
      syncAllToSupabase,
      lastUpdated,
      refreshing,
      source,
    }),
    [
      cars,
      addCar,
      bulkAddCars,
      updateCar,
      bulkUpdateCars,
      updateCarsByShippingId,
      deleteCar,
      renumberShippingIds,
      renumberOrderIds,
      shippingIdDrift,
      undo,
      undoLabel,
      undoAt,
      resetOverlay,
      refresh,
      syncAllToSupabase,
      lastUpdated,
      refreshing,
      source,
    ],
  );

  return <CarsCtx.Provider value={value}>{children}</CarsCtx.Provider>;
}

export function useCars(): Diecast[] {
  const v = useContext(CarsCtx);
  if (!v) throw new Error("useCars must be used inside <CarsProvider>");
  return v.cars;
}

export function useCarsActions() {
  const v = useContext(CarsCtx);
  if (!v) throw new Error("useCarsActions must be used inside <CarsProvider>");
  const {
    addCar,
    bulkAddCars,
    updateCar,
    bulkUpdateCars,
    updateCarsByShippingId,
    deleteCar,
    renumberShippingIds,
    renumberOrderIds,
    shippingIdDrift,
    resetOverlay,
  } = v;
  return {
    addCar,
    bulkAddCars,
    updateCar,
    bulkUpdateCars,
    updateCarsByShippingId,
    deleteCar,
    renumberShippingIds,
    renumberOrderIds,
    shippingIdDrift,
    resetOverlay,
  };
}

/**
 * Kept apart from useCarsActions so the top bar's undo button re-renders on the
 * label changing without every dialog that writes cars re-rendering with it.
 */
export function useCarsUndo() {
  const v = useContext(CarsCtx);
  if (!v) throw new Error("useCarsUndo must be used inside <CarsProvider>");
  return { undo: v.undo, undoLabel: v.undoLabel, undoAt: v.undoAt };
}

export function useCarsRefresh() {
  const v = useContext(CarsCtx);
  if (!v) throw new Error("useCarsRefresh must be used inside <CarsProvider>");
  const { refresh, lastUpdated, refreshing } = v;
  return { refresh, lastUpdated, refreshing };
}

export function useCarsSource() {
  const v = useContext(CarsCtx);
  if (!v) throw new Error("useCarsSource must be used inside <CarsProvider>");
  return { source: v.source, syncAllToSupabase: v.syncAllToSupabase };
}

export function makeBlankCar(): Diecast {
  const today = new Date();
  const yyyyMmDd = today.toISOString().slice(0, 10);
  const month = today.toLocaleString("en-US", { month: "short", year: "numeric" });
  return {
    id: `user-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    name: "",
    make: "",
    model: "",
    variant: "",
    year: "",
    series: "",
    subSeries: "",
    carNumber: "",
    colour: "",
    type: "",
    brand: "",
    assortment: "",
    size: "1:64",
    spent: 0,
    mrp: 0,
    shippingCost: 0,
    seller: "",
    status: "In Hand",
    payment: "Paid",
    paid: 0,
    date: yyyyMmDd,
    month,
    orderDate: yyyyMmDd,
    orderMonth: month,
    expectedDate: "",
    transitInfo: "",
    shippingId: "",
    orderId: "",
    deliveryPartner: "",
    trackingId: "",
    balance: 0,
    chase: false,
    favourite: false,
    official: false,
    imageUrl: "",
  };
}
