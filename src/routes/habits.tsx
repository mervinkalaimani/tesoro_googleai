import { isInHand } from "@/lib/status";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  CalendarDays,
  PackageCheck,
  ShoppingCart,
  Wallet,
  Store,
  Tag,
  X,
  Car,
  Boxes,
} from "lucide-react";

import { useCars } from "@/lib/cars-store";
import { useApp } from "@/lib/store";
import { filterRows } from "@/lib/search";
import type { Diecast } from "@/lib/types";
import { inr, inrFull, parseDMY, formatDMY } from "@/lib/format";
import { isPreOrder } from "@/lib/status-order";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { SegmentControl } from "@/components/segment-control";
import { KpiTile } from "@/components/kpi";
import { PageHeading } from "@/components/page-header";
import { StatusPill, carSubLine } from "@/components/cars-table";
import { useCarDrawer } from "@/components/car-details-drawer";
import { MonthlySpending } from "@/components/monthly-spending";
import { ProGate } from "@/components/pro-gate";

export const Route = createFileRoute("/habits")({
  head: () => ({
    meta: [
      { title: "Habit Tracker | VIIV" },
      {
        name: "description",
        content:
          "Track your diecast ordering and delivery habits day by day with an activity heatmap and collecting insights.",
      },
      { property: "og:title", content: "Habit Tracker | VIIV" },
      {
        property: "og:description",
        content:
          "Track your diecast ordering and delivery habits day by day with an activity heatmap and collecting insights.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => (
    <ProGate title="Habit">
      <HabitsPage />
    </ProGate>
  ),
});

type Mode = "ordered" | "delivered";
type View = "daily" | "weekly" | "monthly" | "yearly";
type Range = "this" | "last" | "3" | "6" | "12";

const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const mondayIndex = (d: Date) => (d.getDay() + 6) % 7;

/**
 * One square size for every view. The yearly and mobile matrices used to size
 * their cells as a fraction of the available width, so four years of data drew
 * squares several times the size of a daily cell — the same heatmap at a
 * different scale depending on which button was pressed.
 */
const SQUARE = "size-5 shrink-0 rounded-[4px]";

const LEVEL_CLASS = [
  "bg-muted/50",
  "bg-primary/25",
  "bg-primary/45",
  "bg-primary/70",
  "bg-primary",
];

type Cell = { key: string; date: Date; count: number; spent: number; items: Diecast[] };
type Bucket = {
  key: string;
  label: string;
  sub?: string;
  count: number;
  spent: number;
  items: Diecast[];
};

function rangeBounds(range: Range) {
  const today = new Date();
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (range === "this") {
    return { start: new Date(today.getFullYear(), today.getMonth(), 1), end };
  }
  if (range === "last") {
    return {
      start: new Date(today.getFullYear(), today.getMonth() - 1, 1),
      end: new Date(today.getFullYear(), today.getMonth(), 0),
    };
  }
  const start = new Date(end);
  start.setMonth(start.getMonth() - Number(range));
  start.setDate(start.getDate() + 1);
  return { start, end };
}

function getDefaultRange(): Range {
  if (typeof window === "undefined") return "12";
  const w = window.innerWidth;
  if (w < 640) return "3";
  if (w < 1024) return "6";
  return "12";
}

function HabitsPage() {
  const { query } = useApp();
  const cars = useCars();
  const spendingRows = useMemo(() => filterRows(cars, query), [cars, query]);
  const [hidePreOrders, setHidePreOrders] = useState(false);

  const preOrderCount = useMemo(() => {
    const rawRows = filterRows(cars, query);
    return rawRows.filter((r) => isPreOrder(r.status)).length;
  }, [cars, query]);

  const rows = useMemo(() => {
    const rawRows = filterRows(cars, query);
    if (!hidePreOrders) return rawRows;
    return rawRows.filter((r) => !isPreOrder(r.status));
  }, [cars, query, hidePreOrders]);

  const [mode, setMode] = useState<Mode>("ordered");
  const [view, setView] = useState<View>("daily");
  const [range, setRange] = useState<Range>(getDefaultRange);
  const [userChangedRange, setUserChangedRange] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleResize = () => {
      if (!userChangedRange) {
        setRange(getDefaultRange());
      }
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [userChangedRange]);

  const byDay = useMemo(() => {
    const map = new Map<string, Diecast[]>();
    for (const r of rows) {
      const src = mode === "ordered" ? r.orderDate || r.date : r.date;
      if (mode === "delivered" && !isInHand(r.status)) continue;
      const dt = parseDMY(src);
      if (!dt) continue;
      const k = dayKey(dt);
      const arr = map.get(k) ?? [];
      arr.push(r);
      map.set(k, arr);
    }
    return map;
  }, [rows, mode]);

  // Yearly view always covers every year present in the data
  const allBounds = useMemo(() => {
    const keys = [...byDay.keys()].sort();
    const today = new Date();
    const end = new Date(today.getFullYear(), 11, 31);
    if (!keys.length) return { start: new Date(today.getFullYear(), 0, 1), end };
    const first = new Date(keys[0]);
    return { start: new Date(first.getFullYear(), 0, 1), end };
  }, [byDay]);

  const cells = useMemo<Cell[]>(() => {
    const { start, end } = view === "yearly" ? allBounds : rangeBounds(range);
    const s = new Date(start);
    const out: Cell[] = [];
    for (const d = new Date(s); d <= end; d.setDate(d.getDate() + 1)) {
      const date = new Date(d);
      const k = dayKey(date);
      const items = byDay.get(k) ?? [];
      out.push({
        key: k,
        date,
        items,
        count: items.length,
        spent: items.reduce((sum, r) => sum + (r.spent || 0), 0),
      });
    }
    return out;
  }, [byDay, range, view, allBounds]);

  // Heatmap columns: pad the first week so weekdays line up starting with Monday
  const grid = useMemo(() => {
    const weeks: (Cell | null)[][] = [];
    let cur: (Cell | null)[] = [];
    const first = cells[0];
    if (first) {
      const pad = mondayIndex(first.date);
      for (let i = 0; i < pad; i++) cur.push(null);
    }
    for (const c of cells) {
      cur.push(c);
      if (mondayIndex(c.date) === 6) {
        weeks.push(cur);
        cur = [];
      }
    }
    if (cur.length) {
      while (cur.length < 7) cur.push(null);
      weeks.push(cur);
    }
    return weeks;
  }, [cells]);

  const buckets = useMemo<Bucket[]>(() => {
    if (view === "daily") {
      return cells.map((c) => ({
        key: c.key,
        label: formatDMY(c.date),
        count: c.count,
        spent: c.spent,
        items: c.items,
      }));
    }
    const map = new Map<string, Bucket>();
    for (const c of cells) {
      let key: string, label: string, sub: string | undefined;
      if (view === "weekly") {
        const ws = new Date(c.date);
        const mi = mondayIndex(ws);
        ws.setDate(ws.getDate() - mi);
        key = dayKey(ws);
        label = `Week of ${formatDMY(ws)}`;
        sub = undefined;
      } else if (view === "monthly") {
        key = `${c.date.getFullYear()}-${String(c.date.getMonth() + 1).padStart(2, "0")}`;
        label = `${MONTHS[c.date.getMonth()]} ${c.date.getFullYear()}`;
      } else {
        key = String(c.date.getFullYear());
        label = key;
      }
      const b = map.get(key) ?? { key, label, sub, count: 0, spent: 0, items: [] };
      b.count += c.count;
      b.spent += c.spent;
      b.items.push(...c.items);
      map.set(key, b);
    }
    return [...map.values()];
  }, [cells, view]);

  const max = useMemo(() => buckets.reduce((m, b) => Math.max(m, b.count), 0) || 1, [buckets]);

  // Matrix layout for weekly / monthly / yearly: years on the Y axis
  const matrix = useMemo(() => {
    if (view === "daily") return null;
    const byYear = new Map<number, Map<number, Bucket>>();
    let maxCol = 0;
    for (const b of buckets) {
      const d = new Date(b.key.length === 4 ? `${b.key}-01-01` : b.key);
      const year = d.getFullYear();
      let col = 0;
      if (view === "monthly") col = d.getMonth();
      else if (view === "weekly") {
        const jan1 = new Date(year, 0, 1);
        col = Math.floor((d.getTime() - jan1.getTime()) / 86400000 / 7);
      }
      maxCol = Math.max(maxCol, col);
      const row = byYear.get(year) ?? new Map<number, Bucket>();
      row.set(col, b);
      byYear.set(year, row);
    }
    const cols = view === "yearly" ? 1 : maxCol + 1;
    const labels =
      view === "monthly"
        ? MONTHS.slice(0, cols).map((m) => m[0])
        : view === "weekly"
          ? Array.from({ length: cols }, (_, i) => (i % 4 === 0 ? `W${i + 1}-${i + 4}` : ""))
          : [""];
    const rows = [...byYear.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([year, row]) => ({
        year,
        cells: Array.from({ length: cols }, (_, i) => row.get(i) ?? null),
      }));
    return { rows, labels, cols };
  }, [buckets, view]);

  const unit =
    view === "daily" ? "day" : view === "weekly" ? "week" : view === "monthly" ? "month" : "year";

  const stats = useMemo(() => {
    const active = buckets.filter((b) => b.count > 0);
    const totalCars = active.reduce((s, b) => s + b.count, 0);
    const totalSpent = active.reduce((s, b) => s + b.spent, 0);
    const best = active.reduce<Bucket | null>((b, c) => (!b || c.count > b.count ? c : b), null);
    let streak = 0;
    for (let i = buckets.length - 1; i >= 0; i--) {
      if (buckets[i].count > 0) streak++;
      else if (streak > 0) break;
    }
    const avg = active.length ? totalCars / active.length : 0;
    return { active: active.length, totalCars, totalSpent, best, streak, avg };
  }, [buckets]);

  const daysWithoutBuying = useMemo(() => {
    let latestDate: Date | null = null;
    for (const car of rows) {
      const raw = (car.orderDate || car.date || "").trim();
      if (!raw) continue;
      const d = parseDMY(raw);
      if (d && (!latestDate || d.getTime() > latestDate.getTime())) {
        latestDate = d;
      }
    }
    if (!latestDate) return null;
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const last = new Date(latestDate.getFullYear(), latestDate.getMonth(), latestDate.getDate());
    return Math.max(0, Math.floor((today.getTime() - last.getTime()) / (1000 * 60 * 60 * 24)));
  }, [rows]);

  const selectedBucket = buckets.find((b) => b.key === selected) ?? null;
  const insightRows = useMemo(
    () => (selectedBucket ? selectedBucket.items : buckets.flatMap((b) => b.items)),
    [buckets, selectedBucket],
  );

  // The order the cells pop in: the busiest first, then down to the quietest one
  // by one, and the empty ones last, together. Worked out across whatever is on
  // screen, so a day, a week, a month and a year all fill the same way.
  const popDelay = useMemo(() => {
    const items: { key: string; count: number }[] = [];
    for (const week of grid)
      for (const c of week) if (c) items.push({ key: c.key, count: c.count });
    for (const b of buckets) items.push({ key: b.key, count: b.count });
    for (const row of matrix?.rows ?? [])
      for (const b of row.cells) if (b) items.push({ key: b.key, count: b.count });
    const ranked = items.filter((i) => i.count > 0).sort((a, b) => b.count - a.count);
    // Short enough that a full year still finishes in about two seconds.
    const step = Math.min(60, Math.max(10, 2000 / Math.max(ranked.length, 1)));
    const map = new Map<string, number>();
    ranked.forEach((it, i) => map.set(it.key, Math.round(i * step)));
    const emptyAt = Math.round(ranked.length * step + 150);
    return (key: string) => map.get(key) ?? emptyAt;
  }, [grid, buckets, matrix]);

  const level = (count: number) => {
    if (!count) return 0;
    const pct = count / max;
    if (pct > 0.75) return 4;
    if (pct > 0.5) return 3;
    if (pct > 0.25) return 2;
    return 1;
  };

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const scrollRight = () => {
      el.scrollLeft = el.scrollWidth;
    };
    scrollRight();
    const t1 = setTimeout(scrollRight, 50);
    const t2 = setTimeout(scrollRight, 200);

    const ro = new ResizeObserver(() => {
      scrollRight();
    });
    ro.observe(el);

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      ro.disconnect();
    };
  }, [view, range, mode, grid, matrix]);

  return (
    <div className="mx-auto min-w-0 max-w-[1600px] space-y-3 overflow-x-clip p-3 md:p-6">
      <PageHeading title="Buying habits">
        <div className="flex items-center gap-2.5">
          <Label
            htmlFor="hide-preorders"
            className="flex cursor-pointer select-none items-center gap-1.5 text-sm font-medium text-foreground"
          >
            Hide pre-orders
            {preOrderCount > 0 && (
              <span className="text-xs font-normal tabular-nums text-muted-foreground">
                {preOrderCount}
              </span>
            )}
          </Label>
          <Switch
            id="hide-preorders"
            className="data-[state=unchecked]:bg-foreground/15 [&>span]:bg-white"
            checked={hidePreOrders}
            onCheckedChange={(checked) => {
              setHidePreOrders(checked);
              setSelected(null);
            }}
          />
        </div>
      </PageHeading>

      <section className="grid grid-cols-2 gap-2 pb-1 sm:grid-cols-4 md:no-scrollbar md:-mx-4 md:-mt-8 md:mb-3 md:flex md:snap-x md:scroll-px-4 md:gap-3 md:overflow-x-auto md:px-4 md:py-8 md:[&>*]:min-w-[9.5rem] md:[&>*]:flex-1">
        <KpiTile
          icon={<CalendarDays className="size-4" />}
          label={`Active ${unit}s`}
          value={stats.active.toLocaleString()}
          sub={`of ${buckets.length}`}
        />
        <KpiTile
          icon={
            mode === "ordered" ? (
              <ShoppingCart className="size-4" />
            ) : (
              <PackageCheck className="size-4" />
            )
          }
          label={mode === "ordered" ? "Cars ordered" : "Cars delivered"}
          value={stats.totalCars.toLocaleString()}
          sub={`${stats.avg.toFixed(1)} per active ${unit}`}
          tone="sky"
        />
        <KpiTile
          icon={<CalendarDays className="size-4" />}
          label={`Busiest ${unit}`}
          value={stats.best ? String(stats.best.count) : "—"}
          sub={stats.best?.label}
          tone="amber"
        />
        <KpiTile
          icon={<CalendarDays className="size-4" />}
          label="Current streak"
          value={
            daysWithoutBuying !== null ? (
              <>
                {daysWithoutBuying}
                <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                  {daysWithoutBuying === 1 ? "day" : "days"} without buying
                </span>
              </>
            ) : (
              `${stats.streak} ${unit}${stats.streak === 1 ? "" : "s"}`
            )
          }
          tone="emerald"
        />
      </section>

      <section className="card-elevated min-w-0 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
          <div className="min-w-0">
            <h1 className="text-display truncate text-lg font-semibold">Habit tracker</h1>
            <p className="text-xs text-muted-foreground">
              {mode === "ordered" ? "When you place orders" : "When cars land in the collection"} ·
              tap a {unit} for details
            </p>
          </div>
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <SegmentControl
              value={mode}
              onChange={(v) => {
                setMode(v);
                setSelected(null);
              }}
              className="grid w-full grid-cols-2 sm:inline-flex sm:w-auto"
              options={[
                { value: "ordered", label: "Ordered" },
                { value: "delivered", label: "Delivered" },
              ]}
            />
            <SegmentControl
              value={view}
              onChange={(v) => {
                setView(v);
                setSelected(null);
              }}
              className="grid w-full grid-cols-4 sm:inline-flex sm:w-auto"
              options={[
                { value: "daily", label: "Daily" },
                { value: "weekly", label: "Weekly" },
                { value: "monthly", label: "Monthly" },
                { value: "yearly", label: "Yearly" },
              ]}
            />
            <SegmentControl
              value={range}
              disabled={view === "yearly"}
              onChange={(v) => {
                setUserChangedRange(true);
                setRange(v);
                setSelected(null);
              }}
              className="grid w-full grid-cols-[1.5fr_1.5fr_1fr_1fr_1fr] whitespace-nowrap sm:inline-flex sm:w-auto"
              options={[
                { value: "this", label: "This month" },
                { value: "last", label: "Last month" },
                { value: "3", label: "3M" },
                { value: "6", label: "6M" },
                { value: "12", label: "12M" },
              ]}
            />
          </div>
        </div>

        {view === "daily" ? (
          <div ref={scrollContainerRef} key={`d-${mode}-${range}`} className="overflow-x-auto py-4">
            <div className="inline-flex min-w-full flex-col gap-1.5 pr-4">
              <div className="flex items-center gap-[6px]">
                <div className="sticky left-0 z-10 mr-1.5 h-4 w-10 shrink-0 pl-2 pr-1 border-r border-border/40" />
                {grid.map((week, i) => {
                  const first = week.find(Boolean) as Cell | undefined;
                  const showLabel = first && first.date.getDate() <= 7;
                  const showYear = showLabel && first.date.getMonth() === 0;
                  return (
                    <span
                      key={i}
                      className="w-5 shrink-0 whitespace-nowrap text-xs text-muted-foreground"
                    >
                      {showLabel
                        ? showYear
                          ? `${MONTHS[0]} ${first!.date.getFullYear()}`
                          : MONTHS[first!.date.getMonth()]
                        : ""}
                    </span>
                  );
                })}
              </div>
              <div className="flex gap-[6px]">
                {/* No panel behind the day names: the weeks scrolling under them blur and fade out instead. */}
                <div className="sticky left-0 z-10 mr-1.5 flex w-10 shrink-0 isolate flex-col gap-[6px] pl-2 pr-1 text-xs font-medium text-muted-foreground before:pointer-events-none before:absolute before:inset-y-[-4px] before:left-0 before:-right-6 before:-z-10 before:bg-gradient-to-r before:from-card/60 before:to-transparent before:backdrop-blur-xl before:[mask-image:linear-gradient(to_right,#000_65%,transparent)]">
                  {DAYS.map((d, i) => (
                    <span key={i} className="h-5 leading-5 text-center">
                      {d}
                    </span>
                  ))}
                </div>
                {grid.map((week, wi) => (
                  <div key={wi} className="flex shrink-0 flex-col gap-[6px]">
                    {week.map((cell, di) => {
                      // Every square has its grey first, future days too; only the ones with
                      // cars pop up in colour on top of it.
                      if (!cell)
                        return <span key={di} className="size-5 rounded-[4px] bg-muted/50" />;
                      const lv = level(cell.count);
                      return (
                        <span key={di} className="relative size-5 rounded-[4px] bg-muted/50">
                          <button
                            type="button"
                            title={`${formatDMY(cell.date)} — ${cell.count} car${cell.count === 1 ? "" : "s"}${cell.spent ? ` · ${inr(cell.spent)}` : ""}`}
                            onClick={() =>
                              setSelected((prev) =>
                                prev === cell.key ? null : cell.count ? cell.key : null,
                              )
                            }
                            style={{ "--d": `${popDelay(cell.key)}ms` } as CSSProperties}
                            className={`absolute inset-0 rounded-[4px] ${
                              lv > 0 ? `cell-pop ${LEVEL_CLASS[lv]}` : ""
                            } ${
                              selected === cell.key
                                ? "ring-2 ring-primary ring-offset-2 ring-offset-background"
                                : ""
                            } ${cell.count ? "cursor-pointer" : "cursor-default"}`}
                          />
                        </span>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : view === "yearly" ? (
          <div ref={scrollContainerRef} key={`y-${mode}`} className="overflow-x-auto p-4">
            <div className="inline-flex min-w-full flex-wrap items-end gap-x-3 gap-y-2">
              {buckets.map((b, bi) => (
                <div key={b.key} className="flex flex-col items-center gap-1">
                  <div className="text-xs text-muted-foreground">{b.label}</div>
                  <PeriodSquare
                    bucket={b}
                    level={level(b.count)}
                    selected={selected === b.key}
                    onSelect={(k) => setSelected((prev) => (prev === k ? null : k))}
                    delay={popDelay(b.key)}
                  />
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div
            ref={scrollContainerRef}
            key={`m-${view}-${mode}-${range}`}
            className="overflow-x-auto py-4"
          >
            <div className="inline-flex min-w-full flex-col gap-1.5 pr-4">
              <MatrixHeader labels={matrix?.labels ?? []} />
              {(matrix?.rows ?? []).map((row) => (
                <MatrixRow
                  key={row.year}
                  delayOf={popDelay}
                  row={row}
                  level={level}
                  selected={selected}
                  onSelect={(k) => setSelected((prev) => (prev === k ? null : k))}
                />
              ))}
            </div>
            {(matrix?.rows.length ?? 0) === 0 && (
              <div className="p-6 text-center text-sm text-muted-foreground">
                No activity in this range.
              </div>
            )}
          </div>
        )}

        {view !== "yearly" && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-border/40 px-4 py-2.5 text-xs text-muted-foreground">
            <span>Less</span>
            {LEVEL_CLASS.map((c, i) => (
              <span key={i} className={`size-4 rounded-[4px] ${c}`} />
            ))}
            <span>More</span>
            <span className="ml-auto tabular-nums">{inrFull(stats.totalSpent)} total</span>
          </div>
        )}
      </section>

      {selectedBucket && (
        <section className="card-elevated flex min-w-0 flex-col overflow-hidden">
          <PeriodDetail
            bucket={selectedBucket}
            mode={mode}
            unit={unit}
            onClose={() => setSelected(null)}
          />
        </section>
      )}

      <section className="grid min-w-0 grid-cols-2 gap-2.5 sm:gap-4 lg:grid-cols-4">
        <InsightCard
          icon={<Car className="size-4" />}
          title="Top cars"
          rows={rank(insightRows, (r) => r.name || r.model || "Unknown", "count")}
          format={(v) => v.toLocaleString()}
        />
        <InsightCard
          icon={<Wallet className="size-4" />}
          title="Top spend cars"
          rows={rank(insightRows, (r) => r.name || r.model || "Unknown", "spent")}
          format={inr}
        />
        <InsightCard
          icon={<Tag className="size-4" />}
          title="Top brands"
          rows={rank(insightRows, (r) => r.brand, "count")}
          format={(v) => v.toLocaleString()}
        />
        <InsightCard
          icon={<Boxes className="size-4" />}
          title="Top makes"
          rows={rank(insightRows, (r) => r.make, "count")}
          format={(v) => v.toLocaleString()}
        />
      </section>

      {/* Its own panel, with its own controls: it reads the whole collection
          and ignores the tracker above (its mode, range, selection and the
          pre-order switch). */}
      <MonthlySpending rows={spendingRows} className="lg:h-[400px]" />
    </div>
  );
}

function PeriodSquare({
  bucket,
  level,
  selected,
  onSelect,
  delay = 0,
}: {
  bucket: Bucket;
  level: number;
  selected: boolean;
  onSelect: (key: string | null) => void;
  /** Milliseconds before it pops in, so a grid sweeps rather than appearing at once. */
  delay?: number;
}) {
  return (
    <span className={`relative ${SQUARE} bg-muted/50`}>
      <button
        type="button"
        title={`${bucket.label} — ${bucket.count} car${bucket.count === 1 ? "" : "s"}${bucket.spent ? ` · ${inr(bucket.spent)}` : ""}`}
        onClick={() => onSelect(bucket.count ? bucket.key : null)}
        style={{ "--d": `${delay}ms` } as CSSProperties}
        className={`absolute inset-0 rounded-[4px] ${level > 0 ? `cell-pop ${LEVEL_CLASS[level]}` : ""} ${
          selected ? "ring-2 ring-primary ring-offset-2 ring-offset-background" : ""
        } ${bucket.count ? "cursor-pointer" : "cursor-default"}`}
      />
    </span>
  );
}

function MatrixHeader({ labels }: { labels: string[] }) {
  return (
    <div className="flex items-center gap-[6px] text-xs text-muted-foreground">
      <div className="sticky left-0 z-10 mr-1.5 h-4 w-16 shrink-0 pl-4 pr-2 border-r border-border/40" />
      {labels.map((label, i) => (
        <span key={i} className="w-5 shrink-0 whitespace-nowrap text-center">
          {label}
        </span>
      ))}
    </div>
  );
}

function MatrixRow({
  row,
  delayOf,
  level,
  selected,
  onSelect,
}: {
  delayOf: (key: string) => number;
  row: { year: number; cells: (Bucket | null)[] };
  level: (count: number) => number;
  selected: string | null;
  onSelect: (key: string | null) => void;
}) {
  return (
    <div className="flex items-center gap-[6px]">
      <div className="sticky left-0 z-10 mr-1.5 flex h-5 w-16 shrink-0 items-center pl-4 pr-2 text-xs font-medium leading-5 text-muted-foreground border-r border-border/40">
        {row.year}
      </div>
      {row.cells.map((bucket, i) =>
        bucket ? (
          <PeriodSquare
            key={bucket.key}
            bucket={bucket}
            level={level(bucket.count)}
            selected={selected === bucket.key}
            onSelect={onSelect}
            delay={delayOf(bucket.key)}
          />
        ) : (
          <span key={i} className={`${SQUARE} bg-muted/50`} />
        ),
      )}
    </div>
  );
}

function rank(rows: Diecast[], key: (r: Diecast) => string, metric: "count" | "spent") {
  const map = new Map<string, number>();
  for (const r of rows) {
    const k = (key(r) || "").trim();
    if (!k) continue;
    map.set(k, (map.get(k) ?? 0) + (metric === "count" ? 1 : r.spent || 0));
  }
  return [...map.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([label, value]) => ({ label, value }));
}

function InsightCard({
  icon,
  title,
  rows,
  format,
}: {
  icon: React.ReactNode;
  title: string;
  rows: { label: string; value: number }[];
  format: (v: number) => string;
}) {
  const max = rows[0]?.value || 1;
  return (
    <div className="card-elevated min-w-0 overflow-hidden p-3 sm:p-4">
      <div className="flex items-center justify-between gap-1.5 text-xs font-medium uppercase tracking-wider text-muted-foreground sm:gap-2 sm:text-xs">
        <span className="truncate">{title}</span>
        <span className="grid size-5 shrink-0 place-items-center rounded-md bg-primary/15 text-primary sm:size-6">
          {icon}
        </span>
      </div>
      <ul className="mt-2.5 space-y-1.5 sm:mt-3 sm:space-y-2">
        {rows.map((r, ri) => (
          <li key={r.label} className="min-w-0">
            <div className="flex items-baseline justify-between gap-1.5 text-xs sm:text-sm">
              <span className="truncate font-medium text-foreground" title={r.label}>
                {r.label}
              </span>
              <span className="shrink-0 text-xs tabular-nums text-muted-foreground sm:text-xs">
                {format(r.value)}
              </span>
            </div>
            <div className="mt-1 h-1 rounded-full bg-muted/60 sm:h-1.5">
              <div
                className="bar-grow h-full rounded-full bg-primary/70"
                style={
                  {
                    width: `${Math.min(100, Math.max(8, (r.value / max) * 100))}%`,
                    "--d": `${ri * 120}ms`,
                  } as CSSProperties
                }
              />
            </div>
          </li>
        ))}
        {rows.length === 0 && (
          <li className="py-2 text-xs text-muted-foreground sm:py-3 sm:text-sm">No data yet.</li>
        )}
      </ul>
    </div>
  );
}

function PeriodDetail({
  bucket,
  mode,
  unit,
  onClose,
}: {
  bucket: Bucket | null;
  mode: Mode;
  unit: string;
  onClose?: () => void;
}) {
  if (!bucket) {
    return (
      <div className="grid flex-1 place-items-center p-6 text-center text-sm text-muted-foreground">
        Select a {unit} in the tracker to see the cars{" "}
        {mode === "ordered" ? "ordered" : "delivered"}.
      </div>
    );
  }
  const spent = bucket.items.reduce((s, r) => s + (r.spent || 0), 0);
  return (
    <>
      <div className="flex items-center justify-between border-b border-border p-4">
        <div>
          <h2 className="text-display text-lg font-semibold">{bucket.label}</h2>
          <p className="text-xs text-muted-foreground">
            {bucket.items.length} car{bucket.items.length === 1 ? "" : "s"} · {inrFull(spent)}
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close detail view"
            className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        )}
      </div>
      <div className="max-h-[228px] min-h-0 flex-1 overflow-y-auto p-2 overscroll-contain">
        <DayList items={bucket.items} />
      </div>
      {bucket.items.length > 3 && (
        <div className="border-t border-border/40 bg-muted/20 px-3 py-1.5 text-center text-xs text-muted-foreground">
          Showing 3 of {bucket.items.length} cars · scroll to see {bucket.items.length - 3} more
        </div>
      )}
    </>
  );
}

function DayList({ items }: { items: Diecast[] }) {
  const { open } = useCarDrawer();
  if (!items.length) {
    return (
      <div className="p-6 text-center text-sm text-muted-foreground">No cars in this period.</div>
    );
  }
  return (
    <ul className="divide-y divide-border/60">
      {items.map((r, i) => (
        <li
          key={(r.id || "") + i}
          onClick={() => open(r)}
          className="cursor-pointer rounded-md px-2 py-2.5 hover:bg-primary/[0.06]"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="truncate text-sm font-medium">{r.name || "—"}</div>
              <div className="truncate text-xs text-muted-foreground">{carSubLine(r)}</div>
              <div className="truncate text-xs text-muted-foreground">
                <Store className="mr-1 inline size-3" />
                {r.seller || "Unknown seller"}
              </div>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1.5">
              <div className="text-sm tabular-nums">{r.spent ? inr(r.spent) : "—"}</div>
              <StatusPill status={r.status} />
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}
