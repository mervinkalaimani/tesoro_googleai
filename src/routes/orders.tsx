import { SelectionBar, Tick } from "@/components/selection";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Truck,
  Plus,
  Pencil,
  Store,
  ChevronDown,
  ChevronRight,
  Filter,
  Layers,
  X,
  PackageCheck,
} from "lucide-react";
import { toast } from "sonner";
import { useCars, useCarsActions, useCarsRefresh, useCarsUndo } from "@/lib/cars-store";
import { TrackingLink } from "@/components/tracking-link";
import { trackingPageFor } from "@/lib/tracking";
import { CarThumb } from "@/components/car-thumb";
import { useCatalog } from "@/lib/catalog-store";
import { isPackMember, packMemberIds } from "@/lib/pack";
import { RowListSkeleton } from "@/components/dashboard-skeletons";
import { isInHand, isOpenOrder, normaliseStatus, statusRank, type Status } from "@/lib/status";
import { isLate, localDay } from "@/lib/delivery-watch";
import type { Diecast } from "@/lib/types";
import { useApp } from "@/lib/store";
import { filterRows } from "@/lib/search";
import { SegmentControl } from "@/components/segment-control";
import { formatDayMonthYear, inr, inrFull, parseDMY } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { ShippingBatchDialog } from "@/components/shipping-batch-dialog";

import { BulkAddCarsDialog } from "@/components/bulk-add-cars-dialog";
import { UpdateStatusButton } from "@/components/update-status-button";
import { useCarDrawer, useMinWidth } from "@/components/car-details-drawer";
import { PageHeading, PageToolbar } from "@/components/page-header";
import { FilterSelect, SortSelect, type SortDir } from "@/components/filter-select";
import { ExportButton } from "@/components/export-button";
import { OrdersSheet } from "@/components/orders-sheet";
import { statusLabel, statusTone } from "@/lib/order-status";
import { ProGate } from "@/components/pro-gate";
import { CountUp, Expand, FlipList, useDirection } from "@/components/motion";

export const Route = createFileRoute("/orders")({
  head: () => ({
    meta: [
      { title: "My Orders | VIIV" },
      {
        name: "description",
        content:
          "Track diecast shipments in transit and pre-order payments with advance paid, balance due, and expected delivery.",
      },
      { property: "og:title", content: "My Orders | VIIV" },
      {
        property: "og:description",
        content:
          "Track diecast shipments in transit and pre-order payments with advance paid, balance due, and expected delivery.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  // Lets the dashboard open this page on one segment — Late above all, which is
  // not a status and so has nowhere in the inventory to deep-link to.
  validateSearch: (search: Record<string, unknown>): { tab?: Tab } => {
    const tab = search.tab;
    return typeof tab === "string" && TABS.some((t) => t.value === tab) ? { tab: tab as Tab } : {};
  },
  component: () => (
    <ProGate title="My Orders" needs="plus">
      <OrdersPage />
    </ProGate>
  ),
});

const isOpenStatus = (s: string | null | undefined) => isOpenOrder(s);

/** Delivered batches are unbounded, so only recent ones are worth listing. */
const DELIVERED_WINDOW_DAYS = 90;

type SortMode = "expected" | "status" | "seller" | "orderDate";

/**
 * One segment per open status, plus Late and Delivered.
 *
 * There were seven, two of which no longer exist: Out for Delivery is part of
 * In Transit, and Delayed is not a status at all — a car is late when its day
 * has gone by, which is now worked out rather than set, so it gets a segment
 * that cuts across the others instead of sitting beside them.
 */
type Tab = "all" | "transit" | "ordered" | "onHold" | "preOrder" | "late" | "delivered";

const TABS: { value: Tab; label: string }[] = [
  { value: "all", label: "All Active" },
  { value: "transit", label: "In Transit" },
  { value: "ordered", label: "Ordered" },
  { value: "onHold", label: "On Hold" },
  { value: "preOrder", label: "PO" },
  { value: "late", label: "Late" },
  { value: "delivered", label: "Delivered" },
];

const TAB_STATUS: Record<"transit" | "ordered" | "onHold" | "preOrder", Status> = {
  transit: "In Transit",
  ordered: "Ordered",
  onHold: "On Hold",
  preOrder: "PO",
};

function inTab(r: Diecast, tab: Tab): boolean {
  const delivered = isInHand(r.status);
  if (tab === "delivered") return delivered;
  // All Active: everything still owed to you. A delivered order is finished
  // business and has a tab of its own — mixing the two meant the first screen
  // of this page was mostly parcels that had already arrived.
  if (delivered) return false;
  if (tab === "all") return true;
  // Late is a fact about a car, not a status, so it crosses the other tabs
  // rather than excluding them: a late parcel is still In Transit.
  if (tab === "late") return isLate(r);
  return normaliseStatus(r.status) === TAB_STATUS[tab];
}

/**
 * Nothing has left the seller yet. Pre-orders and held cars belong here rather
 * than with the shipments: an allocation waiting on a factory, a car the seller
 * is keeping for you, and a parcel waiting on a courier are the same thing to
 * anyone reading this page — not yet moving.
 */
const isWaitingSide = (status: string) => {
  const n = normaliseStatus(status);
  return n === "Ordered" || n === "PO" || n === "On Hold";
};

/** Where the grouping choice is remembered. */
const GROUP_BY_KEY = "dg.ordersGroupBy";
const SHEET_KEY = "dg.ordersSheet";

type Shipment = {
  key: string;
  /** The ID this group is gathered under — a parcel or a purchase. */
  groupId: string;
  seller: string;
  status: string;
  items: Diecast[];
  value: number;
  orderDate: string;
  eta: string;
  reference: string;
  delivered: boolean;
};

/**
 * What has been paid ahead and what is still owed on a parcel, worked out car by car: the cars in one
 * parcel can come from different order dates, and each carries its own advance. A pre-order always
 * says it; so does an order not yet in hand with any cost on it (unpaid shows the full total due,
 * fully paid shows "Paid"); a delivered one only when something is paid and something still due.
 */
function advanceOf(s: Shipment) {
  const paid = s.items.reduce((t, r) => t + (r.paid || 0), 0);
  const balance = s.items.reduce((t, r) => t + Math.max((r.spent || 0) - (r.paid || 0), 0), 0);
  const show =
    normaliseStatus(s.status) === "PO" ||
    (paid > 0 && balance > 0) ||
    (!s.delivered && paid + balance > 0);
  return { paid, balance, show };
}

function uniqueSorted(items: Diecast[], key: (r: Diecast) => string) {
  const s = new Set<string>();
  for (const it of items) {
    const v = key(it);
    if (v) s.add(v);
  }
  return [...s].sort((a, b) => a.localeCompare(b));
}

/** Shipments under their seller, sellers in the order they first appear. */
function sectionsBySeller(list: Shipment[]) {
  const map = new Map<string, Shipment[]>();
  for (const x of list) {
    const k = x.seller || "Unknown seller";
    map.set(k, [...(map.get(k) ?? []), x]);
  }
  return [...map].map(([title, items]) => ({ title, items }));
}

function exportName(s: Shipment) {
  return `order-${s.groupId || s.seller}`.toLowerCase().replace(/[^a-z0-9]+/g, "-");
}

/** Where the parcel is and what is still owed: what an opened order is opened to find out. */
function OrderDetails({
  s,
  onDeliver,
  facts = true,
}: {
  s: Shipment;
  onDeliver?: () => void;
  /** Off where the dates and balance are already on screen, as on a phone's card. */
  facts?: boolean;
}) {
  const { balance, show } = advanceOf(s);
  // One order ID can be split across parcels, so each courier and number is listed once.
  const parcels = [
    ...new Map(
      s.items
        .filter((c) => c.deliveryPartner || c.trackingId)
        .map((c) => [`${c.deliveryPartner}|${c.trackingId}`, c]),
    ).values(),
  ];
  const notes = [...new Set(s.items.map((c) => (c.transitInfo || "").trim()).filter(Boolean))];
  if (!facts && !parcels.length && !notes.length && !onDeliver) return null;
  return (
    <div className="space-y-2 border-b border-border/60 p-4 text-xs">
      {facts && (
        <dl className="grid grid-cols-3 gap-3 tabular-nums">
          <InlineFact label="Ordered" value={shortDate(s.orderDate)} />
          <InlineFact label={s.delivered ? "Delivered" : "Expected"} value={shortDate(s.eta)} />
          {show && <InlineFact label="Balance" value={balance > 0 ? inrFull(balance) : "Paid"} />}
        </dl>
      )}
      {parcels.map((c) =>
        trackingPageFor(c.deliveryPartner, c.trackingId) ? (
          <TrackingLink
            key={c.id}
            partner={c.deliveryPartner}
            trackingId={c.trackingId}
            className="max-w-sm [&>span:first-child]:whitespace-normal"
          />
        ) : (
          <p key={c.id} className="select-all">
            {[c.deliveryPartner, c.trackingId].filter(Boolean).join(" · ")}
          </p>
        ),
      )}
      {notes.map((n) => (
        <p key={n} className="text-muted-foreground">
          {n}
        </p>
      ))}
      {onDeliver && (
        <Button type="button" size="sm" className="w-full max-w-sm gap-1.5" onClick={onDeliver}>
          <PackageCheck className="size-4" />
          Mark delivered
        </Button>
      )}
    </div>
  );
}

/** One order on a phone; wider screens get the table. */
function ShipmentCard({
  s,
  onEdit,
  onOpenCar,
  onDeliver,
  ticked,
  onTick,
}: {
  s: Shipment;
  ticked: boolean;
  onTick: () => void;
  onEdit: () => void;
  onOpenCar: (car: Diecast) => void;
  onDeliver?: () => void;
}) {
  // Closed until asked for: the count is on the facts line.
  const [carsOpen, setCarsOpen] = useState(false);
  // A pre-order batch also says what has been paid and what is still owed.
  const { paid, balance, show: isPO } = advanceOf(s);
  const footerButton =
    "!flex h-11 min-w-0 flex-1 cursor-pointer items-center justify-center !rounded-none !border-0 !bg-transparent !bg-none !shadow-none px-3 !text-[13px] !font-semibold !text-foreground hover:!bg-transparent hover:opacity-70 [&_svg]:!hidden";

  return (
    <article className="card-elevated overflow-hidden">
      <header onClick={() => setCarsOpen((v) => !v)} className="cursor-pointer p-3">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
          {s.groupId && <Tick label={`Select ${s.groupId}`} ticked={ticked} onTick={onTick} />}
          <h2 className="min-w-0">
            {/* The click is the header's; the button is there for keyboards and screen readers. */}
            <button
              type="button"
              aria-expanded={carsOpen}
              className="block max-w-full truncate rounded font-mono text-sm font-bold tracking-tight focus-visible:outline-2 focus-visible:outline-ring"
            >
              {s.groupId || "Unassigned"}
            </button>
          </h2>
          <p className="min-w-0 truncate text-xs font-semibold text-muted-foreground">{s.seller}</p>
          <span
            className={`shrink-0 rounded-full border px-2 py-0.5 text-xs font-medium ${statusTone(
              s.status,
              s.delivered,
            )}`}
          >
            {statusLabel(s.status, s.delivered)}
          </span>
          {/* Four facts make a row of four; a pre-order has six (advance and balance too), which
              make two rows of three. */}
          <dl
            className={`order-last grid basis-full gap-x-3 gap-y-2 text-xs tabular-nums ${
              isPO ? "grid-cols-3" : "grid-cols-4"
            }`}
          >
            <InlineFact label="Cars" value={String(s.items.length)} />
            <InlineFact label="Ordered" value={shortDate(s.orderDate)} />
            <InlineFact
              label={s.delivered ? "Delivered" : "Expected"}
              value={shortDate(s.eta)}
              // Colour means something here: only an ETA that has passed is red.
              className={
                !s.delivered && Date.parse(s.eta) < Date.now() - 864e5
                  ? "text-destructive"
                  : undefined
              }
            />
            <InlineFact label="Total" value={inrFull(s.value)} />
            {isPO && <InlineFact label="Advance paid" value={inrFull(paid)} />}
            {isPO && (
              <InlineFact
                label="Balance"
                value={balance > 0 ? inrFull(balance) : "Paid"}
                className={
                  balance > 0
                    ? "text-amber-700 dark:text-amber-500"
                    : "text-emerald-700 dark:text-emerald-500"
                }
              />
            )}
          </dl>
          <ChevronRight
            aria-hidden
            className={`ml-auto size-4 shrink-0 text-muted-foreground transition-transform duration-200 ${
              carsOpen ? "rotate-90" : ""
            }`}
          />
        </div>
      </header>

      <Expand open={carsOpen}>
        <div className="border-t border-border">
          <OrderDetails s={s} onDeliver={onDeliver} facts={false} />
          {s.items.map((c) => (
            <ContentsItem key={c.id} car={c} onOpen={() => onOpenCar(c)} />
          ))}
        </div>
      </Expand>
      <footer className="flex w-full items-center border-t border-border px-2 py-1">
        <ExportButton
          rows={s.items}
          name={exportName(s)}
          label={s.groupId ? `Order ${s.groupId}` : `${s.seller} order`}
          iconOnly={false}
          text="Share"
          variant="ghost"
          size="sm"
          className={footerButton}
        />
        {s.groupId ? (
          <UpdateStatusButton
            onClick={onEdit}
            label="Update order"
            className={footerButton}
            title={`Update the ${s.items.length} car${s.items.length === 1 ? "" : "s"} in ${s.groupId}`}
          />
        ) : null}
      </footer>
    </article>
  );
}

/** Share and Update order, under an opened order. */
function OrderActions({ s, onEdit }: { s: Shipment; onEdit: () => void }) {
  return (
    <div className="flex shrink-0 items-center gap-2 border-t border-border/60 p-3">
      {/* This parcel, not the page it is on. */}
      <ExportButton
        rows={s.items}
        name={exportName(s)}
        label={s.groupId ? `Order ${s.groupId}` : `${s.seller} order`}
        iconOnly={false}
        text="Share"
        variant="ghost"
        size="sm"
        className="h-9 gap-1.5 px-3"
      />
      {s.groupId ? (
        <UpdateStatusButton
          onClick={onEdit}
          label="Update order"
          className="h-9 w-full max-w-[18rem] justify-center text-sm"
        />
      ) : null}
    </div>
  );
}

/** "2026-09-18" -> "18 Sept 2026"; anything unparseable is shown as written. */
function shortDate(value: string): string {
  if (!value) return "—";
  return formatDayMonthYear(value) || value;
}

function InlineFact({
  label,
  value,
  className = "",
}: {
  label: string;
  value: string;
  className?: string;
}) {
  return (
    <div className="min-w-0">
      <dt className="block text-[10px] leading-tight uppercase tracking-wider text-muted-foreground">
        {label}{" "}
      </dt>
      <dd className={`block font-semibold ${className}`}>{value}</dd>
    </div>
  );
}

/**
 * A car inside a shipment: its name, then what it is on the left and what it
 * cost against its retail price on the right.
 */
function ContentsItem({ car, onOpen }: { car: Diecast; onOpen: () => void }) {
  const title = car.name || `${car.make} ${car.model}`.trim() || "Unnamed car";
  const kind = [
    car.brand,
    (car.carNumber || "").replace(/^#/, ""),
    car.assortment,
    car.series,
    car.subSeries,
  ]
    .map((v) => (v || "").trim())
    .filter(Boolean)
    .join(" · ");
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen();
        }
      }}
      className="group relative flex cursor-pointer items-center gap-3 px-4 py-2.5 transition-colors after:pointer-events-none after:absolute after:bottom-0 after:left-[4.75rem] after:right-0 after:h-px after:bg-border/60 last:after:hidden hover:bg-primary/[0.06]"
    >
      <CarThumb car={car} className="size-12 shrink-0 rounded-lg" />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className="min-w-0 truncate text-left text-sm font-semibold group-hover:text-primary">
            {title}
          </span>
          <span className="shrink-0 text-sm font-semibold tabular-nums">{inr(car.spent || 0)}</span>
        </div>
        <span className="mt-0.5 block truncate text-xs text-muted-foreground">{kind || "—"}</span>
      </div>
    </div>
  );
}

/** Columns a table gives up when narrow, the first listed being the last to go. */
const OPTIONAL_COLUMNS = [
  ["seller", 144],
  ["cars", 64],
  ["ordered", 112],
  ["advance", 112],
] as const;

/**
 * The orders as a table where there is width for one: a heading row once, then a row per order, in the
 * same columns all the way down. A tap on a row opens its cars (in the panel beside the table when
 * there is room for one, under the row when there is not).
 */
function OrdersTable({
  sections,
  idLabel,
  withAdvance,
  docked,
  panelKey,
  onSelect,
  onOpenCar,
  onEdit,
  deliverer,
  picked,
  onTick,
}: {
  picked: string[];
  onTick: (id: string) => void;
  sections: { title: string; items: Shipment[] }[];
  idLabel: "Order ID" | "Shipping ID";
  withAdvance: boolean;
  docked: boolean;
  panelKey: string | null;
  onSelect: (key: string) => void;
  onOpenCar: (car: Diecast) => void;
  onEdit: (s: Shipment) => void;
  deliverer: (s: Shipment) => (() => void) | undefined;
}) {
  const [openKey, setOpenKey] = useState<string | null>(null);
  // The table scrolls inside its own card, so the card itself clips the rows: nothing can show above the
  // heading, whatever the browser does while scrolling. The heading is glass until rows are under it.
  const [scrolled, setScrolled] = useState(false);
  // Columns follow the card's own width, not the screen's: the side panel takes some of it.
  const frame = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = frame.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const watch = new ResizeObserver(() => setWidth(el.clientWidth));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  // Always there: ID, status, expected, total and, when anything is owed or paid, balance.
  const idWidth = idLabel === "Order ID" ? 204 : 172;
  let used = idWidth + 112 + 112 + 96 + (withAdvance ? 96 : 0);
  const has = { seller: false, cars: false, ordered: false, advance: false };
  for (const [name, px] of OPTIONAL_COLUMNS) {
    if (name === "advance" && !withAdvance) continue;
    if (used + px > width) break;
    used += px;
    has[name] = true;
  }
  const columns = 4 + Number(withAdvance) + Object.values(has).filter(Boolean).length;
  const th = `sticky top-0 z-10 px-3 py-2.5 text-left font-medium ${scrolled ? "bg-background" : ""}`;
  const num = "text-right tabular-nums";
  const td = "px-3 py-3";
  return (
    <div
      ref={frame}
      className="card-elevated sticky top-[125px] max-h-[calc(100dvh-9rem)] overflow-auto"
      onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 0)}
    >
      <table className="w-full table-fixed text-xs [&_tr>:first-child]:pl-4 [&_tr>:last-child]:pr-4">
        <colgroup>
          <col style={{ width: idWidth }} />
          {has.seller && <col style={{ width: 144 }} />}
          <col style={{ width: 112 }} />
          {has.cars && <col style={{ width: 64 }} />}
          {has.ordered && <col style={{ width: 112 }} />}
          <col style={{ width: 112 }} />
          <col style={{ width: 96 }} />
          {has.advance && <col style={{ width: 112 }} />}
          {withAdvance && <col style={{ width: 96 }} />}
        </colgroup>
        <thead>
          <tr className="border-b border-border text-[11px] uppercase tracking-wider text-muted-foreground">
            <th className={th}>{idLabel}</th>
            {has.seller && <th className={th}>Seller</th>}
            <th className={th}>Status</th>
            {has.cars && <th className={`${th} ${num}`}>Cars</th>}
            {has.ordered && <th className={th}>Ordered</th>}
            <th className={th}>Expected</th>
            <th className={`${th} ${num}`}>Total</th>
            {has.advance && <th className={`${th} ${num}`}>Advance paid</th>}
            {withAdvance && <th className={`${th} ${num}`}>Balance</th>}
          </tr>
        </thead>
        {/* Re-sorted, the rows glide to their new places. */}
        <FlipList
          as="tbody"
          ids={sections.flatMap((sec) => [
            ...(sec.title ? [`h|${sec.title}`] : []),
            ...sec.items.flatMap((s) => [s.key, `${s.key}|cars`]),
          ])}
        >
          {sections.map((sec) => [
            sec.title ? (
              <tr key={`h|${sec.title}`} className="border-t border-border/60 bg-muted/30">
                <td colSpan={columns} className="px-4 py-2 text-sm font-bold">
                  {sec.title}{" "}
                  <span className="text-xs font-medium text-muted-foreground">
                    {sec.items.length}
                  </span>
                </td>
              </tr>
            ) : null,
            ...sec.items.flatMap((s) => {
              const { paid, balance, show: isPO } = advanceOf(s);
              const selected = docked && panelKey === s.key;
              const open = !docked && openKey === s.key;
              const late = !s.delivered && Date.parse(s.eta) < Date.now() - 864e5;
              return [
                <tr
                  key={s.key}
                  aria-selected={selected}
                  onClick={() => (docked ? onSelect(s.key) : setOpenKey(open ? null : s.key))}
                  className={`cursor-pointer border-t border-border/60 hover:bg-primary/[0.05] ${
                    selected ? "bg-primary/10" : ""
                  }`}
                >
                  <td className={td}>
                    {/* The click is the row's; the button is there for keyboards and screen readers. */}
                    <div className="flex items-center gap-3">
                      {s.groupId ? (
                        <Tick
                          label={`Select ${s.groupId}`}
                          ticked={picked.includes(s.groupId)}
                          onTick={() => onTick(s.groupId)}
                        />
                      ) : (
                        <span className="w-4 shrink-0" />
                      )}
                      <button
                        type="button"
                        aria-expanded={docked ? selected : open}
                        className="block min-w-0 cursor-pointer truncate rounded font-mono text-sm font-bold tracking-tight focus-visible:outline-2 focus-visible:outline-ring"
                      >
                        {s.groupId || "Unassigned"}
                      </button>
                    </div>
                  </td>
                  {has.seller && (
                    <td className={`${td} truncate font-semibold text-muted-foreground`}>
                      {s.seller}
                    </td>
                  )}
                  <td className={td}>
                    <span
                      className={`inline-block rounded-full border px-2 py-0.5 text-xs font-medium ${statusTone(
                        s.status,
                        s.delivered,
                      )}`}
                    >
                      {statusLabel(s.status, s.delivered)}
                    </span>
                  </td>
                  {has.cars && <td className={`${td} ${num}`}>{s.items.length}</td>}
                  {has.ordered && (
                    <td className={`${td} tabular-nums`}>{shortDate(s.orderDate)}</td>
                  )}
                  <td className={`${td} tabular-nums ${late ? "text-destructive" : ""}`}>
                    {shortDate(s.eta)}
                  </td>
                  <td className={`${td} ${num} font-semibold`}>{inrFull(s.value)}</td>
                  {has.advance && <td className={`${td} ${num}`}>{isPO ? inrFull(paid) : ""}</td>}
                  {withAdvance && (
                    <td
                      className={`${td} ${num} font-semibold ${
                        balance > 0
                          ? "text-amber-700 dark:text-amber-500"
                          : "text-emerald-700 dark:text-emerald-500"
                      }`}
                    >
                      {isPO ? (balance > 0 ? inrFull(balance) : "Paid") : ""}
                    </td>
                  )}
                </tr>,
                // Always there, at no height while shut, so the cars open out of the row above.
                <tr key={`${s.key}|cars`}>
                  <td colSpan={columns} className="p-0">
                    <Expand open={open}>
                      <div className="border-t border-border/40 bg-muted/20">
                        <OrderDetails s={s} onDeliver={deliverer(s)} />
                        {s.items.map((c) => (
                          <ContentsItem key={c.id} car={c} onOpen={() => onOpenCar(c)} />
                        ))}
                        <OrderActions s={s} onEdit={() => onEdit(s)} />
                      </div>
                    </Expand>
                  </td>
                </tr>,
              ];
            }),
          ])}
          {sections.every((sec) => sec.items.length === 0) && (
            <tr>
              <td colSpan={columns} className="p-8 text-center text-muted-foreground">
                Nothing to show.
              </td>
            </tr>
          )}
        </FlipList>
      </table>
    </div>
  );
}

/**
 * An order's cars, in a panel that slides in from the right edge: the same way the activity log
 * grows beside a car, with no dark window over the page. The page makes room for it.
 */
function ShipmentPanel({
  s,
  open,
  onClose,
  onEdit,
  onOpenCar,
  onDeliver,
}: {
  s: Shipment | null;
  onDeliver?: () => void;
  open: boolean;
  onClose: () => void;
  onEdit: () => void;
  onOpenCar: (car: Diecast) => void;
}) {
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [open, onClose]);
  return (
    <aside
      aria-hidden={!open}
      inert={!open}
      className="sticky top-[7rem] hidden shrink-0 self-start overflow-hidden transition-[width,padding,margin,opacity] duration-300 ease-out lg:block"
      // Rides 1rem under the sticky toolbar (56px bar + 49px toolbar), never touching it.
      // The clip that lets it slide from nothing would also cut the panel's shadow into a box, so the
      // column carries room for the shadow all round and takes it back in its margin: the layout is
      // the panel's own size, and nothing of the frame is clipped.
      style={{
        width: open ? "calc(23rem + 2rem + 2rem)" : 0,
        padding: open ? "1rem 2rem 4rem 2rem" : 0,
        margin: open ? "-1rem -2rem -4rem -1.25rem" : 0,
        opacity: open ? 1 : 0,
        // The room round the panel is only for its shadow: clicks go through it to the list.
        pointerEvents: "none",
      }}
    >
      <div
        className="card-elevated flex max-h-[calc(100dvh-9rem)] w-[23rem] flex-col overflow-hidden text-foreground"
        style={{ pointerEvents: open ? "auto" : "none" }}
      >
        {s && (
          <>
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-border/60 p-4">
              <div className="min-w-0">
                <h3 className="truncate font-mono text-sm font-bold">
                  {s.groupId || "Unassigned"}
                </h3>
                <p className="truncate text-xs text-muted-foreground">
                  {s.seller} · {s.items.length} car{s.items.length === 1 ? "" : "s"} ·{" "}
                  {inrFull(s.value)}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close the order's cars"
                className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <OrderDetails s={s} onDeliver={onDeliver} />
              {s.items.map((c) => (
                <ContentsItem key={c.id} car={c} onOpen={() => onOpenCar(c)} />
              ))}
            </div>
            <OrderActions s={s} onEdit={onEdit} />
          </>
        )}
      </div>
    </aside>
  );
}

function OrdersPage() {
  const { query } = useApp();
  const cars = useCars();
  const { packMembers } = useCatalog();
  const memberIds = useMemo(() => packMemberIds(packMembers), [packMembers]);
  const loading = useCarsRefresh().refreshing && cars.length === 0;
  const drawer = useCarDrawer();
  const docked = useMinWidth(1024);
  /** Room for a table; a phone keeps the cards. */
  const wide = useMinWidth(640);
  /** The order whose cars are in the side panel. */
  const [panelKey, setPanelKey] = useState<string | null>(null);
  const search = Route.useSearch();
  const [mode, setMode] = useState<SortMode>("expected");
  const [dir, setDir] = useState<SortDir>("asc");
  // Seeded from ?tab= so a dashboard tile lands on the right segment; the
  // segments stay free to change it afterwards.
  const [tab, setTab] = useState<Tab>(search.tab ?? "all");
  const tabDir = useDirection(TABS.findIndex((t) => t.value === tab));
  const [seller, setSeller] = useState("all");
  /**
   * Which ID gathers the cards: the parcel they arrive in, or the purchase they
   * came from. They are different questions — one order is often split across
   * three parcels, and one parcel as often carries cars bought weeks apart —
   * and which one you want depends on whether you are chasing a delivery or
   * reconciling what you paid.
   *
   * Remembered, because it is a way of working rather than a one-off filter.
   */
  /** Headings the shipments sit under: none, or one per seller. */
  const [sectionBy, setSectionBy] = useState<"none" | "seller">("none");
  const [groupBy, setGroupBy] = useState<"shipping" | "order">(() => {
    try {
      return localStorage.getItem(GROUP_BY_KEY) === "order" ? "order" : "shipping";
    } catch {
      return "shipping";
    }
  });
  /** The spreadsheet instead of the cards: every car a row, sortable and filterable. */
  const [asSheet, setAsSheet] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SHEET_KEY) === "1";
    } catch {
      return false;
    }
  });
  const changeView = (v: "shipping" | "order" | "sheet") => {
    const sheet = v === "sheet";
    setAsSheet(sheet);
    try {
      localStorage.setItem(SHEET_KEY, sheet ? "1" : "0");
    } catch {
      // As below: the preference is lost, not the page.
    }
    if (!sheet) changeGroupBy(v);
  };
  const changeGroupBy = (v: "shipping" | "order") => {
    setGroupBy(v);
    try {
      localStorage.setItem(GROUP_BY_KEY, v);
    } catch {
      // A browser refusing storage costs the preference, not the page.
    }
  };
  const [batchOpen, setBatchOpen] = useState(false);
  const [selectedShippingId, setSelectedShippingId] = useState("");
  // Update order opens the order the card is: its own ID, and only delivered cars when the card shows them.
  const [batchHidesDelivered, setBatchHidesDelivered] = useState(false);
  const [ticked, setTicked] = useState<string[]>([]);
  const [batchIds, setBatchIds] = useState<string[]>([]);
  // A ticked ID means nothing once the page is grouped or filtered another way.
  useEffect(() => setTicked([]), [groupBy, tab, seller]);
  const tickOrder = (id: string) =>
    setTicked((t) => (t.includes(id) ? t.filter((x) => x !== id) : [...t, id]));
  const editOrder = (x: Shipment) => {
    setBatchIds([]);
    setSelectedShippingId(x.groupId);
    setBatchHidesDelivered(!x.items.some((r) => isInHand(r.status)));
    setBatchOpen(true);
  };

  const { updateCarsByShippingId } = useCarsActions();
  // A toast outlives the render that made it, so its Undo reads the latest one from here.
  const carsUndo = useCarsUndo();
  const undoRef = useRef(carsUndo);
  undoRef.current = carsUndo;

  /** One press for a parcel that has arrived. Offered only when all of it is on the way. */
  const deliverer = (x: Shipment) => {
    const idField = groupBy === "order" ? "orderId" : "shippingId";
    const id = x.groupId.toLowerCase();
    // The store writes every open car on the ID, so every one of them has to qualify.
    const open = cars.filter(
      (c) => (c[idField] || "").trim().toLowerCase() === id && !isInHand(c.status),
    );
    const onTheWay = (c: Diecast) => ["Ordered", "In Transit"].includes(normaliseStatus(c.status));
    if (!id || !open.length || !open.every(onTheWay)) return undefined;
    return async () => {
      const label = `marking ${x.groupId} delivered`;
      try {
        const count = await updateCarsByShippingId(
          x.groupId,
          { status: "In Hand", date: localDay() },
          { idField, excludeAvailable: true, label },
        );
        toast.success(`${x.groupId}: ${count} car${count === 1 ? "" : "s"} delivered`, {
          action: {
            label: "Undo",
            onClick: () => {
              const { undo, undoLabel } = undoRef.current;
              if (undoLabel === label) undo();
              else toast.info("Something else changed since. Use Undo in the top bar.");
            },
          },
        });
      } catch (err) {
        toast.error((err as Error).message);
      }
    };
  };

  // Arriving from the dashboard a second time, with the page already mounted.
  useEffect(() => {
    if (search.tab) setTab(search.tab);
  }, [search.tab]);

  const scoped = useMemo(() => filterRows(cars, query), [cars, query]);

  const orderRows = useMemo(() => {
    const cutoff = Date.now() - DELIVERED_WINDOW_DAYS * 86_400_000;
    return scoped.filter((r) => {
      // A car filed inside a multipack is part of its box, which is the one line that is ordered.
      if (isPackMember(r, memberIds)) return false;
      if (isOpenStatus(r.status)) return true;
      // Recently delivered batches stay visible so they can be reviewed.
      if (isInHand(r.status) && (r.shippingId || "").trim()) {
        const d = parseDMY(r.date);
        return d ? d.getTime() >= cutoff : false;
      }
      return false;
    });
  }, [scoped, memberIds]);

  const sellerOpts = useMemo(() => uniqueSorted(orderRows, (r) => r.seller), [orderRows]);

  // Seller alone, so the tiles keep reporting on waiting orders while the
  // in-transit tab is open — a KPI that empties when you filter past it is
  // measuring the tab, not the orders.
  const bySeller = useMemo(
    () => orderRows.filter((r) => seller === "all" || r.seller === seller),
    [orderRows, seller],
  );

  const totals = useMemo(() => {
    let transitCount = 0;
    let transitValue = 0;
    let waitingCount = 0;
    let waitingValue = 0;
    let due = 0;
    for (const r of bySeller) {
      if (isInHand(r.status)) continue;
      due += Math.max((r.spent || 0) - (r.paid || 0), 0);
      if (isWaitingSide(r.status)) {
        waitingCount += 1;
        waitingValue += r.spent || 0;
      } else {
        transitCount += 1;
        transitValue += r.spent || 0;
      }
    }
    return { transitCount, transitValue, waitingCount, waitingValue, due };
  }, [bySeller]);

  const filtered = useMemo(() => bySeller.filter((r) => inTab(r, tab)), [bySeller, tab]);

  // A segment with nothing behind it is hidden — the same rule Inventory's
  // status segments follow. The one you are on stays, even if its last order
  // was just delivered, so the control does not jump out from under you.
  const visibleTabs = useMemo(
    () =>
      TABS.filter(
        (t) => t.value === "all" || t.value === tab || bySeller.some((r) => inTab(r, t.value)),
      ),
    [bySeller, tab],
  );

  const shipments = useMemo<Shipment[]>(() => {
    const map = new Map<string, Diecast[]>();
    for (const r of filtered) {
      const id = ((groupBy === "order" ? r.orderId : r.shippingId) || "").trim();
      // A car with no ID to group by still has to appear, so it falls back to
      // the three things that make it one purchase: who, when, and what state.
      const key = id || `${r.seller || "Unknown"}|${r.orderDate || "—"}|${r.status}`;
      const arr = map.get(key) ?? [];
      arr.push(r);
      map.set(key, arr);
    }

    const out: Shipment[] = [];
    for (const [key, items] of map) {
      const first = items[0];
      const delivered = isInHand(first.status);
      out.push({
        key,
        groupId: ((groupBy === "order" ? first.orderId : first.shippingId) || "").trim(),
        seller: first.seller || "Unknown seller",
        status: first.status,
        items,
        value: items.reduce((s, r) => s + (r.spent || 0), 0),
        orderDate: first.orderDate || "",
        eta: delivered
          ? first.date || ""
          : first.expectedDate || first.date || (first.transitInfo || "").trim(),
        reference: (first.transitInfo || "").trim(),
        delivered,
      });
    }

    const rank = (s: Shipment) => (s.delivered ? 90 : statusRank(s.status));
    const t = (v: string) => parseDMY(v)?.getTime() ?? 0;
    // Each comparison is written ascending; descending flips only that one,
    // so ties still fall back the same way.
    const sign = dir === "asc" ? 1 : -1;
    return out.sort((a, b) => {
      // What is closest to your hands leads, whatever the dates say: In
      // Transit, then Ordered, then On Hold, then PO. A pre-order with an
      // earlier expected date is not more urgent than a parcel that is out
      // for delivery — it is a guess at a release, months out, against a
      // courier who has your box today.
      //
      // Sorting by seller or by order date is an explicit ask for a different
      // shape, so those two are left to do what they say.
      if (mode === "expected" || mode === "status") {
        const byStatus = (rank(a) - rank(b)) * (mode === "status" ? sign : 1);
        if (byStatus !== 0) return byStatus;
      }

      if (mode === "expected") {
        // Delivered orders, and ones with no date to go by, stay at the bottom
        // whichever way the dates run.
        const group = (s: Shipment) => (s.delivered ? 2 : parseDMY(s.eta) ? 0 : 1);
        const g = group(a) - group(b);
        if (g !== 0) return g;
        if (group(a) === 0) {
          const d = (t(a.eta) - t(b.eta)) * sign;
          if (d !== 0) return d;
        }
      } else if (mode === "seller") {
        const s = a.seller.localeCompare(b.seller) * sign;
        if (s !== 0) return s;
      } else if (mode === "orderDate") {
        const d = (t(a.orderDate) - t(b.orderDate)) * sign;
        if (d !== 0) return d;
      }
      const r = (rank(a) - rank(b)) * (mode === "status" ? sign : 1);
      if (r !== 0) return r;
      return t(b.orderDate) - t(a.orderDate);
    });
  }, [filtered, mode, dir, groupBy]);

  const inShipmentOrders = useMemo(() => {
    return shipments.filter(
      (s) =>
        !s.delivered &&
        (normaliseStatus(s.status) === "In Transit" || normaliseStatus(s.status) === "Ordered"),
    );
  }, [shipments]);

  const inShipmentCarCount = useMemo(() => {
    return inShipmentOrders.reduce((sum, s) => sum + s.items.length, 0);
  }, [inShipmentOrders]);

  // The panel keeps its last order while it slides shut, so it empties after it has gone.
  const panelOrder = docked ? (shipments.find((x) => x.key === panelKey) ?? null) : null;
  const lastPanelOrder = useRef<Shipment | null>(null);
  if (panelOrder) lastPanelOrder.current = panelOrder;

  return (
    <div className="mx-auto max-w-[1600px] space-y-3 p-3 md:p-6">
      <PageHeading
        title="My Orders"
        subtitle={
          <>
            <CountUp value={inShipmentOrders.length} />{" "}
            {inShipmentOrders.length === 1 ? "order" : "orders"} in shipment ·{" "}
            <CountUp value={inShipmentCarCount} /> {inShipmentCarCount === 1 ? "car" : "cars"}
          </>
        }
      >
        {/* The two actions that make or change an order sit beside the title. */}
        <Button
          size="sm"
          variant="outline"
          className="gap-1.5"
          onClick={() => {
            setBatchIds([]);
            setSelectedShippingId("");
            setBatchHidesDelivered(false);
            setBatchOpen(true);
          }}
          title={`Update an order by its ${groupBy === "order" ? "order ID" : "shipping ID"}`}
          aria-label={`Update an order by its ${groupBy === "order" ? "order ID" : "shipping ID"}`}
        >
          <Pencil className="size-3.5" />
          {/* An icon until it is pointed at, when it says what it does. */}
          <span className="reveal-label">
            <span>Update order</span>
          </span>
        </Button>
        <BulkAddCarsDialog
          trigger={
            <Button size="sm" className="gap-1.5">
              <Plus className="size-4" />
              <span className="hidden sm:inline">New shipment</span>
            </Button>
          }
        />
      </PageHeading>

      <PageToolbar
        sticky
        // One line on a phone: the tabs shrink and scroll beside the controls.
        oneLine
        left={
          <>
            <SegmentControl
              value={tab}
              onChange={setTab}
              options={visibleTabs}
              className="w-auto max-sm:text-xs max-sm:[&>button]:px-2"
            />
            {/* On a phone the two cycle pills sit together, sharing one (i); from sm up the
                grouping segments are on the right, as before. */}
            <SegmentControl
              value={asSheet ? "sheet" : groupBy}
              onChange={changeView}
              options={[
                { value: "shipping", label: "Shipping ID" },
                { value: "order", label: "Order ID" },
                { value: "sheet", label: "Table" },
              ]}
              className="sm:hidden"
            />
          </>
        }
        right={
          <>
            {/* Which ID gathers the cards. */}
            <div className="hidden sm:contents">
              <SegmentControl
                value={asSheet ? "sheet" : groupBy}
                onChange={changeView}
                options={[
                  { value: "shipping", label: "Shipping ID" },
                  { value: "order", label: "Order ID" },
                  { value: "sheet", label: "Table" },
                ]}
                className="w-auto shrink-0 max-sm:text-xs max-sm:[&>button]:px-2"
              />
            </div>
            <FilterSelect
              value={seller}
              onChange={setSeller}
              icon={<Filter className="size-3.5" />}
              label="Seller"
              iconOnly
              options={[
                { value: "all", label: "All sellers" },
                ...sellerOpts.map((s) => ({ value: s, label: s })),
              ]}
            />
            <FilterSelect
              value={sectionBy}
              onChange={(v) => setSectionBy(v as "none" | "seller")}
              icon={<Layers className="size-3.5" />}
              label="Group by"
              neutral="none"
              iconOnly
              options={[
                { value: "none", label: "No grouping" },
                { value: "seller", label: "Seller" },
              ]}
            />
            <SortSelect
              value={mode}
              dir={dir}
              onChange={(v, d) => {
                setMode(v);
                setDir(d);
              }}
              iconOnly
              neutral="expected"
              options={[
                { value: "expected", label: "Expected", dir: "asc" },
                { value: "status", label: "Status", dir: "asc" },
                { value: "seller", label: "Seller", dir: "asc" },
                { value: "orderDate", label: "Order date", dir: "desc" },
              ]}
            />
          </>
        }
      />

      {loading ? (
        <RowListSkeleton rows={5} thumb={false} />
      ) : asSheet ? (
        <OrdersSheet rows={filtered} onOpen={(car) => drawer.open(car)} />
      ) : (
        // The panel is a column beside the list, so it starts on the same line as the first order
        // and stays in view as the list scrolls.
        <div className="flex items-start">
          {/* A new segment comes in from the side its tab is on. */}
          <div key={tab} data-slide={tabDir} className="min-w-0 flex-1 space-y-5">
            {wide && shipments.length > 0 ? (
              <OrdersTable
                sections={
                  sectionBy === "seller"
                    ? sectionsBySeller(shipments)
                    : [{ title: "", items: shipments }]
                }
                idLabel={groupBy === "order" ? "Order ID" : "Shipping ID"}
                withAdvance={shipments.some((x) => advanceOf(x).show)}
                docked={docked}
                panelKey={panelKey}
                onSelect={(key) => setPanelKey((k) => (k === key ? null : key))}
                onOpenCar={(car) => drawer.open(car)}
                onEdit={editOrder}
                picked={ticked}
                onTick={tickOrder}
                deliverer={deliverer}
              />
            ) : null}
            {!wide &&
              (sectionBy === "seller"
                ? sectionsBySeller(shipments)
                : [{ title: "", items: shipments }]
              ).map((sec) => (
                <section key={sec.title} className="space-y-3">
                  {sec.title && (
                    <h2 className="flex items-center gap-2 text-sm font-bold">
                      {sec.title}
                      <span className="text-xs font-medium text-muted-foreground">
                        {sec.items.length}
                      </span>
                    </h2>
                  )}
                  <FlipList ids={sec.items.map((s) => s.key)} className="space-y-3">
                    {sec.items.map((s) => (
                      <ShipmentCard
                        key={s.key}
                        s={s}
                        onDeliver={deliverer(s)}
                        ticked={ticked.includes(s.groupId)}
                        onTick={() => tickOrder(s.groupId)}
                        onOpenCar={(car) => drawer.open(car)}
                        onEdit={() => editOrder(s)}
                      />
                    ))}
                  </FlipList>
                </section>
              ))}
            {shipments.length === 0 && (
              <div className="card-elevated p-8 text-center text-sm text-muted-foreground">
                {tab === "delivered"
                  ? `No deliveries in the last ${DELIVERED_WINDOW_DAYS} days.`
                  : "No open orders."}
              </div>
            )}
          </div>
          <ShipmentPanel
            s={lastPanelOrder.current}
            open={Boolean(panelOrder)}
            onClose={() => setPanelKey(null)}
            onDeliver={lastPanelOrder.current ? deliverer(lastPanelOrder.current) : undefined}
            onEdit={() => lastPanelOrder.current && editOrder(lastPanelOrder.current)}
            onOpenCar={(car) => drawer.open(car)}
          />
        </div>
      )}

      {ticked.length > 0 && (
        <SelectionBar label="Selected orders">
          <span className="font-semibold tabular-nums">
            {ticked.length} selected
            <span className="font-normal text-muted-foreground">
              {" · "}
              {shipments
                .filter((x) => ticked.includes(x.groupId))
                .reduce((n, x) => n + x.items.length, 0)}{" "}
              cars
            </span>
          </span>
          <Button type="button" size="sm" variant="ghost" onClick={() => setTicked([])}>
            Clear
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => {
              const chosen = shipments.filter((x) => ticked.includes(x.groupId));
              setBatchIds(ticked);
              setSelectedShippingId(ticked[0]);
              setBatchHidesDelivered(!chosen.every((x) => x.delivered));
              setBatchOpen(true);
            }}
          >
            Edit
          </Button>
        </SelectionBar>
      )}

      <ShippingBatchDialog
        open={batchOpen}
        onOpenChange={setBatchOpen}
        ids={batchIds.length > 1 ? batchIds : undefined}
        onUpdated={() => setTicked([])}
        initialShippingId={selectedShippingId}
        idField={groupBy === "order" ? "orderId" : "shippingId"}
        excludeAvailable={batchHidesDelivered}
      />
    </div>
  );
}
