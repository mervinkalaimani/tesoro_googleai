import { createFileRoute } from "@tanstack/react-router";
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown, ChevronUp, Filter, RefreshCw, Search, X } from "lucide-react";
import type { Diecast } from "@/lib/types";
import { useApp } from "@/lib/store";
import { useCars } from "@/lib/cars-store";
import { useCatalog } from "@/lib/catalog-store";
import { applyCatalogToCar } from "@/lib/catalog-sync";
import { useCarsActions } from "@/lib/cars-store";
import { toast } from "sonner";
import { SelectionBar, Tick } from "@/components/selection";
import { ShippingBatchDialog } from "@/components/shipping-batch-dialog";
import { isPackMember, packMemberIds, packSizes } from "@/lib/pack";
import { FilterChipDropdown, ToggleChip } from "@/components/filter-chips";
import { filterRows } from "@/lib/search";
import { StatusPill, CostCell, CarListCard, advanceText } from "@/components/cars-table";
import {
  CarMarkOverlay,
  CarMarks,
  ChaseMark,
  FavouriteMark,
  ChangedDot,
} from "@/components/car-marks";
import { CarThumb } from "@/components/car-thumb";
import { useCarDrawer } from "@/components/car-details-drawer";
import { CarFormDialog } from "@/components/car-form-dialog";
import { BlisterTile, CarOverlay } from "@/components/blister-tile";
import { IosGroup, IosPicker, IosRow } from "@/components/ios-field";
import { Switch } from "@/components/ui/switch";
import { BLISTER_GRID_COLS, GRID_COLS, ViewToggle, type ViewMode } from "@/components/view-toggle";
import { PageHeading, usePinnedFlag } from "@/components/page-header";
import { useRegisterExportScope } from "@/lib/export-scope";
import { inr, mrpRatio, formatDayMonthYear, inrPrice } from "@/lib/format";
import { sortCars } from "@/lib/status-order";
import { STATUSES, normaliseStatus, statusLabel } from "@/lib/status";
import { groupCopies } from "@/lib/copies";
import { CopiesBadge } from "@/components/copies-badge";
import { Button } from "@/components/ui/button";
import { CyclePill } from "@/components/segment-control";
import { SortSelect, type SortDir } from "@/components/filter-select";
import { compareCarNumbers } from "@/lib/car-number";
import { carNumberOf, carSubLine } from "@/lib/car-subline";
import { toDateInputValue } from "@/lib/date-utils";
import { FlipList } from "@/components/motion";
import { cn } from "@/lib/utils";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";

export const Route = createFileRoute("/inventory")({
  head: () => ({
    meta: [
      { title: "My Cars | VIIV" },
      {
        name: "description",
        content: "Browse your diecast cars with filters, car details, status, seller and spend.",
      },
      { property: "og:title", content: "My Cars | VIIV" },
      {
        property: "og:description",
        content: "Browse your diecast cars with filters, car details, status, seller and spend.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  // Lets the dashboard KPIs deep-link straight into a filtered inventory.
  validateSearch: (search: Record<string, unknown>): { status?: string } => {
    const status = search.status;
    return typeof status === "string" && status.trim() ? { status } : {};
  },
  component: InventoryPage,
});

function countBy(items: Diecast[], key: (r: Diecast) => string) {
  const m = new Map<string, number>();
  for (const it of items) {
    const k = key(it);
    if (!k) continue;
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return [...m.entries()]
    .map(([name, value]) => ({ name, value }))
    .sort((a, b) => b.value - a.value);
}

/**
 * Series sits next to Brand because it belongs to one — "Car Culture" is a Hot
 * Wheels idea and means nothing under Mini GT. It needs no special wiring to
 * follow the brand: every dropdown's options are counted from the rows the
 * *other* filters leave behind, so picking a brand narrows Series to that
 * brand's own, and picking a series narrows Brand to the one that prints it.
 *
 * Assortment is gone. It is the field the catalogue keys a casting's ID on and
 * the one already shown on every card, so filtering by it repeated what the
 * list was telling you while costing a slot in a row that had run out of them.
 */
const FILTERS = [
  { key: "brand", label: "Brand", get: (r: Diecast) => r.brand || "" },
  { key: "make", label: "Make", get: (r: Diecast) => r.make || "" },
  { key: "model", label: "Model", get: (r: Diecast) => r.model || "" },
  { key: "series", label: "Series", get: (r: Diecast) => r.series || "" },
  { key: "seller", label: "Seller", get: (r: Diecast) => r.seller || "" },
] as const;

type FilterKey = (typeof FILTERS)[number]["key"];

/**
 * Pairs where the narrowing runs one way only: the key is the dropdown, the
 * value is the filter it ignores when counting its own options.
 *
 * Brand ignores Series. Series belongs to a brand, so a brand narrows it — but
 * going the other way collapsed Brand to the single brand that prints whatever
 * series was picked, and you could no longer see, let alone reach, the others.
 * The car list is still filtered by both; this is only about what the dropdown
 * offers you next.
 */
const ONE_WAY: Partial<Record<FilterKey, FilterKey>> = { brand: "series" };

const EMPTY_FILTERS: Record<FilterKey, string> = {
  make: "all",
  model: "all",
  brand: "all",
  series: "all",
  seller: "all",
};

type SortKey =
  "added" | "sno" | "value" | "cost" | "model" | "brand" | "series" | "subSeries" | "carNumber";

/** Each order with the direction it starts in; picking it again flips it. */
const SORT_OPTIONS: { value: SortKey; label: string; dir: SortDir }[] = [
  { value: "added", label: "Date added", dir: "desc" },
  { value: "sno", label: "Serial no", dir: "asc" },
  { value: "value", label: "Value", dir: "desc" },
  { value: "cost", label: "Cost", dir: "desc" },
  { value: "model", label: "Model", dir: "asc" },
  { value: "brand", label: "Brand", dir: "asc" },
  { value: "series", label: "Series", dir: "asc" },
  { value: "subSeries", label: "Sub series", dir: "asc" },
  { value: "carNumber", label: "Car number", dir: "asc" },
];

const LOAD_BATCH = 50;

/**
 * What the car cost against what it lists for. Returns null when either side is
 * missing, or when the two agree — a delta of zero is noise, not information.
 */
function priceDelta(spent: number, mrp: number) {
  if (!spent || !mrp) return null;
  const diff = Math.round(spent - mrp);
  if (diff === 0) return null;
  const ratio = mrpRatio(spent, mrp);
  return {
    text: inr(Math.abs(diff)),
    over: diff > 0,
    hint: ratio ? `${ratio.text} ${ratio.over ? "over" : "under"} MRP` : undefined,
  };
}

function Metric({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <div className="min-w-0">
      <div className="text-xs uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className={`mt-0.5 truncate text-sm font-semibold tabular-nums ${className ?? ""}`}>
        {value}
      </div>
    </div>
  );
}

/**
 * Spend, list price, and the gap between them, on one line: what it cost, big;
 * what it lists for, quiet; and the gap as a small pill that only appears when
 * there is one. No labels — ₹565 next to "MRP ₹549" needs none.
 */
function PriceStrip({ car, spentOverride }: { car: Diecast; spentOverride?: number }) {
  const spent = spentOverride ?? car.spent ?? 0;
  const mrp = spentOverride === undefined ? car.mrp || 0 : 0;
  const diff = spent > 0 && mrp > 0 ? Math.round(spent - mrp) : 0;

  return (
    <div className="flex items-end justify-between gap-2 whitespace-nowrap">
      <div className="min-w-0">
        <div className="text-sm font-semibold tabular-nums leading-none md:text-base">
          {spent ? inr(spent) : "—"}
        </div>
        {mrp > 0 && (
          <div className="mt-0.5 text-[11px] tabular-nums text-muted-foreground md:text-xs">
            MRP {inrPrice(mrp)}
          </div>
        )}
      </div>
      {diff !== 0 && (
        <span
          className={cn(
            "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums md:text-xs",
            diff > 0
              ? "bg-rose-500/15 text-rose-600 dark:text-rose-400"
              : "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
          )}
        >
          {diff > 0 ? "+" : "−"}
          {inr(Math.abs(diff))}
        </span>
      )}
    </div>
  );
}

/**
 * Under the photograph, only when there is something to show: the mark for a
 * casting held in several copies. What a car cost is not on the card.
 *
 * `inside` is for a tile that is already one button, where a second one for the
 * copies mark would be a button in a button.
 */
export function InventoryCard({
  car,
  onOpen,
  copies = 1,
  copiesTotal,
  expanded = false,
  onToggleCopies,
  showStatus = true,
}: {
  car: Diecast;
  onOpen: () => void;
  /** How many copies of this casting this tile stands for. 1 hides the mark. */
  copies?: number;
  /** What all the copies cost together, shown in place of this one is spend. */
  copiesTotal?: number;
  expanded?: boolean;
  onToggleCopies?: () => void;
  /** The status pill on the photograph. My Cars leaves it off. */
  showStatus?: boolean;
}) {
  return (
    <article className="card-elevated flex flex-col overflow-hidden">
      <div className="relative">
        <button type="button" onClick={onOpen} className="block w-full">
          <CarThumb car={car} className="aspect-[534/658] w-full" />
        </button>

        <CarMarkOverlay car={car} />
        <CarOverlay
          car={car}
          brandOnly
          small
          suffix={
            copies > 1 ? (
              // The count sits in the line, and opens the copies as the foot's badge did.
              <button
                type="button"
                onClick={onToggleCopies}
                disabled={!onToggleCopies}
                aria-expanded={expanded}
                title={expanded ? "Hide the copies" : "Show every copy"}
                className="pointer-events-auto font-semibold text-primary"
              >
                {copies}×
              </button>
            ) : undefined
          }
        />

        <div className="pointer-events-none absolute left-2 top-2">
          {showStatus && <StatusPill status={car.status} className="shadow-xs backdrop-blur-sm" />}
        </div>
      </div>
    </article>
  );
}

/** While picking, a card carries a tick and a ring. Otherwise it is left exactly as it was. */
function Pickable({
  on,
  ticked,
  label,
  onTick,
  children,
}: {
  on: boolean;
  ticked: boolean;
  label: string;
  onTick: () => void;
  children: ReactNode;
}) {
  if (!on) return <>{children}</>;
  return (
    <div className={cn("relative grid min-w-0 rounded-3xl", ticked && "ring-2 ring-primary")}>
      {children}
      <Tick
        label={label}
        ticked={ticked}
        onTick={onTick}
        className="!absolute left-3 top-3 z-10 drop-shadow-md [&>input]:size-5 [&>input]:[color-scheme:light]"
      />
    </div>
  );
}

function InventoryPage() {
  const { query } = useApp();
  const data = useCars();
  const { packMembers, catalog } = useCatalog();
  const { bulkUpdateCars } = useCarsActions();
  const { open: openDrawer } = useCarDrawer();

  const [filters, setFilters] = useState<Record<FilterKey, string>>(EMPTY_FILTERS);
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const search = Route.useSearch();
  // Seeded from ?status= so a KPI click lands on a pre-filtered table; the
  // chips remain free to change it afterwards. Defaults to "Available".
  const [status, setStatus] = useState(search.status ?? "In Hand");
  const [isScrolled, setIsScrolled] = useState(false);
  // Whether the toolbar band has reached the top bar and is riding over the list.
  const bandRef = useRef<HTMLDivElement>(null);
  const regionRef = useRef<HTMLDivElement>(null);
  const segmentRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  // True once the chips would not fit on the segment control's line.
  const [chipsCollapsed, setChipsCollapsed] = useState(false);
  // On a wide screen the Filters button lays the chips out over the status control.
  const [chipsOpen, setChipsOpen] = useState(false);
  const actionsRef = useRef<HTMLDivElement>(null);
  const filterBtnRef = useRef<HTMLButtonElement>(null);
  // How far the Filters button slides to sit at the end of the row when it becomes the close X.
  const [shift, setShift] = useState(0);
  const slideAway = chipsCollapsed && chipsOpen;
  const away = cn(
    "transition-[translate,opacity] duration-300 ease-out",
    slideAway && "pointer-events-none translate-y-full opacity-0",
  );
  usePinnedFlag(isScrolled);

  // Collapse the chips into the Filters button the moment they would no longer sit on
  // the status control's line: their one-line width (measured unseen) plus the status
  // control and the hairline between them against the room there is.
  useEffect(() => {
    const region = regionRef.current;
    const seg = segmentRef.current;
    const meas = measureRef.current;
    if (!region || !seg || !meas) return;
    const check = () => {
      if (!meas.offsetWidth) return; // below md the chips are not drawn at all
      const need = seg.offsetWidth + 8 + 1 + 8 + meas.offsetWidth;
      setChipsCollapsed(region.clientWidth < need);
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(region);
    ro.observe(meas);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(
        window.scrollY > 0 &&
          (bandRef.current?.getBoundingClientRect().top ?? 999) <=
            (window.innerWidth >= 768 ? 65 : 57),
      );
    };
    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  useEffect(() => {
    if (search.status) setStatus(search.status);
  }, [search.status]);
  const [sort, setSort] = useState<SortKey>("added");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [view, setView] = useState<ViewMode>("blister");
  const [syncing, setSyncing] = useState(false);

  /**
   * The car form's Refresh button, applied to the whole collection.
   *
   * A row filed before its catalogue entry was corrected keeps the old
   * spelling: the propagate trigger skips any row whose name or price has
   * drifted, so a correction never reaches it. This is that correction, asked
   * for rather than applied, for every row at once.
   *
   * It reads the catalogue already in memory rather than fetching it first --
   * the realtime listener keeps that current, and a fetch would hand back a
   * list this closure could not see anyway.
   */
  const syncFromCatalogue = () => {
    setSyncing(true);
    try {
      const byId = new Map(catalog.map((c) => [c.car_id.toUpperCase(), c]));
      const changed: Diecast[] = [];
      for (const car of data) {
        const entry = car.catalogId ? byId.get(car.catalogId.toUpperCase()) : undefined;
        if (!entry) continue;
        const next = applyCatalogToCar(car, entry);
        if (next.changed) changed.push(next.car);
      }
      if (changed.length === 0) {
        toast.success("Every car already matches the catalogue");
        return;
      }
      bulkUpdateCars(changed, `Updated ${changed.length} from the catalogue`);
      toast.success(
        `${changed.length} ${changed.length === 1 ? "car" : "cars"} updated from the catalogue`,
        { description: "What you paid, who you bought from and every date are untouched." },
      );
    } finally {
      setSyncing(false);
    }
  };
  const [chaseOnly, setChaseOnly] = useState(false);
  const [favOnly, setFavOnly] = useState(false);

  const [visibleCount, setVisibleCount] = useState(LOAD_BATCH);

  // Editing and deleting are no longer reachable from this page — a car is
  // edited from the car, and deleted from inside that edit — so the dialogs
  // that used to be hosted down here have gone with the buttons that raised
  // them.
  const [addOpen, setAddOpen] = useState(false);

  const sentinelRef = useRef<HTMLDivElement | null>(null);

  /**
   * Cars that only come inside a box are not listed on their own.
   *
   * A five-pack is one thing you bought, so it is one row. Its five castings
   * are still in the catalogue and still open from inside the pack — they just
   * do not sit in your collection pretending to be five separate purchases.
   * Nothing is deleted: the toggle below puts them back.
   */
  const memberIds = useMemo(() => packMemberIds(packMembers), [packMembers]);
  const sizeOfPack = useMemo(() => packSizes(catalog, packMembers), [catalog, packMembers]);
  const [hideInPacks, setHideInPacks] = useState(true);
  const inPackCount = useMemo(
    () => data.filter((c) => isPackMember(c, memberIds)).length,
    [data, memberIds],
  );

  const searched = useMemo(() => {
    const rolled = hideInPacks ? data.filter((c) => !isPackMember(c, memberIds)) : data;
    return filterRows(rolled, query);
  }, [data, query, hideInPacks, memberIds]);

  const applyFilters = (
    rows: Diecast[],
    f: Record<FilterKey, string>,
    ...skip: (FilterKey | undefined)[]
  ) =>
    rows.filter((r) =>
      FILTERS.every((d) => skip.includes(d.key) || f[d.key] === "all" || d.get(r) === f[d.key]),
    );

  // Options for each dropdown reflect the other active filters
  const options = useMemo(() => {
    const out = {} as Record<FilterKey, { name: string; value: number }[]>;
    for (const d of FILTERS) {
      out[d.key] = countBy(applyFilters(searched, filters, d.key, ONE_WAY[d.key]), d.get);
    }
    return out;
  }, [searched, filters]);

  /**
   * Only show statuses currently held in the collection, plus All.
   * If no cars have a particular status, it is hidden from the segment control.
   */
  const statusSegmentOptions = useMemo(() => {
    const present = new Set<string>();
    for (const r of data) {
      const s = normaliseStatus(r.status);
      if (s) present.add(s);
    }
    const currentNorm = normaliseStatus(status);
    const available = STATUSES.filter((s) => present.has(s) || currentNorm === s);
    return [
      { value: "all", label: "All" },
      ...available.map((s) => ({ value: s, label: statusLabel(s) })),
    ];
  }, [data, status]);

  const rows = useMemo(() => {
    let out = applyFilters(searched, filters);

    // A deep link from a home tile, or an old bookmark still saying
    // `?status=Available`, both arrive here and both normalise to the same chip.
    const want = normaliseStatus(status);
    if (want && want.toLowerCase() !== "all") {
      out = out.filter((r) => normaliseStatus(r.status) === want);
    }

    if (chaseOnly) out = out.filter((r) => r.chase);
    if (favOnly) out = out.filter((r) => r.favourite);

    // Default order is status group, then SNO within the group — the same order
    // every other view uses.
    const sno = (r: Diecast) => (typeof r.sno === "number" ? r.sno : Number.MAX_SAFE_INTEGER);
    // "Value" is what the card labels MRP value, falling back to cost.
    const value = (r: Diecast) => r.mrp || r.spent || 0;
    const title = (r: Diecast) => (r.name || `${r.make} ${r.model}`).trim();

    // Most relevant chronological date for the car (order date, received date, or ETA)
    const getCarDate = (r: Diecast): string => {
      const o = toDateInputValue(r.orderDate);
      const d = toDateInputValue(r.date);
      if (o && d) return o > d ? o : d;
      return o || d || toDateInputValue(r.expectedDate) || "";
    };

    // Every comparison is written ascending; descending flips it.
    const sign = sortDir === "asc" ? 1 : -1;
    switch (sort) {
      case "added":
        return [...out].sort((a, b) => {
          const dateA = getCarDate(a);
          const dateB = getCarDate(b);
          if (dateA !== dateB) {
            if (dateA && dateB) {
              return dateA.localeCompare(dateB) * sign;
            }
            return (dateA ? 1 : -1) * sign;
          }
          const snoDiff = sno(a) - sno(b);
          if (snoDiff !== 0) {
            return snoDiff * sign;
          }
          return (a.id || "").localeCompare(b.id || "") * sign;
        });
      case "value":
        return [...out].sort((a, b) => (value(a) - value(b)) * sign);
      case "cost":
        return [...out].sort((a, b) => ((a.spent || 0) - (b.spent || 0)) * sign);
      case "carNumber":
        return [...out].sort(
          (a, b) =>
            compareCarNumbers(a.carNumber, b.carNumber, sign) ||
            title(a).localeCompare(title(b)) * sign,
        );
      case "model":
        return [...out].sort((a, b) => title(a).localeCompare(title(b)) * sign);
      case "brand":
        return [...out].sort(
          (a, b) =>
            ((a.brand || "").localeCompare(b.brand || "") || title(a).localeCompare(title(b))) *
            sign,
        );
      case "series":
      case "subSeries":
        return [...out].sort((a, b) => {
          const read = (c: Diecast) => ((sort === "series" ? c.series : c.subSeries) || "").trim();
          const av = read(a);
          const bv = read(b);
          // A car filed under no series goes last whichever way round the rest
          // is: "unknown" is not early in the alphabet, it is simply not an
          // answer. Same rule the catalogue sorts by.
          if (!av !== !bv) return av ? -1 : 1;
          return (av.localeCompare(bv) || title(a).localeCompare(title(b))) * sign;
        });
      default: {
        // Serial no: status group first, then SNO — the app-wide default order.
        const sorted = sortCars(out);
        return sign === 1 ? sorted : sorted.reverse();
      }
    }
  }, [searched, filters, status, sort, sortDir, chaseOnly, favOnly]);

  /**
   * One row per casting, not per copy.
   *
   * 92 castings in the collection are owned more than once, 214 rows between
   * them — six lines of Lightning McQueen reads as a filing error rather than
   * as six real purchases. The newest copy stands for the group and carries
   * the count; the rest open underneath when the badge is tapped.
   *
   * Grouping runs on `rows`, which is already filtered and sorted, so the
   * count always describes what you are looking at and the order is whatever
   * the lead copy sorted to.
   */
  const groups = useMemo(() => groupCopies(rows), [rows]);

  /** Which castings are opened out. Reset whenever the list underneath changes. */
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const toggleExpanded = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  /** Whether duplicate collapse is enabled or disabled. Persisted to localStorage. */
  const [showCollapsed, setShowCollapsed] = useState<boolean>(() => {
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem("tesoro_inventory_show_collapsed");
      if (saved !== null) return saved === "true";
      const oldSaved = localStorage.getItem("tesoro_inventory_hide_collapsed");
      if (oldSaved !== null) return oldSaved === "true";
    }
    return true;
  });

  const onToggleShowCollapsed = (checked: boolean) => {
    setShowCollapsed(checked);
    try {
      localStorage.setItem("tesoro_inventory_show_collapsed", String(checked));
    } catch {
      // ignore
    }
  };

  /**
   * The flat list the three views render, and what each row should say about
   * its group. When showCollapsed is false, every car is displayed as an individual row.
   * Expanded copies follow their lead and carry no badge of their
   * own — the group is already open, so a second "6×" on each of the six would
   * be noise.
   */
  const display = useMemo(() => {
    if (!showCollapsed) {
      return rows.map((car) => ({ car, n: 1, total: car.spent || 0, lead: true }));
    }
    const out: { car: Diecast; n: number; total: number; lead: boolean }[] = [];
    for (const g of groups) {
      out.push({ car: g.lead, n: g.n, total: g.total, lead: true });
      if (g.n > 1 && expanded.has(g.lead.id)) {
        for (const c of g.copies.slice(1))
          out.push({ car: c, n: 1, total: c.spent || 0, lead: false });
      }
    }
    return out;
  }, [groups, expanded, showCollapsed, rows]);

  useEffect(() => {
    setVisibleCount(LOAD_BATCH);
    setExpanded(new Set());
    window.scrollTo({ top: 0 });
  }, [query, filters, status, sort, sortDir, chaseOnly, favOnly, showCollapsed]);

  /**
   * Loads the next batch when the foot of the list comes into view.
   */
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || visibleCount >= display.length) return;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisibleCount((count) => Math.min(count + LOAD_BATCH, display.length));
        }
      },
      { rootMargin: "600px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [visibleCount, display.length]);

  // What the top bar's Export button acts on: exactly the filtered, sorted rows
  // on screen, not the whole collection.
  useRegisterExportScope("inventory", "My Cars", rows);

  const activeDropdownCount = Object.values(filters).filter((v) => v !== "all").length;
  const activeCount = activeDropdownCount + (chaseOnly ? 1 : 0) + (favOnly ? 1 : 0);

  const clearAllFilters = () => {
    setFilters(EMPTY_FILTERS);
    setChaseOnly(false);
    setFavOnly(false);
  };

  /**
   * Castings and cars are two different numbers once copies are collapsed, and
   * saying only one of them makes the list look like it is hiding rows.
   */
  const countCaption = !showCollapsed
    ? `${rows.length.toLocaleString()} cars`
    : groups.length === rows.length
      ? `${rows.length.toLocaleString()} cars`
      : `${groups.length.toLocaleString()} castings · ${rows.length.toLocaleString()} cars`;
  const shown = display.slice(0, visibleCount);
  const shownIds = shown.map(({ car }) => car.id);
  // The table's Advance column: a pre-order's payment note, or what has been part paid on any car.
  const advanceOf = (car: Diecast) =>
    advanceText(car) ?? (car.paid && car.balance ? `${inr(car.paid)} adv` : null);
  const withAdvance = rows.some(advanceOf);

  // Picking several cars to edit at once. A tile standing for several copies picks them all.
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [batchOpen, setBatchOpen] = useState(false);
  // What the dialog is editing, kept apart so clearing the ticks after a save cannot empty it.
  const [batchIds, setBatchIds] = useState<string[]>([]);
  const idsOf = (car: Diecast) => {
    const g = showCollapsed && !expanded.has(car.id) && groups.find((x) => x.lead.id === car.id);
    return g ? g.copies.map((c) => c.id) : [car.id];
  };
  const isPicked = (car: Diecast) => idsOf(car).every((id) => picked.includes(id));
  const pick = (car: Diecast) => {
    const ids = idsOf(car);
    const off = isPicked(car);
    setPicked((p) => (off ? p.filter((x) => !ids.includes(x)) : [...new Set([...p, ...ids])]));
  };
  const openCar = (car: Diecast) => (selecting ? pick(car) : openDrawer(car));
  const stopSelecting = () => {
    setSelecting(false);
    setPicked([]);
  };
  const pickable = (car: Diecast) => ({
    on: selecting,
    ticked: selecting && isPicked(car),
    label: `Select ${car.name || "car"}`,
    onTick: () => pick(car),
  });

  const chips = (
    <>
      {FILTERS.map((d) => (
        <FilterChipDropdown
          key={d.key}
          label={d.label}
          value={filters[d.key]}
          options={options[d.key]}
          onChange={(v) => setFilters((prev) => ({ ...prev, [d.key]: v }))}
        />
      ))}

      <div className="h-4 w-px bg-border/60 mx-1 shrink-0" />

      {/* Multi-select toggle chips with x mark when enabled */}
      <ToggleChip
        label="Chase"
        active={chaseOnly}
        onToggle={() => setChaseOnly((v) => !v)}
        icon={<ChaseMark className={chaseOnly ? "size-3" : "size-3 fill-none text-current"} />}
      />
      <ToggleChip
        label="Favourites"
        active={favOnly}
        onToggle={() => setFavOnly((v) => !v)}
        icon={<FavouriteMark className={favOnly ? "size-3" : "size-3 fill-none text-current"} />}
      />
      <ToggleChip
        label="Show collapsed"
        active={showCollapsed}
        onToggle={() => onToggleShowCollapsed(!showCollapsed)}
      />
      {/* Only drawn when there is something hidden to reveal, so it is
                  not a permanent control for a situation most people never
                  reach. Nothing was deleted — this puts the rows back. */}
      {inPackCount > 0 && (
        <ToggleChip
          label={`Combine multi pack (${inPackCount})`}
          active={hideInPacks}
          onToggle={() => setHideInPacks((v) => !v)}
        />
      )}

      {activeCount > 0 && (
        <button
          type="button"
          onClick={clearAllFilters}
          className="text-xs text-muted-foreground hover:text-foreground underline underline-offset-2 ml-1 cursor-pointer"
        >
          Clear all
        </button>
      )}
    </>
  );

  return (
    <div className="mx-auto max-w-[1600px] space-y-3 p-3 md:p-6">
      <PageHeading title="My Cars" subtitle={countCaption}>
        <Button
          size="sm"
          variant="outline"
          className="gap-1.5"
          aria-pressed={selecting}
          onClick={() => (selecting ? stopSelecting() : setSelecting(true))}
        >
          <Check className="size-4" />
          {selecting ? "Done" : "Select"}
        </Button>
        {/* The Refresh button on a single car, for all of them at once: every
            row that points at a catalogue entry takes that entry's description
            again. What you paid, who you bought it from and every date are
            untouched, here as there. Beside the title, where the catalogue
            keeps Push to all and Duplicates. */}
        <Button
          size="sm"
          variant="outline"
          className="gap-1.5"
          onClick={syncFromCatalogue}
          disabled={syncing}
          title="Sync with Catalogue — update every car from its catalogue entry"
        >
          <RefreshCw className={cn("size-4", syncing && "animate-spin")} />
          <span className="max-sm:sr-only">Sync with Catalogue</span>
        </Button>
      </PageHeading>

      {/* Filter & Actions section below title - sticky below top bar */}
      <div
        ref={bandRef}
        className={cn(
          "sticky top-14 z-30 -mx-3 space-y-2 md:top-16 border-b px-3 py-2 transition-[background-color,border-color,backdrop-filter] duration-300 md:-mx-6 md:px-6",
          // No background while it rests in the page; frosted once it is pinned.
          isScrolled ? "pin-band-on border-border/40" : "border-transparent bg-transparent",
        )}
      >
        {/* Main controls row: Status segment control, filter chips, actions and
            views. items-start so the actions stay level with the segment
            control on a narrower screen, where the chips wrap beneath it. */}
        {/* The frame the toolbar slides in. Opening the filters slides the chips down over
            it while the buttons slide out below: the same row, swapped, not a card. */}
        {/* Padded and pulled back by the same amount, so the glass buttons' shadows are drawn inside
            the frame rather than cut off in a straight line along its edge. */}
        <div className="relative -mx-3 -my-4 overflow-hidden px-3 py-4">
          {chipsCollapsed && (
            <div
              aria-hidden={!chipsOpen}
              className={cn(
                "absolute inset-0 z-10 flex items-center gap-1.5 transition-[translate,visibility] duration-300 ease-out",
                chipsOpen ? "visible translate-y-0" : "invisible -translate-y-full",
              )}
            >
              <div className="no-scrollbar flex min-w-0 flex-1 flex-nowrap items-center gap-1.5 overflow-x-auto pr-10">
                {chips}
              </div>
            </div>
          )}
          <div className={cn("flex items-center justify-between gap-2 min-w-0 md:items-start")}>
            {/* The status segments and the filter chips read as one control —
              status is a filter too — so they share a line wherever there is
              room for them. Below that width the chips wrap underneath, which
              is the two-row toolbar this used to be at every size. Nothing is
              ever scrolled out of reach on the way. */}
            <div
              ref={regionRef}
              className={cn(
                "relative flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1.5",
                away,
              )}
            >
              {/* Status segment control: scrollable on mobile */}
              <div
                ref={segmentRef}
                // Padded and pulled back by the same amount, so the pills' shadows are drawn inside the scroller.
                className="-mx-3 -my-4 flex min-w-0 flex-nowrap items-center overflow-x-auto overflow-y-hidden px-3 py-4 no-scrollbar"
              >
                <CyclePill
                  separate="all"
                  value={status}
                  onChange={setStatus}
                  options={statusSegmentOptions}
                  className="w-auto flex-nowrap"
                />
              </div>

              {/* The same rule the chips already use among themselves: a hairline
                where one kind of control ends and another begins. It always has
                something on both sides of it, because the chips beside it shrink
                and wrap internally rather than dropping below. */}
              <div className="hidden h-4 w-px shrink-0 bg-border/60 md:block" />

              {/* Chip dropdowns for Make, Model, Brand, Series, Seller +
                multi-select chips. Hidden on mobile, where they live in the
                filter sheet behind the button to the right.

                min-w-0 flex-1 so that when the line runs short it is the last
                chip that wraps, not the whole block: without it this is one
                indivisible flex item wide enough to be pushed under the segment
                control entirely, which is the two-row toolbar again. */}
              {/* The same chips are drawn once, unseen and on one line, to learn how wide
                they want to be. When that no longer fits beside the status
                control they give way to one Filters button, rather than wrapping
                onto a second row. */}
              <div
                ref={measureRef}
                aria-hidden
                className="pointer-events-none invisible absolute left-0 top-0 hidden w-max flex-nowrap items-center gap-1.5 md:flex"
              >
                {chips}
              </div>
              {chipsCollapsed ? null : (
                <div className="hidden min-w-0 flex-1 flex-wrap items-center gap-1.5 md:flex">
                  {chips}
                </div>
              )}
            </div>

            {/* Action buttons & Views */}
            <div ref={actionsRef} className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {/* Mobile Filter Button (opens bottom sheet modal) */}
              <Button
                ref={filterBtnRef}
                size="icon"
                variant={activeCount && !slideAway ? "default" : "outline"}
                className={cn(
                  "size-8 relative z-20 shrink-0 transition-transform duration-300 ease-out",
                  !chipsCollapsed && "md:hidden",
                )}
                style={{ transform: slideAway ? `translateX(${shift}px)` : undefined }}
                onClick={() => {
                  if (chipsCollapsed && window.matchMedia("(min-width: 768px)").matches) {
                    const g = actionsRef.current?.getBoundingClientRect();
                    const b = filterBtnRef.current?.getBoundingClientRect();
                    if (g && b) setShift(g.right - b.right);
                    setChipsOpen((v) => !v);
                  } else setMobileFilterOpen(true);
                }}
                title={
                  slideAway
                    ? "Close filters"
                    : activeCount
                      ? `Filters (${activeCount} active)`
                      : "Filters"
                }
                aria-label={
                  slideAway
                    ? "Close filters"
                    : activeCount
                      ? `Filters, ${activeCount} active`
                      : "Filters"
                }
              >
                {/* One button, two icons: the filter turns and fades as the X turns in. */}
                <Filter
                  className={cn(
                    "absolute size-3.5 transition-all duration-300",
                    slideAway ? "rotate-90 scale-50 opacity-0" : "rotate-0 scale-100 opacity-100",
                  )}
                />
                <X
                  className={cn(
                    "absolute size-4 transition-all duration-300",
                    slideAway ? "rotate-0 scale-100 opacity-100" : "-rotate-90 scale-50 opacity-0",
                  )}
                />
                {activeCount && !slideAway ? (
                  <span className="absolute -top-1 -right-1 flex size-4 items-center justify-center rounded-full bg-primary text-xs text-primary-foreground font-bold leading-none">
                    {activeCount}
                  </span>
                ) : null}
              </Button>

              <div className={away}>
                <SortSelect
                  value={sort}
                  dir={sortDir}
                  onChange={(v, d) => {
                    setSort(v);
                    setSortDir(d);
                  }}
                  label="Sort cars"
                  triggerLabel="Sort"
                  neutral="added"
                  options={SORT_OPTIONS}
                  iconOnly={true}
                  className="size-8 justify-center"
                />
              </div>

              {(sort !== "added" || sortDir !== "desc") && (
                <Button
                  size="sm"
                  variant="ghost"
                  className={cn(
                    "h-8 px-2 text-xs text-muted-foreground hover:text-foreground hidden lg:inline-flex",
                    away,
                  )}
                  onClick={() => {
                    setSort("added");
                    setSortDir("desc");
                  }}
                >
                  Reset
                </Button>
              )}

              <div className={cn("shrink-0", away)}>
                <ViewToggle value={view} onChange={setView} />
              </div>
            </div>
          </div>
        </div>

        {/* Row 2 on Mobile: Active filter chips and clear button if any filters applied */}
        {activeCount > 0 && !slideAway && (
          <div
            className={cn(
              "flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5",
              !chipsCollapsed && "md:hidden",
            )}
          >
            {FILTERS.map((d) => {
              if (filters[d.key] === "all") return null;
              return (
                <button
                  key={d.key}
                  type="button"
                  onClick={() => setFilters((prev) => ({ ...prev, [d.key]: "all" }))}
                  className="inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-xs glass-btn font-semibold text-primary ring-1 ring-primary/60 shrink-0 whitespace-nowrap cursor-pointer"
                >
                  <span>
                    {d.label}: {filters[d.key]}
                  </span>
                  <X className="size-2.5 ml-0.5" />
                </button>
              );
            })}

            <button
              type="button"
              onClick={clearAllFilters}
              className="text-xs text-muted-foreground hover:text-foreground shrink-0 underline underline-offset-2 pl-1 cursor-pointer"
            >
              Clear
            </button>
          </div>
        )}
      </div>

      {/* Phone filter modal sliding from bottom */}
      <Drawer open={mobileFilterOpen} onOpenChange={setMobileFilterOpen}>
        <DrawerContent className="max-h-[85vh] p-0 flex flex-col">
          <DrawerHeader className="px-4 py-3 border-b border-border/80 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2">
              <Filter className="size-4 text-primary" />
              <DrawerTitle className="text-base font-semibold">Filters</DrawerTitle>
              {activeCount > 0 && (
                <span className="rounded-full bg-primary/15 px-2 py-0.5 text-xs font-semibold text-primary">
                  {activeCount} active
                </span>
              )}
            </div>
            <DrawerClose asChild>
              <button
                type="button"
                className="grid size-7 place-items-center rounded-full hover:bg-muted text-muted-foreground cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </DrawerClose>
          </DrawerHeader>

          {/* The way iOS Settings lays it out: grouped rows, the name on the left
              and the answer on the right; a switch for each toggle, a pull-down
              for each filter. */}
          <div className="flex-1 space-y-5 overflow-y-auto p-4">
            <div className="space-y-1.5">
              <div className="px-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Show
              </div>
              <IosGroup>
                <IosRow label="Chase">
                  <Switch checked={chaseOnly} onCheckedChange={setChaseOnly} />
                </IosRow>
                <IosRow label="Favourites">
                  <Switch checked={favOnly} onCheckedChange={setFavOnly} />
                </IosRow>
                <IosRow label="Show collapsed">
                  <Switch checked={showCollapsed} onCheckedChange={onToggleShowCollapsed} />
                </IosRow>
                {inPackCount > 0 && (
                  <IosRow label={`Combine multi pack (${inPackCount})`}>
                    <Switch checked={hideInPacks} onCheckedChange={setHideInPacks} />
                  </IosRow>
                )}
              </IosGroup>
            </div>

            <div className="space-y-1.5">
              <div className="px-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Filter by
              </div>
              <IosGroup>
                {FILTERS.map((d) => (
                  <IosRow key={d.key} label={d.label}>
                    <IosPicker
                      label={d.label}
                      value={filters[d.key]}
                      onChange={(v) => setFilters((prev) => ({ ...prev, [d.key]: v || "all" }))}
                      options={[
                        { value: "all", label: "All" },
                        ...options[d.key].map((o) => ({
                          value: o.name,
                          label: `${o.name} (${o.value})`,
                        })),
                      ]}
                    />
                  </IosRow>
                ))}
              </IosGroup>
            </div>
          </div>

          <DrawerFooter className="border-t border-border/80 p-3 flex flex-row items-center justify-between gap-2 shrink-0">
            <Button
              variant="ghost"
              size="sm"
              onClick={clearAllFilters}
              disabled={activeCount === 0}
              className="text-xs"
            >
              Clear all
            </Button>
            <DrawerClose asChild>
              <Button size="sm" className="text-xs font-semibold px-4">
                Show {rows.length} {rows.length === 1 ? "car" : "cars"}
              </Button>
            </DrawerClose>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>

      {view !== "table" ? (
        <>
          {/* Re-sorted, the cards glide to their new places; an undone delete slides back in. */}
          <FlipList ids={shownIds} className={view === "blister" ? BLISTER_GRID_COLS : GRID_COLS}>
            {shown.map(({ car: r, n, total, lead }, i) => (
              <Pickable key={(r.id || "") + i} {...pickable(r)}>
                {view === "blister" ? (
                  <BlisterTile
                    car={r}
                    onOpen={() => openCar(r)}
                    pack={
                      sizeOfPack.has((r.catalogId || "").trim().toUpperCase())
                        ? `${sizeOfPack.get((r.catalogId || "").trim().toUpperCase())} CARS`
                        : undefined
                    }
                    overlay={<CarOverlay car={r} brandOnly />}
                    showStatus={false}
                    // The blister view is the packaging and its caption; the money is in the grid.
                    foot={false}
                  />
                ) : (
                  <InventoryCard
                    car={r}
                    copies={lead ? n : 1}
                    copiesTotal={total}
                    expanded={expanded.has(r.id)}
                    onToggleCopies={() => toggleExpanded(r.id)}
                    onOpen={() => openCar(r)}
                    showStatus={false}
                  />
                )}
              </Pickable>
            ))}
          </FlipList>
          {shown.length === 0 && (
            <p className="card-elevated p-8 text-center text-sm text-muted-foreground">
              No cars match.
            </p>
          )}
        </>
      ) : (
        <>
          {/* Phones get the same rows as cards */}
          <FlipList ids={shownIds} className="space-y-2 md:hidden">
            {shown.map(({ car: r, n, lead }, i) => (
              <Pickable key={(r.id || "") + i} {...pickable(r)}>
                <CarListCard
                  car={r}
                  copies={lead ? n : 1}
                  copiesExpanded={expanded.has(r.id)}
                  onToggleCopies={() => toggleExpanded(r.id)}
                  onOpen={() => openCar(r)}
                />
              </Pickable>
            ))}
            {shown.length === 0 && (
              <p className="card-elevated p-8 text-center text-sm text-muted-foreground">
                No cars match those filters.
              </p>
            )}
          </FlipList>

          <div className="card-elevated hidden overflow-x-auto md:block max-h-[calc(100vh-10.5rem)] overflow-y-auto">
            <table className="w-full min-w-[1232px] table-fixed text-sm">
              <colgroup>
                <col className="w-[13rem]" />
                <col className="w-[8rem]" />
                <col className="w-[6rem]" />
                <col className="w-[6rem]" />
                <col className="w-[8rem]" />
                <col className="w-[9rem]" />
                {withAdvance && <col className="w-[6.5rem]" />}
                <col className="w-[7rem]" />
                <col className="w-[6.5rem]" />
                <col className="w-[7rem]" />
              </colgroup>
              <thead className="sticky top-0 z-20 bg-muted/95 backdrop-blur-xs text-left text-xs uppercase tracking-wide text-muted-foreground shadow-xs">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Model</th>
                  <th className="px-3 py-2.5 font-medium">Brand / Assortment</th>
                  <th className="px-3 py-2.5 font-medium">Colour</th>
                  <th className="px-3 py-2.5 font-medium">Type</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-3 py-2.5 text-right font-medium">Cost / MRP</th>
                  {withAdvance && <th className="px-3 py-2.5 text-right font-medium">Advance</th>}
                  <th className="px-3 py-2.5 font-medium">Seller</th>
                  <th className="px-3 py-2.5 font-medium">Order date</th>
                  <th className="px-3 py-2.5 font-medium">Received / Expected</th>
                </tr>
              </thead>

              <FlipList as="tbody" ids={shownIds}>
                {shown.map(({ car: r, n, total, lead }, i) => (
                  <tr
                    key={r.id + i}
                    onClick={() => openCar(r)}
                    className={cn(
                      selecting && isPicked(r) && "!bg-primary/10",
                      "cursor-pointer border-t border-border/60 hover:bg-primary/[0.06]",
                      // An opened-out copy is indented under the row it belongs
                      // to, so a group still reads as one thing.
                      !lead && "bg-muted/20",
                    )}
                  >
                    <td className={cn("px-4 py-2.5 align-top", !lead && "pl-9")}>
                      <div className="flex min-w-0 items-center gap-2">
                        {selecting && <Tick {...pickable(r)} />}
                        <span className="truncate font-medium">{r.name || "—"}</span>
                        <ChangedDot car={r} />
                        <CarMarks car={r} primary="chase" iconClassName="size-3.5" />
                        {lead && (
                          <CopiesBadge
                            n={n}
                            expanded={expanded.has(r.id)}
                            onToggle={() => toggleExpanded(r.id)}
                          />
                        )}
                      </div>
                      {/* Brand and assortment are the next column along now, so
                          the line under the name carries what it does not. */}
                      <div className="truncate text-xs text-muted-foreground">
                        {carSubLine(r, true, true)}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 align-top">
                      <div className="truncate">
                        {[r.brand, carNumberOf(r)].filter(Boolean).join(" · ") || "—"}
                      </div>
                      <div className="truncate text-xs text-muted-foreground">
                        {r.assortment || ""}
                      </div>
                    </td>
                    <td className="truncate px-3 py-2.5 align-top text-muted-foreground">
                      {r.colour || "—"}
                    </td>
                    <td className="truncate px-3 py-2.5 align-top text-muted-foreground">
                      {r.type || "—"}
                    </td>
                    <td className="px-3 py-2.5 align-top">
                      <StatusPill status={r.status} />
                    </td>
                    <td className="px-3 py-2.5 align-top">
                      <CostCell car={r} showAdvance={false} />
                    </td>
                    {withAdvance && (
                      <td className="truncate px-3 py-2.5 text-right align-top tabular-nums text-muted-foreground">
                        {advanceOf(r)?.replace(/ adv$/, "") ?? "—"}
                      </td>
                    )}
                    <td className="truncate px-3 py-2.5 align-top text-muted-foreground">
                      {r.seller || "—"}
                    </td>
                    <td className="px-3 py-2.5 align-top tabular-nums text-muted-foreground whitespace-nowrap">
                      {formatDayMonthYear(r.orderDate) || r.orderDate || "—"}
                    </td>
                    <td className="px-3 py-2.5 align-top tabular-nums text-muted-foreground whitespace-nowrap">
                      {formatDayMonthYear(r.date || r.expectedDate) ||
                        r.date ||
                        r.expectedDate ||
                        "—"}
                    </td>
                  </tr>
                ))}
                {shown.length === 0 && (
                  <tr>
                    <td colSpan={10} className="p-10 text-center text-muted-foreground">
                      No cars match those filters.
                    </td>
                  </tr>
                )}
              </FlipList>
            </table>
          </div>
        </>
      )}

      {/* What "Showing 50 of 1,500 · Scroll for more" was for, without saying
          it: crossing this line loads the next batch. The count under the
          heading already says how many cars there are, and "scroll for more" is
          an instruction to do the thing you were already doing. */}
      <div ref={sentinelRef} aria-hidden className="h-px" />

      {selecting && (
        <SelectionBar label="Selected cars">
          <span className="font-semibold tabular-nums">{picked.length} selected</span>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => setPicked(picked.length ? [] : rows.map((c) => c.id))}
          >
            {picked.length ? "Clear" : "Select all"}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!picked.length}
            onClick={() => {
              setBatchIds(picked);
              setBatchOpen(true);
            }}
          >
            Edit
          </Button>
        </SelectionBar>
      )}
      {batchOpen && (
        <ShippingBatchDialog
          open
          onOpenChange={setBatchOpen}
          idField="id"
          ids={batchIds}
          onUpdated={stopSelecting}
        />
      )}

      <CarFormDialog open={addOpen} onOpenChange={setAddOpen} mode="add" />
    </div>
  );
}
