import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  ArrowDown,
  ArrowDownToLine,
  Download,
  Layers,
  Plus,
  ScanLine,
  Trash2,
  Loader2,
  RotateCcw,
  Tag,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { IosGroup, IosInput, IosPicker, IosRow } from "@/components/ios-field";
import { CarScanDialog, type ScanResult } from "@/components/car-scan-dialog";
import { CarLinkField } from "@/components/car-link-field";
import { Input } from "@/components/ui/input";
import { Combobox } from "@/components/ui/combobox";
import { Label } from "@/components/ui/label";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { useIsMobile } from "@/hooks/use-mobile";
import { useCarsActions, useCars, makeBlankCar } from "@/lib/cars-store";
import { carIdFor } from "@/lib/car-id";
import {
  assortmentOptionsFor,
  modelOptionsFor,
  optionsFor,
  variantOptionsFor,
  type OptionField,
} from "@/lib/car-options";
import { BULK_DRAFT_KEY, clearDraft, readDraft, writeDraft } from "@/lib/form-draft";
import { bulkDraftHasContent } from "@/lib/draft-content";
import { downloadCsv, generateDiecastCsvTemplate } from "@/lib/csv";
import { buildCarName } from "@/lib/car-name";
import { REQUIRED_KEYS, missingRequired } from "@/lib/car-required";
import { deriveMonth, toDateInputValue } from "@/lib/date-utils";
import { inrFull } from "@/lib/format";
import { useCatalog } from "@/lib/catalog-store";
import { findDuplicates } from "@/lib/duplicate";
import { STATUSES, isInHand, isPreOrder, normaliseStatus, statusLabel } from "@/lib/status";
import { isPackAssortment } from "@/lib/pack-assortments";
import type { Diecast } from "@/lib/types";

type FieldKey =
  | "make"
  | "model"
  | "variant"
  | "year"
  | "colour"
  | "type"
  | "brand"
  | "series"
  | "subSeries"
  | "carNumber"
  | "assortment"
  | "size"
  | "seller"
  | "status"
  | "orderDate"
  | "expectedDate"
  | "payment"
  | "advance"
  | "cost"
  | "mrp";

type FieldDef = {
  key: FieldKey;
  label: string;
  kind: "text" | "number" | "date" | "status" | "payment" | "combo";
  placeholder?: string;
  /**
   * Which suggestion list backs a "combo" field. Model has none: its list is
   * derived from whichever make applies to that row.
   */
  option?: OptionField;
  /** Whether the field starts out shared across the whole batch. */
  sharedByDefault: boolean;
};

/**
 * Every field a bulk row can carry. Which of them are shared across the batch
 * and which vary per car is the user's choice; these are just the defaults for
 * the common case of several different castings from one order.
 */
const FIELDS: FieldDef[] = [
  {
    key: "make",
    label: "Make",
    kind: "combo",
    option: "make",
    placeholder: "Toyota",
    sharedByDefault: false,
  },
  { key: "model", label: "Model", kind: "combo", placeholder: "Supra", sharedByDefault: false },
  // No `option`: like model, its list is derived from what sits above it.
  { key: "variant", label: "Variant", kind: "combo", placeholder: "MK IV", sharedByDefault: false },
  { key: "year", label: "Year", kind: "text", placeholder: "1998", sharedByDefault: false },
  {
    key: "brand",
    label: "Brand",
    kind: "combo",
    option: "brand",
    placeholder: "Hotwheels",
    sharedByDefault: true,
  },
  // A casting's number on the card — "126/250". Per car by nature, and the one
  // field the bulk table had no column for at all.
  {
    key: "carNumber",
    label: "Car number",
    kind: "text",
    placeholder: "126/250",
    sharedByDefault: false,
  },
  {
    key: "assortment",
    label: "Assortment",
    kind: "combo",
    option: "assortment",
    sharedByDefault: false,
  },
  { key: "colour", label: "Colour", kind: "combo", option: "colour", sharedByDefault: false },
  { key: "type", label: "Type", kind: "combo", option: "type", sharedByDefault: false },
  { key: "series", label: "Series", kind: "combo", option: "series", sharedByDefault: true },
  {
    key: "subSeries",
    label: "Sub series",
    kind: "combo",
    option: "subSeries",
    sharedByDefault: false,
  },
  {
    key: "size",
    label: "Size",
    kind: "combo",
    option: "size",
    placeholder: "1:64",
    sharedByDefault: true,
  },
  {
    key: "seller",
    label: "Seller",
    kind: "combo",
    option: "seller",
    placeholder: "First Cry",
    sharedByDefault: true,
  },
  { key: "status", label: "Status", kind: "status", sharedByDefault: true },
  { key: "orderDate", label: "Order date", kind: "date", sharedByDefault: true },
  { key: "expectedDate", label: "Expected date", kind: "date", sharedByDefault: false },
  { key: "payment", label: "Payment status", kind: "payment", sharedByDefault: false },
  { key: "cost", label: "Cost", kind: "number", placeholder: "199", sharedByDefault: true },
  {
    key: "advance",
    label: "Advance amount",
    kind: "number",
    placeholder: "0",
    sharedByDefault: false,
  },
  { key: "mrp", label: "MRP", kind: "number", placeholder: "250", sharedByDefault: true },
];

type Values = Partial<Record<FieldKey, string>>;
type Row = Values & {
  key: string;
  /**
   * Set when the row came from an ISO entry. Saving updates that row rather
   * than adding a second one, the same as converting a single car does — a
   * batch of five found castings should not leave five wishlist entries behind.
   */
  isoId?: string;
  /** Set when a scan found this car inside a multipack: the pack's label ("A"). */
  pack?: string;
  /**
   * Set when the row came from a CSV or JSON file: everything the file said that the table has
   * no column for (display name, rarity, notes, picture, tracking), carried through to the save.
   */
  base?: Partial<Diecast>;
};

function blankRow(): Row {
  return { key: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}` };
}

/** Sets do not survive JSON, so the shared keys travel as an array. */
type BulkDraft = { rows: Row[]; shared: Values; sharedKeys: FieldKey[] };

const DEFAULT_SHARED_KEYS = () =>
  new Set(FIELDS.filter((f) => f.sharedByDefault).map((f) => f.key));

/**
 * Shared keys for a seeded table. Everything that describes the casting comes
 * from the cars themselves and so has to stay per-row; only the purchase — who
 * sold it, when, for how much — is still common to the batch.
 */
const SEEDED_SHARED: FieldKey[] = ["seller", "status", "orderDate", "cost", "mrp"];
const DEFAULT_SHARED_KEYS_SEEDED = () => new Set(SEEDED_SHARED);

const defaultShared = (): Values => ({
  status: "In Hand",
  orderDate: new Date().toISOString().slice(0, 10),
  size: "1:64",
});

/** A row nobody has typed into is not worth keeping or restoring. */

/** Blank payment keeps the old rule (pre-orders owe it all); an advance alone means Partial. */
function paymentOf(pay: string, advance: string, cost: number, status: string) {
  const adv = Math.min(cost, Math.max(0, num(advance)));
  const p = pay || (adv > 0 ? "Partial" : "");
  if (!p) return { paid: isPreOrder(status) ? 0 : cost, balance: isPreOrder(status) ? cost : 0 };
  const paid = p === "Paid" ? cost : p === "Pending" ? 0 : adv;
  return { payment: p, paid, balance: cost - paid };
}

/** The round buttons that hang off a table cell to copy its value down. */
const COPY_BTN =
  "flex size-7 cursor-pointer items-center justify-center rounded-full border border-border bg-popover text-muted-foreground shadow-sm hover:text-primary";

/** Short fields get short columns: a year is 4 characters, a car number 8, an amount 4. */
const COL_W: Partial<Record<FieldKey, string>> = {
  year: "min-w-[5rem]",
  carNumber: "min-w-[8rem]",
  cost: "min-w-[5rem]",
  mrp: "min-w-[5rem]",
  advance: "min-w-[5rem]",
};

const num = (v: string | undefined) => {
  const n = Number(String(v ?? "").replace(/[^\d.-]/g, ""));
  return Number.isFinite(n) ? n : 0;
};

function FieldInput({
  def,
  value,
  onChange,
  options,
  compact = false,
  ios = false,
}: {
  def: FieldDef;
  value: string;
  onChange: (v: string) => void;
  /** Suggestions for a "combo" field; ignored by every other kind. */
  options?: string[];
  compact?: boolean;
  /** The phone's list-row control: the answer on the right, a sheet to pick from. */
  ios?: boolean;
}) {
  const cls = compact ? "h-8" : "";

  if (ios) {
    if (def.kind === "combo")
      return (
        <IosPicker
          label={def.label}
          value={value}
          onChange={onChange}
          options={(options ?? []).map((o) => ({ value: o, label: o }))}
          placeholder={def.placeholder ?? def.label}
          allowNew
          clearable
        />
      );
    if (def.kind === "status")
      return (
        <IosPicker
          label={def.label}
          value={normaliseStatus(value) || "In Hand"}
          onChange={onChange}
          options={STATUSES.map((st) => ({ value: st, label: statusLabel(st) }))}
        />
      );
    if (def.kind === "payment")
      return (
        <IosPicker
          label={def.label}
          value={value}
          onChange={onChange}
          options={["", "Paid", "Partial", "Pending"].map((o) => ({
            value: o,
            label: o || "Auto",
          }))}
          placeholder="Auto"
        />
      );
    return (
      <IosInput
        label={def.label}
        type={def.kind === "date" ? "date" : "text"}
        inputMode={def.kind === "number" ? "decimal" : undefined}
        value={value}
        onChange={onChange}
        placeholder={def.placeholder}
      />
    );
  }

  if (def.kind === "combo") {
    return (
      <Combobox
        value={value}
        onChange={onChange}
        options={options ?? []}
        placeholder={def.placeholder ?? def.label}
        searchPlaceholder={`Search ${def.label.toLowerCase()}, or type a new one…`}
        clearable
        ariaLabel={def.label}
        className={cls}
      />
    );
  }

  if (def.kind === "payment") {
    return (
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={def.label}
        className={`w-full rounded-md border border-input bg-background px-2 text-sm ${
          compact ? "h-8" : "h-9"
        }`}
      >
        <option value="">Auto</option>
        {["Paid", "Partial", "Pending"].map((s) => (
          <option key={s} value={s}>
            {s}
          </option>
        ))}
      </select>
    );
  }

  if (def.kind === "status") {
    return (
      <select
        value={normaliseStatus(value) || "In Hand"}
        onChange={(e) => onChange(e.target.value)}
        aria-label={def.label}
        className={`w-full rounded-md border border-input bg-background px-2 text-sm ${
          compact ? "h-8" : "h-9"
        }`}
      >
        {STATUSES.map((s) => (
          <option key={s} value={s}>
            {statusLabel(s)}
          </option>
        ))}
      </select>
    );
  }

  return (
    <Input
      type={def.kind === "date" ? "date" : "text"}
      inputMode={def.kind === "number" ? "decimal" : undefined}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={def.placeholder}
      aria-label={def.label}
      className={cls}
    />
  );
}

/** One table row's worth of values, taken off an existing car. */
/**
 * A row from what a scan read off a photograph. Unlike a row from an ISO entry
 * it names no existing car, so saving adds one; and it carries no price, seller
 * or date, which are the part a photograph cannot tell.
 */
function rowFromScan(
  c: Partial<
    Record<
      | "pack"
      | "make"
      | "model"
      | "variant"
      | "year"
      | "colour"
      | "type"
      | "brand"
      | "series"
      | "subSeries"
      | "carNumber"
      | "assortment"
      | "size"
      | "mrp"
      | "expectedDate"
      | "status"
      | "isoId",
      string
    >
  > & { base?: Partial<Diecast> },
): Row {
  return {
    ...blankRow(),
    pack: c.pack || undefined,
    isoId: c.isoId,
    base: c.base,
    status: c.status,
    make: c.make || "",
    model: c.model || "",
    variant: c.variant || "",
    year: c.year || "",
    colour: c.colour || "",
    type: c.type || "",
    brand: c.brand || "",
    series: c.series || "",
    subSeries: c.subSeries || "",
    carNumber: c.carNumber || "",
    assortment: c.assortment || "",
    size: c.size || "",
    mrp: c.mrp || "",
    // What it cost is, nearly always, the retail price.
    cost: c.mrp || "",
    expectedDate: c.expectedDate || "",
  };
}

/** A row read from a file. The IDs are the app's to derive, so the file's are left behind. */
function rowFromImport(car: Diecast): Row {
  const { id: _id, sno: _sno, shippingId: _s, orderId: _o, catalogId: _c, ...base } = car;
  return {
    ...blankRow(),
    base,
    make: car.make || "",
    model: car.model || "",
    variant: car.variant || "",
    year: car.year || "",
    colour: car.colour || "",
    type: car.type || "",
    brand: car.brand || "",
    series: car.series || "",
    subSeries: car.subSeries || "",
    carNumber: car.carNumber || "",
    assortment: car.assortment || "",
    size: car.size || "",
    seller: car.seller || "",
    status: car.status || "",
    orderDate: toDateInputValue(car.orderDate),
    expectedDate: toDateInputValue(car.expectedDate),
    payment: car.payment || "",
    advance: car.payment === "Partial" && car.paid ? String(car.paid) : "",
    cost: car.spent ? String(car.spent) : "",
    mrp: car.mrp ? String(car.mrp) : "",
  };
}

function rowFromCar(car: Diecast): Row {
  return {
    ...blankRow(),
    isoId: car.id,
    make: car.make || "",
    model: car.model || "",
    variant: car.variant || "",
    year: car.year || "",
    colour: car.colour || "",
    type: car.type || "",
    brand: car.brand || "",
    series: car.series || "",
    subSeries: car.subSeries || "",
    carNumber: car.carNumber || "",
    assortment: car.assortment || "",
    size: car.size || "",
  };
}

export function BulkAddCarsDialog({
  trigger,
  open: controlledOpen,
  onOpenChange,
  seed,
  scanned,
  imported,
  onSaved,
  onSwitchToUpload,
}: {
  trigger?: ReactNode;
  /** Omit both to let the dialog own its state via `trigger`. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /**
   * Cars to open prefilled with — the ISO matches handed over from the single
   * add form. Takes precedence over a saved draft: arriving here by choosing
   * "add all five" is a clear statement of what the table should contain.
   */
  seed?: Diecast[];
  /**
   * Cars a scan read off one photograph, as plain attributes. The table opens
   * with a row for each and the prices left blank: what is shared (seller,
   * status, order date) is typed once, and what each car cost is typed per row.
   */
  scanned?: Parameters<typeof rowFromScan>[0][];
  /**
   * Cars read from a CSV or JSON file, to review before they are added. Every field stays per
   * row, since a file's rows rarely share one; sharing a column fills it for all of them.
   */
  imported?: Diecast[];
  /** Called once the batch is saved, for whoever opened it from a list of pending things. */
  onSaved?: () => void;
  /** Hands off to the CSV importer: a spreadsheet is a batch like any other. */
  onSwitchToUpload?: () => void;
}) {
  const { addCar, bulkAddCars, updateCar } = useCarsActions();
  const cars = useCars();
  const { catalog } = useCatalog();
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : uncontrolledOpen;
  const setOpen = (v: boolean) => {
    if (!isControlled) setUncontrolledOpen(v);
    onOpenChange?.(v);
  };

  const [saving, setSaving] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);
  const [sharedKeys, setSharedKeys] = useState<Set<FieldKey>>(DEFAULT_SHARED_KEYS);
  const [shared, setShared] = useState<Values>(defaultShared);
  const [rows, setRows] = useState<Row[]>([blankRow()]);
  const [restored, setRestored] = useState(false);
  // A phone has no room for a table: each car is an accordion instead.
  const isMobile = useIsMobile();
  const [openRows, setOpenRows] = useState<string[]>([]);
  const [draftReady, setDraftReady] = useState(false);
  /** What each multipack in the batch cost and says it is worth, by its label ("A", "B"). */
  const [packPrices, setPackPrices] = useState<Record<string, { cost: string; mrp: string }>>({});

  // Ten half-filled rows are the worst thing in this app to lose, and a phone
  // going to standby is enough to lose them: a backgrounded tab gets evicted
  // and reloaded, taking every bit of React state with it.
  useEffect(() => {
    if (!open) {
      setDraftReady(false);
      return;
    }
    if (scanned?.length) {
      // Who sold them, and when, is the same for the lot; what each one cost is
      // not, so cost and MRP stay per car.
      // One status for the lot unless the cars arrive with different ones.
      const statuses = new Set(scanned.map((c) => c.status || "In Hand"));
      setSharedKeys(
        new Set<FieldKey>(
          statuses.size > 1 ? ["seller", "orderDate"] : ["seller", "status", "orderDate"],
        ),
      );
      setShared({ ...defaultShared(), status: statuses.size > 1 ? "In Hand" : [...statuses][0] });
      const fromScan = scanned.map(rowFromScan);
      setRows(fromScan);
      setPackPrices({});
      setOpenRows(fromScan[0] ? [fromScan[0].key] : []);
      setRestored(false);
      setDraftReady(true);
      return;
    }
    if (imported?.length) {
      setSharedKeys(new Set<FieldKey>());
      setShared(defaultShared());
      const fromFile = imported.map(rowFromImport);
      setRows(fromFile);
      setPackPrices({});
      setOpenRows(fromFile[0] ? [fromFile[0].key] : []);
      setRestored(false);
      setDraftReady(true);
      return;
    }
    if (seed?.length) {
      // The catalogue fields vary per car here, so none of them are shared —
      // otherwise five different castings would collapse into one row's worth
      // of values.
      setSharedKeys(new Set(DEFAULT_SHARED_KEYS_SEEDED()));
      setShared(defaultShared());
      setRows(seed.map(rowFromCar));
      setRestored(false);
      setDraftReady(true);
      return;
    }

    const draft = readDraft<BulkDraft>(BULK_DRAFT_KEY);
    if (draft && Array.isArray(draft.rows) && draft.rows.length) {
      setRows(draft.rows);
      if (draft.shared) setShared(draft.shared);
      if (Array.isArray(draft.sharedKeys)) setSharedKeys(new Set(draft.sharedKeys));
      setRestored(true);
    } else {
      setRestored(false);
    }
    setDraftReady(true);
  }, [open, seed, scanned, imported]);

  // Gated on draftReady for the same reason as the single-car form: the restore
  // above only schedules its state, so on that commit this would still see the
  // blank table and delete the draft it had just read.
  useEffect(() => {
    if (!open || !draftReady) return;
    const untouchedShared = defaultShared();
    const sharedTouched = FIELDS.some(
      (f) => (shared[f.key] ?? "") !== (untouchedShared[f.key] ?? ""),
    );
    const defaultKeys = DEFAULT_SHARED_KEYS();
    const keysTouched =
      sharedKeys.size !== defaultKeys.size || [...sharedKeys].some((k) => !defaultKeys.has(k));

    if (!bulkDraftHasContent({ rows, shared }) && !sharedTouched && !keysTouched) {
      clearDraft(BULK_DRAFT_KEY);
      return;
    }
    writeDraft<BulkDraft>(BULK_DRAFT_KEY, { rows, shared, sharedKeys: [...sharedKeys] });
  }, [open, draftReady, rows, shared, sharedKeys]);

  const fieldList = FIELDS;
  const sharedFields = useMemo(
    () => fieldList.filter((f) => sharedKeys.has(f.key)),
    [fieldList, sharedKeys],
  );
  const perCarFields = useMemo(
    () => fieldList.filter((f) => !sharedKeys.has(f.key)),
    [fieldList, sharedKeys],
  );

  /** The next pack label no row is using: A, B, C… */
  const nextPackLabel = () => {
    const used = new Set(rows.map((r) => r.pack).filter(Boolean));
    for (let i = 0; i < 26; i++) {
      const l = String.fromCharCode(65 + i);
      if (!used.has(l)) return l;
    }
    return String(used.size + 1);
  };
  /** Cars with something filled in that are not yet in a set. */
  const looseRows = rows.filter(
    (r) => !r.pack && FIELDS.some((f) => !sharedKeys.has(f.key) && (r[f.key] ?? "").trim()),
  );
  const makeSet = () => {
    const label = nextPackLabel();
    const ids = new Set(looseRows.map((r) => r.key));
    setRows((rs) => rs.map((r) => (ids.has(r.key) ? { ...r, pack: label } : r)));
  };
  const ungroup = (label: string) => {
    setRows((rs) => rs.map((r) => (r.pack === label ? { ...r, pack: undefined } : r)));
    setPackPrices((p) => {
      const { [label]: _gone, ...rest } = p;
      return rest;
    });
  };

  const toggleShared = (key: FieldKey) => {
    // Taking a field out of "same for all" hands its value to every car, so each
    // row starts with what it was already showing rather than an empty cell.
    if (sharedKeys.has(key)) {
      const v = (shared[key] ?? "").trim();
      if (v) setRows((rs) => rs.map((r) => ({ ...r, [key]: v })));
    }
    setSharedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const setRow = (key: string, patch: Values) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  /**
   * Whether row `i`'s value in `key` can be copied into the row under it: there is one, it says
   * something else, and it is not a car inside a pack, whose price the box carries.
   */
  const canCopyDown = (i: number, key: FieldKey) => {
    const below = rows[i + 1];
    const v = (rows[i]?.[key] ?? "").trim();
    return Boolean(
      v &&
      below &&
      (below[key] ?? "").trim() !== v &&
      !(below.pack && (key === "cost" || key === "mrp")),
    );
  };
  /** Copy one cell's value into the cell under it, and no further. */
  const copyDown = (i: number, key: FieldKey) => {
    const below = rows[i + 1];
    if (below) setRow(below.key, { [key]: rows[i][key] ?? "" });
  };
  /**
   * The empty cells straight under row `i`, down to the next one that has a value (or a car in a
   * pack, whose price the box carries). Where Fill down puts row `i`'s value.
   */
  const emptyRunBelow = (i: number, key: FieldKey) => {
    const run: string[] = [];
    if (!(rows[i]?.[key] ?? "").trim()) return run;
    for (const r of rows.slice(i + 1)) {
      if ((r[key] ?? "").trim() || (r.pack && (key === "cost" || key === "mrp"))) break;
      run.push(r.key);
    }
    return run;
  };
  /** Copy one cell's value down every empty cell under it, stopping at the next filled one. */
  const fillDown = (i: number, key: FieldKey) => {
    const into = new Set(emptyRunBelow(i, key));
    const v = rows[i][key] ?? "";
    setRows((rs) => rs.map((r) => (into.has(r.key) ? { ...r, [key]: v } : r)));
  };

  /**
   * One scanned car into the table. A field that is the same for all and agrees
   * with the scan stays shared. One that disagrees stops being shared: the cars
   * already here keep the value the batch had (so nothing they showed changes),
   * and the new car gets what was scanned. The shared value itself is left as
   * it was.
   */
  const addScanned = (fields: ScanResult & { mrp?: string; expectedDate?: string }) => {
    const incoming = rowFromScan(fields);
    const has = (r: Row) => FIELDS.some((f) => (r[f.key] ?? "").trim());
    const prior = rows.filter(has);
    const nextShared = { ...shared };
    const nextKeys = new Set(sharedKeys);
    const fill: Values = {};
    const backfill: Values = {};
    for (const [k, raw] of Object.entries(fields) as [FieldKey, string][]) {
      const v = (raw || "").trim();
      if (!v || !(k in incoming)) continue;
      if (!sharedKeys.has(k)) {
        fill[k] = v;
        continue;
      }
      const sv = (shared[k] ?? "").trim();
      if (sv.toLowerCase() === v.toLowerCase()) continue;
      if (!sv && prior.length === 0) {
        nextShared[k] = v;
        continue;
      }
      nextKeys.delete(k);
      backfill[k] = sv;
      fill[k] = v;
    }
    const blank = rows.find((r) => !has(r));
    const made: Row = {
      ...(blank ?? blankRow()),
      ...incoming,
      ...fill,
      key: (blank ?? incoming).key,
    };
    // A field that is still shared is read from the shared value, so the new
    // row carries nothing of its own for it.
    for (const k of nextKeys) made[k] = "";
    setRows((rs) => {
      const back = rs.map((r) => (has(r) ? { ...r, ...backfill } : r));
      return blank ? back.map((r) => (r.key === blank.key ? made : r)) : [...back, made];
    });
    setShared(nextShared);
    setSharedKeys(nextKeys);
  };

  /** Resolve a field for one row: shared value wins when the field is shared. */
  const valueOf = (row: Row, key: FieldKey) => (sharedKeys.has(key) ? shared[key] : row[key]) ?? "";

  // Built once per collection rather than per cell: a table of ten rows would
  // otherwise re-derive the same six lists on every keystroke.
  // Partial: the bulk table carries no case field, so not every OptionField has
  // a list here, and indexing one that is absent is a legitimate "no options".
  const flatOptions: Partial<Record<OptionField, string[]>> = useMemo(
    () => ({
      make: optionsFor("make", cars),
      colour: optionsFor("colour", cars),
      type: optionsFor("type", cars),
      brand: optionsFor("brand", cars),
      assortment: optionsFor("assortment", cars),
      size: optionsFor("size", cars),
      series: optionsFor("series", cars),
      subSeries: optionsFor("subSeries", cars),
      seller: optionsFor("seller", cars),
    }),
    [cars],
  );

  const modelsForMake = useMemo(() => {
    const cache = new Map<string, string[]>();
    return (make: string) => {
      const key = make.trim().toLowerCase();
      let list = cache.get(key);
      if (!list) {
        list = modelOptionsFor(cars, make);
        cache.set(key, list);
      }
      return list;
    };
  }, [cars]);

  const variantsForModel = useMemo(() => {
    const cache = new Map<string, string[]>();
    return (make: string, model: string) => {
      const key = `${make.trim().toLowerCase()}|${model.trim().toLowerCase()}`;
      let list = cache.get(key);
      if (!list) {
        list = variantOptionsFor(cars, make, model);
        cache.set(key, list);
      }
      return list;
    };
  }, [cars]);

  const assortmentsForBrand = useMemo(() => {
    const cache = new Map<string, string[]>();
    return (brand: string) => {
      const key = brand.trim().toLowerCase();
      let list = cache.get(key);
      if (!list) {
        list = assortmentOptionsFor(cars, brand);
        cache.set(key, list);
      }
      return list;
    };
  }, [cars]);

  /**
   * `make`, `model` and `brand` are whichever ones govern this cell — the shared
   * values in the header, the row's own in the table — so the model, variant and
   * assortment columns narrow per row.
   */
  const optionsForCell = (def: FieldDef, make: string, model: string, brand: string) => {
    if (def.key === "model") return modelsForMake(make);
    if (def.key === "variant") return variantsForModel(make, model);
    if (def.key === "assortment") return assortmentsForBrand(brand);
    return def.option ? flatOptions[def.option] : undefined;
  };

  // A row counts once it names a car, from wherever make/model come from.
  const filled = useMemo(
    () =>
      rows.filter(
        (r) => valueOf(r, "make").trim() || valueOf(r, "model").trim() || r.base?.name?.trim(),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, shared, sharedKeys],
  );

  /** The multipacks the scan found, by label, in the order they first appear. */
  const packLabels = useMemo(
    () => [...new Set(rows.map((r) => r.pack).filter((l): l is string => Boolean(l)))],
    [rows],
  );

  const total = useMemo(
    () => filled.reduce((s, r) => s + num(valueOf(r, "cost")), 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filled, shared, sharedKeys],
  );

  /**
   * The closest entry the catalogue already has for each row, by how much of
   * the description agrees. Only worked out for a phone's accordions, which
   * show it; the table has no room for it.
   */
  const catalogMatches = useMemo(() => {
    const map = new Map<string, number>();
    if (!isMobile) return map;
    for (const r of rows) {
      const hit = findDuplicates(
        {
          brand: valueOf(r, "brand"),
          make: valueOf(r, "make"),
          model: valueOf(r, "model"),
          variant: valueOf(r, "variant"),
          colour: valueOf(r, "colour"),
          assortment: valueOf(r, "assortment"),
          series: valueOf(r, "series"),
          subSeries: valueOf(r, "subSeries"),
          carNumber: valueOf(r, "carNumber"),
          year: valueOf(r, "year"),
        },
        catalog,
        { limit: 1 },
      )[0];
      if (hit) map.set(r.key, hit.match);
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMobile, rows, shared, sharedKeys, catalog]);

  /**
   * Real-time preview of the unique Car IDs that will be assigned to each row,
   * based on Brand and Assortment prefix (BRAND/ASSORTMENT/NNN).
   */
  const previewCarIds = useMemo(() => {
    const map = new Map<string, string>();
    const pool = [...cars];
    for (const r of rows) {
      if (r.isoId) {
        const source = cars.find((c) => c.id === r.isoId);
        if (source?.id) {
          map.set(r.key, source.id);
          continue;
        }
      }
      const make = valueOf(r, "make").trim();
      const model = valueOf(r, "model").trim();
      const brand = valueOf(r, "brand").trim();
      const assortment = valueOf(r, "assortment").trim();
      if (make || model || brand || assortment) {
        const dummyCar = {
          ...makeBlankCar(),
          brand,
          assortment,
        };
        const { id, catalogId } = carIdFor(dummyCar, pool);
        map.set(r.key, id);
        pool.push({ ...dummyCar, id, catalogId });
      }
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, shared, sharedKeys, cars]);

  /** Clears the table but leaves the draft: closing is not the same as binning. */
  const reset = () => {
    setRows([blankRow()]);
    setShared(defaultShared());
    setSharedKeys(DEFAULT_SHARED_KEYS());
    setRestored(false);
  };

  /** Cancel, and a batch that has been saved. Both mean the draft is spent. */
  const discard = () => {
    clearDraft(BULK_DRAFT_KEY);
    reset();
  };

  /** The car a row saves as: what the save writes, and what the required-field check reads. */
  const carOf = (r: Row): Diecast => {
    const base = makeBlankCar();
    // The ISO row this came from, if it is still there to update.
    const source = r.isoId ? (cars.find((c) => c.id === r.isoId) ?? null) : null;
    // Inside a pack the box was bought, not the car.
    const cost = r.pack ? 0 : num(valueOf(r, "cost"));
    const mrp = r.pack ? 0 : num(valueOf(r, "mrp"));
    const status = normaliseStatus(valueOf(r, "status")) || "In Hand";
    const orderDate = valueOf(r, "orderDate") || base.orderDate;
    const month = deriveMonth(orderDate);

    const car: Diecast = {
      ...base,
      ...r.base,
      // Converting keeps the row's identity so it moves status in place.
      ...(source ? { id: source.id, sno: source.sno } : {}),
      make: valueOf(r, "make").trim(),
      model: valueOf(r, "model").trim(),
      variant: valueOf(r, "variant").trim(),
      year: valueOf(r, "year").trim(),
      colour: valueOf(r, "colour").trim(),
      type: valueOf(r, "type").trim(),
      brand: valueOf(r, "brand").trim(),
      series: valueOf(r, "series").trim(),
      subSeries: valueOf(r, "subSeries").trim(),
      carNumber: valueOf(r, "carNumber").trim(),
      // "5 Pack" names the box, not the car inside it.
      assortment:
        r.pack && isPackAssortment(valueOf(r, "assortment")) ? "" : valueOf(r, "assortment").trim(),
      size: valueOf(r, "size").trim() || base.size,
      seller: valueOf(r, "seller").trim(),
      status,
      spent: cost,
      mrp,
      ...paymentOf(valueOf(r, "payment"), valueOf(r, "advance"), cost, status),
      orderDate,
      expectedDate: valueOf(r, "expectedDate").trim(),
      orderMonth: month || base.orderMonth,
      date: isInHand(status) ? r.base?.date || orderDate : "",
      month: isInHand(status) ? r.base?.month || month || base.month : "",
    };
    // Retyped into a different casting in the table: it is no longer that catalogue entry.
    if (
      r.base?.catalogId &&
      (["make", "model", "variant", "colour", "assortment"] as const).some(
        (k) => (r.base?.[k] ?? "").trim() !== car[k],
      )
    )
      car.catalogId = "";
    // A file's display name stands unless the row was renamed here.
    const renamed = (["make", "model", "variant", "year"] as const).some(
      (k) => (r.base?.[k] ?? "") !== car[k],
    );
    car.name = r.base?.name && !renamed ? r.base.name : buildCarName(car) || r.base?.name || "";
    return car;
  };

  /**
   * What each named row is still missing, by row key: the same rule the add-a-car form and the
   * CSV preview enforce. A car inside a pack has neither price nor assortment of its own; the box
   * carries them.
   */
  const missingByRow = useMemo(() => {
    const out = new Map<string, Set<FieldKey>>();
    for (const r of filled) {
      const keys = new Set(
        missingRequired(carOf(r))
          .map((m) => (m.key === "spent" ? "cost" : m.key) as FieldKey)
          .filter((k) => !(r.pack && (k === "assortment" || k === "cost" || k === "mrp"))),
      );
      if (keys.size) out.set(r.key, keys);
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- carOf reads rows, shared and cars
  }, [filled, cars]);

  /** A field some named row is missing: its shared input, when it is shared, is marked. */
  const missingAnywhere = useMemo(
    () => new Set([...missingByRow.values()].flatMap((k) => [...k])),
    [missingByRow],
  );
  /** The required-field list names cost "spent", after the car's field. */
  const isRequired = (key: FieldKey) => REQUIRED_KEYS.has(key === "cost" ? "spent" : key);

  const save = async () => {
    if (missingByRow.size > 0) {
      const fields = [...new Set([...missingByRow.values()].flatMap((k) => [...k]))]
        .map((k) => FIELDS.find((f) => f.key === k)?.label ?? k)
        .join(", ");
      toast.error(
        `${missingByRow.size} ${missingByRow.size === 1 ? "car is" : "cars are"} missing a required field`,
        { description: `Fill in the cells marked in red: ${fields}.` },
      );
      return;
    }
    if (filled.length === 0) {
      toast.error("Nothing to add", { description: "Give at least one row a make or model." });
      return;
    }

    setSaving(true);
    try {
      const toAdd: Diecast[] = [];
      /** The pack each car in toAdd is inside, "" for a single car. */
      const labels: string[] = [];
      let converted = 0;
      for (const r of filled) {
        // The ISO row this came from, if it is still there to update.
        const source = r.isoId ? (cars.find((c) => c.id === r.isoId) ?? null) : null;
        const car = carOf(r);
        if (source) {
          // updateCar re-derives the shipping ID too, since an ISO row had no
          // seller or dates to build one from.
          updateCar(car);
          converted++;
        } else {
          toAdd.push(car);
          labels.push(r.pack || "");
        }
      }

      // Singles first, then each multipack as its box followed by the cars inside
      // it. The cars name the box by its place in this list ("@n"); the store
      // swaps in its real ID once it has numbered the batch.
      const final: Diecast[] = toAdd.filter((_, i) => !labels[i]);
      const packLabels = [...new Set(labels.filter(Boolean))];
      for (const label of packLabels) {
        const inside = toAdd.filter((_, i) => labels[i] === label);
        const n = inside.length;
        const brands = new Set(inside.map((c) => c.brand).filter(Boolean));
        const makes = new Set(inside.map((c) => c.make).filter(Boolean));
        const brand = brands.size === 1 ? [...brands][0] : "";
        const status = inside[0].status;
        const orderDate = inside[0].orderDate;
        const month = deriveMonth(orderDate);
        const price = packPrices[label] ?? { cost: "", mrp: "" };
        const spent = num(price.cost);
        const first = filled.find((r) => r.pack === label) ?? filled[0];
        const base = makeBlankCar();
        const box: Diecast = {
          ...base,
          brand,
          make: makes.size === 1 ? [...makes][0] : "Assorted",
          model: `${n} Pack`,
          assortment: `${n} Pack`,
          series: inside[0].series,
          size: inside[0].size,
          seller: inside[0].seller,
          status,
          spent,
          mrp: num(price.mrp),
          ...paymentOf(valueOf(first, "payment"), valueOf(first, "advance"), spent, status),
          orderDate,
          expectedDate: inside[0].expectedDate,
          orderMonth: month || base.orderMonth,
          date: isInHand(status) ? orderDate : "",
          month: isInHand(status) ? month || base.month : "",
        };
        box.name = [brand, `${n} Pack`].filter(Boolean).join(" ");
        const at = final.length;
        final.push(box, ...inside.map((c) => ({ ...c, packOf: `@${at}` })));
      }
      toAdd.length = 0;
      toAdd.push(...final);

      let addedCars: Diecast[] = [];
      if (toAdd.length > 0) {
        addedCars = bulkAddCars(toAdd);
      }

      const added = toAdd.length;
      const assignedIds = addedCars.map((c) => c.id).filter(Boolean);
      const idSummary =
        assignedIds.length > 0
          ? assignedIds.length <= 3
            ? ` (${assignedIds.join(", ")})`
            : ` (${assignedIds[0]} … ${assignedIds[assignedIds.length - 1]})`
          : "";

      toast.success(
        [
          added
            ? packLabels.length
              ? `Added ${added} rows, including ${packLabels.length} multipack${packLabels.length === 1 ? "" : "s"} with the cars inside${idSummary}`
              : `Added ${added} car${added === 1 ? "" : "s"}${idSummary}`
            : "",
          converted ? `${converted} moved off your wishlist` : "",
        ]
          .filter(Boolean)
          .join(" · "),
      );
      discard();
      setOpen(false);
      onSaved?.();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) reset();
      }}
    >
      {trigger ? <DialogTrigger asChild>{trigger}</DialogTrigger> : null}
      {/* Near the full width of the screen on a desktop: this is a spreadsheet,
          and every field moved out of "same for all" is another column. It had
          been asking for 5xl and getting 32rem. */}
      <DialogContent
        hideClose={isMobile}
        // On a phone it is a fixed-height column, and a fixed-height grid
        // squeezes anything with overflow hidden down to its border — the list
        // of common fields was one line. A flex column whose children keep their
        // height scrolls instead.
        className="max-h-[90vh] overflow-y-auto max-sm:inset-0 max-sm:flex max-sm:h-[100dvh] max-sm:max-h-[100dvh] max-sm:flex-col max-sm:rounded-none max-sm:[&>*]:shrink-0 sm:max-w-[min(96rem,95vw)]"
      >
        {/* A phone: one pinned line — upload, the title, close — with the
            template beside upload. The rest scrolls under it. */}
        {isMobile && (
          <div className="sticky -top-4 z-20 -mx-4 flex items-center gap-1 border-b border-border bg-background px-3 pb-2 pt-3">
            {onSwitchToUpload && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-9 shrink-0"
                aria-label="Upload CSV"
                title="Upload CSV"
                onClick={onSwitchToUpload}
              >
                <Upload className="size-4" />
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-9 shrink-0"
              aria-label="Download the CSV template"
              title="Download the CSV template"
              onClick={() => downloadCsv("template.csv", generateDiecastCsvTemplate())}
            >
              <Download className="size-4" />
            </Button>
            <DialogTitle className="min-w-0 flex-1 truncate text-center text-base">
              Add cars in bulk
            </DialogTitle>
            <DialogClose asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-9 shrink-0"
                aria-label="Close"
              >
                <X className="size-4" />
              </Button>
            </DialogClose>
          </div>
        )}
        {isMobile && (
          <DialogDescription>
            Pick which fields are the same for every car in this order. Open a car to fill in the
            rest.
          </DialogDescription>
        )}
        {!isMobile && (
          <DialogHeader>
            <div className="flex items-center gap-2">
              <div className="grid size-8 place-items-center rounded-lg bg-primary/15 text-primary">
                <Layers className="size-4" />
              </div>
              <DialogTitle>Add cars in bulk</DialogTitle>
            </div>
            <DialogDescription>
              {isMobile
                ? "Pick which fields are the same for every car in this order. Open a car to fill in the rest."
                : "Pick which fields are the same for every car in this order. The rest become columns you fill in per car."}
            </DialogDescription>
            {/* Both ways of getting a batch in, in the one dialog that is about
              batches. Upload CSV used to be a third button in the add-car
              header, and the template download sat in a "Data" row beside
              Export — several screens from the importer that reads it. */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {onSwitchToUpload && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="gap-1.5"
                  onClick={onSwitchToUpload}
                >
                  <Upload className="size-4" />
                  Upload CSV
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5"
                onClick={() => downloadCsv("template.csv", generateDiecastCsvTemplate())}
                title="Download the CSV template"
              >
                <Download className="size-4" />
                CSV template
              </Button>
              <span className="text-xs text-muted-foreground">
                The template carries every column in the order the importer reads them.
              </span>
            </div>
          </DialogHeader>
        )}

        {restored && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-primary/40 bg-primary/10 px-3 py-2 text-xs">
            <span className="flex items-center gap-2 text-foreground">
              <RotateCcw className="size-3.5 shrink-0 text-primary" />
              Picked up where you left off — nothing you typed was lost.
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-6 px-2 text-xs"
              onClick={discard}
            >
              Start fresh
            </Button>
          </div>
        )}

        <section className="space-y-3 rounded-lg border border-border p-3">
          <h3 className="text-xs uppercase tracking-wider text-muted-foreground">
            Same for all — click a field to move it in or out
          </h3>
          <div className="flex flex-wrap gap-1.5">
            {fieldList.map((f) => {
              const on = sharedKeys.has(f.key);
              return (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => toggleShared(f.key)}
                  aria-pressed={on}
                  className={`rounded-full border px-2.5 py-1 text-xs transition-colors ${
                    on
                      ? "border-primary/50 bg-primary/10 text-primary"
                      : "border-border text-muted-foreground hover:bg-muted/50"
                  }`}
                >
                  {f.label}
                </button>
              );
            })}
          </div>

          {sharedFields.length > 0 && !isMobile && (
            <div className="grid gap-3 border-t border-border pt-3 sm:grid-cols-2 lg:grid-cols-4">
              {sharedFields.map((f) => (
                <div key={f.key} className="space-y-1.5">
                  <Label
                    htmlFor={`bulk-${f.key}`}
                    className={missingAnywhere.has(f.key) ? "text-destructive" : undefined}
                  >
                    {f.label}
                    {isRequired(f.key) && <span className="text-destructive"> *</span>}
                  </Label>
                  <FieldInput
                    def={f}
                    value={shared[f.key] ?? ""}
                    options={optionsForCell(
                      f,
                      shared.make ?? "",
                      shared.model ?? "",
                      shared.brand ?? "",
                    )}
                    onChange={(v) => setShared((s) => ({ ...s, [f.key]: v }))}
                  />
                </div>
              ))}
            </div>
          )}
        </section>

        {/* On a phone the values stand outside the frame, as their own list. */}
        {sharedFields.length > 0 && isMobile && (
          <IosGroup>
            {sharedFields.map((f) => (
              <IosRow key={f.key} label={f.label}>
                <FieldInput
                  ios
                  def={f}
                  value={shared[f.key] ?? ""}
                  options={optionsForCell(
                    f,
                    shared.make ?? "",
                    shared.model ?? "",
                    shared.brand ?? "",
                  )}
                  onChange={(v) => setShared((s) => ({ ...s, [f.key]: v }))}
                />
              </IosRow>
            ))}
          </IosGroup>
        )}

        {packLabels.map((label) => {
          const price = packPrices[label] ?? { cost: "", mrp: "" };
          const set = (patch: Partial<{ cost: string; mrp: string }>) =>
            setPackPrices((p) => ({ ...p, [label]: { ...price, ...patch } }));
          const n = rows.filter((r) => r.pack === label).length;
          return (
            <section key={label} className="space-y-3 rounded-lg border border-border p-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs uppercase tracking-wider text-muted-foreground">
                  Set {label} — one box with {n} car{n === 1 ? "" : "s"} inside it
                </h3>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  onClick={() => ungroup(label)}
                >
                  Ungroup
                </Button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor={`bulk-pack-cost-${label}`}>Paid for the pack</Label>
                  <Input
                    id={`bulk-pack-cost-${label}`}
                    type="number"
                    inputMode="decimal"
                    placeholder="999"
                    value={price.cost}
                    onChange={(e) => set({ cost: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`bulk-pack-mrp-${label}`}>Pack MRP</Label>
                  <Input
                    id={`bulk-pack-mrp-${label}`}
                    type="number"
                    inputMode="decimal"
                    placeholder="1199"
                    value={price.mrp}
                    onChange={(e) => set({ mrp: e.target.value })}
                  />
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                The box is saved with this price. Each car inside is saved too, linked to the box,
                and costs nothing of its own.
              </p>
            </section>
          );
        })}

        {perCarFields.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
            Every field is shared. Move at least one out of “same for all” to list cars
            individually.
          </p>
        ) : isMobile ? (
          <Accordion
            // One car open at a time: a phone has room for one form.
            type="single"
            collapsible
            value={openRows[0] ?? ""}
            onValueChange={(v) => setOpenRows(v ? [v] : [])}
            className="rounded-lg border border-border px-3"
          >
            {rows.map((r, i) => {
              const name = [valueOf(r, "make"), valueOf(r, "model")].filter(Boolean).join(" ");
              const cost = num(valueOf(r, "cost"));
              return (
                <AccordionItem key={r.key} value={r.key}>
                  <AccordionTrigger className="gap-2 py-3 text-left hover:no-underline">
                    <span className="min-w-0 flex-1">
                      {catalogMatches.has(r.key) && (
                        <span
                          title="The closest entry the catalogue already has"
                          className="mb-1 inline-block rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground"
                        >
                          In catalogue · {catalogMatches.get(r.key)}% match
                        </span>
                      )}
                      <span className="block truncate text-sm font-semibold">
                        {name || `Car ${i + 1}`}
                      </span>
                      <span className="block truncate text-xs font-normal text-muted-foreground">
                        {[valueOf(r, "colour"), valueOf(r, "series"), previewCarIds.get(r.key)]
                          .filter(Boolean)
                          .join(" · ") || "Tap to fill in"}
                        {cost > 0 ? ` · ${inrFull(cost)}` : ""}
                      </span>
                    </span>
                  </AccordionTrigger>
                  <AccordionContent>
                    <IosGroup className="mb-1">
                      {perCarFields
                        .filter((f) => !(r.pack && (f.key === "cost" || f.key === "mrp")))
                        .map((f) => (
                          <IosRow key={f.key} label={f.label}>
                            <FieldInput
                              ios
                              def={f}
                              value={r[f.key] ?? ""}
                              options={optionsForCell(
                                f,
                                valueOf(r, "make"),
                                valueOf(r, "model"),
                                valueOf(r, "brand"),
                              )}
                              onChange={(v) => setRow(r.key, { [f.key]: v })}
                            />
                          </IosRow>
                        ))}
                    </IosGroup>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="mt-3 gap-1.5 text-destructive"
                      disabled={rows.length === 1}
                      onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
                    >
                      <Trash2 className="size-3.5" />
                      Remove this car
                    </Button>
                  </AccordionContent>
                </AccordionItem>
              );
            })}
          </Accordion>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-max min-w-full text-sm">
              <thead className="bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-2.5 py-2 text-left font-medium whitespace-nowrap">
                    Car ID (Auto)
                  </th>
                  {perCarFields.map((f) => (
                    <th
                      key={f.key}
                      className={`${COL_W[f.key] ?? "min-w-[10rem]"} whitespace-nowrap px-2 py-2 text-left font-medium`}
                    >
                      {f.label}
                      {isRequired(f.key) && <span className="text-destructive"> *</span>}
                    </th>
                  ))}
                  <th className="w-10 px-2 py-2" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr
                    key={r.key}
                    // Tinted so it is obvious at a glance which rows are being
                    // converted off the ISO list rather than newly added.
                    className={`border-t border-border ${r.isoId ? "bg-sky-500/[0.06]" : ""}`}
                    title={
                      r.isoId
                        ? "From your wishlist — this entry is updated, not duplicated"
                        : undefined
                    }
                  >
                    <td className="p-1 whitespace-nowrap">
                      {previewCarIds.get(r.key) ? (
                        <span
                          className="inline-flex items-center gap-1 font-mono text-xs font-semibold px-2 py-1 rounded bg-muted/60 text-foreground border border-border/60"
                          title={
                            r.isoId
                              ? `Keeps existing wishlist ID: ${previewCarIds.get(r.key)}`
                              : `Auto-generated Car ID: ${previewCarIds.get(r.key)}`
                          }
                        >
                          <Tag className="size-3 text-primary shrink-0" />
                          {previewCarIds.get(r.key)}
                          {r.isoId && (
                            <span className="text-xs text-muted-foreground font-normal">
                              (Wishlist)
                            </span>
                          )}
                        </span>
                      ) : (
                        <span className="font-mono text-xs text-muted-foreground px-2 py-1">—</span>
                      )}
                    </td>
                    {perCarFields.map((f) =>
                      r.pack && (f.key === "cost" || f.key === "mrp") ? (
                        <td
                          key={f.key}
                          className={`${COL_W[f.key] ?? "min-w-[10rem]"} p-1 text-xs text-muted-foreground`}
                        >
                          In pack {r.pack}
                        </td>
                      ) : (
                        <td
                          key={f.key}
                          className={`${COL_W[f.key] ?? "min-w-[10rem]"} group/cell relative p-1 ${
                            missingByRow.get(r.key)?.has(f.key) ? "bg-destructive/15" : ""
                          }`}
                        >
                          <FieldInput
                            def={f}
                            compact
                            value={r[f.key] ?? ""}
                            options={optionsForCell(
                              f,
                              valueOf(r, "make"),
                              valueOf(r, "model"),
                              valueOf(r, "brand"),
                            )}
                            onChange={(v) => setRow(r.key, { [f.key]: v })}
                          />
                          {/* Hang off the bottom of a filled cell while it is pointed at: copy to
                              the row below when it says something else, and fill down when two or
                              more empty cells follow, which one copy would not reach. */}
                          {(canCopyDown(i, f.key) || emptyRunBelow(i, f.key).length > 1) && (
                            <div className="absolute -bottom-3.5 left-1/2 z-10 flex -translate-x-1/2 gap-1 opacity-0 transition-opacity focus-within:opacity-100 group-hover/cell:opacity-100 group-focus-within/cell:opacity-100">
                              {canCopyDown(i, f.key) && (
                                <button
                                  type="button"
                                  onClick={() => copyDown(i, f.key)}
                                  aria-label={`Copy ${f.label.toLowerCase()} to the row below`}
                                  title="Copy to the row below"
                                  className={COPY_BTN}
                                >
                                  <ArrowDown className="size-4" />
                                </button>
                              )}
                              {emptyRunBelow(i, f.key).length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => fillDown(i, f.key)}
                                  aria-label={`Fill ${f.label.toLowerCase()} down the ${emptyRunBelow(i, f.key).length} empty rows below`}
                                  title={`Fill down the ${emptyRunBelow(i, f.key).length} empty rows below`}
                                  className={COPY_BTN}
                                >
                                  <ArrowDownToLine className="size-4" />
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      ),
                    )}
                    <td className="p-1 text-right">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8"
                        aria-label={`Remove row ${i + 1}`}
                        disabled={rows.length === 1}
                        onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* One car from a web page, added as a row. The page photo is not kept:
            bulk rows have no photo column. */}
        <CarLinkField onFound={({ fields }) => addScanned(fields)} />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setRows((rs) => [...rs, blankRow()])}
            >
              <Plus className="size-4" />
              Add another
            </Button>
            <Button variant="outline" size="sm" onClick={() => setScanOpen(true)}>
              <ScanLine className="size-4" />
              Scan another
            </Button>
            {looseRows.length >= 2 && (
              <Button
                variant="outline"
                size="sm"
                onClick={makeSet}
                title="Save these cars as one set: a box with the cars inside it"
              >
                <Layers className="size-4" />
                Make these a set
              </Button>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            {filled.length} car{filled.length === 1 ? "" : "s"}
            {total > 0 ? ` · ${inrFull(total)} total` : ""}
            {missingByRow.size > 0 && (
              <span className="text-destructive"> · {missingByRow.size} incomplete</span>
            )}
          </p>
        </div>

        {/* A phone keeps these in view: Cancel left, Add right, pinned to the
            bottom of the sheet while the form scrolls above them. */}
        <DialogFooter className="max-sm:sticky max-sm:bottom-[calc(-1*max(1rem,env(safe-area-inset-bottom)))] max-sm:z-10 max-sm:-mx-4 max-sm:-mb-[max(1rem,env(safe-area-inset-bottom))] max-sm:flex-row max-sm:items-center max-sm:justify-between max-sm:border-t max-sm:bg-background max-sm:px-4 max-sm:pt-3 max-sm:pb-[max(1.75rem,calc(0.75rem+env(safe-area-inset-bottom)))]">
          <Button
            variant="ghost"
            onClick={() => {
              discard();
              setOpen(false);
            }}
            disabled={saving}
          >
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={saving || filled.length === 0}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : null}
            Add {filled.length || ""} car{filled.length === 1 ? "" : "s"}
          </Button>
        </DialogFooter>
      </DialogContent>
      <CarScanDialog open={scanOpen} onOpenChange={setScanOpen} onApply={addScanned} />
    </Dialog>
  );
}
