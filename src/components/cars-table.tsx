import { CopiesBadge } from "@/components/copies-badge";
import { isPreOrder } from "@/lib/status";
import type { ReactNode } from "react";

import type { Diecast } from "@/lib/types";
import { inr, inrFull, mrpRatio, inrPrice } from "@/lib/format";
import { cn } from "@/lib/utils";

import { CarMarks, ChangedDot } from "@/components/car-marks";
import { useCarDrawer } from "@/components/car-details-drawer";
// Lives in its own module: the details drawer shows one too, and it imports
// this file — reading it from here would close a cycle between them.
import { StatusPill } from "@/components/status-pill";
import { CarThumb } from "@/components/car-thumb";

import { carNumberOf, carSubLine, carSubLineParts } from "@/lib/car-subline";

// Re-exported so the pages that import them from here still can.
export { StatusPill, carSubLine };

/**
 * What the name sits above in the table: the series, and nothing the Brand
 * column already carries.
 */
const modelLine = (r: Parameters<typeof carSubLineParts>[0]) =>
  carSubLineParts(r, true, true).join(" · ");

/** Payment status text — only meaningful for Pre Order rows. */
export function paymentStatusText(r: Diecast): string | null {
  if (!isPreOrder(r.status)) return null;
  const payment = (r.payment || "").trim();
  const paid = r.paid || 0;
  if (!payment && !paid) return null;
  const p = payment.toLowerCase();
  if (p === "paid") return "Fully paid";
  if (paid > 0) return `${inrFull(paid)} advance paid`;
  return "Adv not paid";
}

/** Short advance-payment note for Pre Order cars, shown under the spent amount. */
export function advanceText(r: Diecast): string | null {
  if (!isPreOrder(r.status)) return null;
  const p = (r.payment || "").trim().toLowerCase();
  const paid = r.paid || 0;
  if (p === "paid") return "Fully paid";
  if (paid > 0) return `${inr(paid)} adv`;
  if (!p) return null;
  return "Adv not paid";
}

/**
 * "MRP ₹150 (+2.2x)" — the list price and, beside it, how far off it the price
 * paid landed. It used to be two lines, the second of them a sentence ("2.2x
 * higher than MRP"), which is a line of prose under every car to say one
 * number. Over MRP is red, under it green, and at MRP there is no multiplier
 * because there is nothing to report.
 */
export function MrpNote({ spent, mrp }: { spent: number; mrp: number }) {
  if (!(mrp > 0)) return null;
  const ratio = spent > 0 ? mrpRatio(spent, mrp) : null;

  return (
    <>
      MRP {inrPrice(mrp)}
      {ratio && (
        <span
          className={cn(
            "ml-1 font-medium tabular-nums",
            ratio.over
              ? "text-rose-600 dark:text-rose-400"
              : "text-emerald-600 dark:text-emerald-400",
          )}
        >
          ({ratio.over ? "+" : "-"}
          {ratio.text})
        </span>
      )}
    </>
  );
}

/** Single consolidated cost cell: spent, MRP comparison, and advance payment. */
export function CostCell({
  car: r,
  align = "right",
  showMrp = true,
  showAdvance = true,
  spentOverride,
}: {
  car: Diecast;
  align?: "right" | "left";
  /** Off where only the price matters, not how it compares with the MRP. */
  showMrp?: boolean;
  /** Off where the advance has a column of its own. */
  showAdvance?: boolean;
  /**
   * Spend from outside this row. My Cars collapses the copies of one casting
   * into a single line and passes the group's total, because what six Lightning
   * McQueens cost is not what the newest one cost.
   *
   * The MRP comparison goes with it: one copy's MRP against six copies' spend
   * would read as 500% over.
   */
  spentOverride?: number;
}) {
  const spent = spentOverride ?? r.spent ?? 0;
  const mrp = showMrp && spentOverride === undefined ? r.mrp || 0 : 0;
  const adv = showAdvance ? advanceText(r) : null;

  return (
    <div className={`min-w-0 ${align === "right" ? "text-right" : "text-left"}`}>
      <div className="truncate tabular-nums">{spent ? inr(spent) : "—"}</div>
      {adv && <div className="truncate text-xs text-muted-foreground">{adv}</div>}
      {mrp > 0 && (
        <div className="truncate text-xs text-muted-foreground">
          <MrpNote spent={spent} mrp={mrp} />
        </div>
      )}
    </div>
  );
}

/** Kept as the name every page already imports; the marks themselves live in
 *  car-marks so the flame and the star are one drawing each. */
export function CarBadges({
  car,
  primary = "favourite",
}: {
  car: Diecast;
  primary?: "favourite" | "chase";
}) {
  return <CarMarks car={car} primary={primary} className="gap-1.5" />;
}

/**
 * One car, for a phone: the name, what it is, who sold it, what it cost.
 *
 * Label-and-value rows were tried and dropped — nine of them per car turned a
 * list you scan into a list you read. Three lines instead, in the order you
 * would say them out loud: which car it is and where it is, what kind of car it
 * is, and who it came from for how much. Tapping it opens the car, which is
 * where the rest of the fields live.
 */
export function CarListCard({
  car,
  onOpen,
  actions,
  badgePrimary = "favourite",
  showMrp = true,
  variant = "default",
  copies = 1,
  copiesExpanded = false,
  onToggleCopies,
  showMoney = true,
  showStatus = true,
  badgesAtEnd = false,
  showImage = false,
  showCost = true,
}: {
  car: Diecast;
  onOpen: () => void;
  /** Icon buttons for this car, at the foot of the card. */
  actions?: ReactNode;
  badgePrimary?: "favourite" | "chase";
  showMrp?: boolean;
  variant?: "default" | "collection";
  /** How many copies of this casting the row stands for. 1 hides the mark. */
  copies?: number;
  copiesExpanded?: boolean;
  onToggleCopies?: () => void;
  /** False drops the price and the seller line: what it cost and who from. */
  showMoney?: boolean;
  /** False drops the status pill. */
  showStatus?: boolean;
  /** The favourite / chase marks at the right end of the name line, not after the name. */
  badgesAtEnd?: boolean;
  /** The car's photograph at the left of the row. */
  showImage?: boolean;
  /** False drops what it cost, how that sat against the MRP and how it was paid for. */
  showCost?: boolean;
}) {
  const pay = paymentStatusText(car) ?? advanceText(car);
  const spent = car.spent || 0;
  const mrp = showMrp ? car.mrp || 0 : 0;
  // The MRP line only when it says something. "MRP ₹600" against a ₹600 car is
  // a row of type to tell you nothing happened.
  const showMrpNote = mrp > 0 && spent > 0 && Math.round(mrp) !== Math.round(spent);

  return (
    <article className="card-elevated overflow-hidden">
      {/* Three lines, evenly spaced. They used to be 0.5 apart and then 2
          apart, which read as two blocks with the seller exiled below — and
          made every card taller than its contents needed. One gap value, and
          the card is as tall as three lines of text plus its padding. */}
      <button
        type="button"
        onClick={onOpen}
        className={cn(
          "w-full p-2.5 text-left",
          showImage ? "flex items-center gap-3" : "block space-y-1",
        )}
      >
        {/* Concentric with the card: its 1.5rem corner less the 0.625rem of
            padding round the photograph. */}
        {showImage && (
          <CarThumb
            car={car}
            className="size-16 shrink-0 overflow-hidden rounded-[calc(1.5rem-0.625rem)]"
          />
        )}
        <div className={cn(showImage ? "min-w-0 flex-1 space-y-1" : "contents")}>
          {/* NAME AND PRICE. Two things you can read at arm's length, one at each
            end of the line — what it is, and what it cost. */}
          <div className="flex items-start justify-between gap-3">
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="truncate text-sm font-semibold">{car.name || "—"}</span>
              <ChangedDot car={car} />
              {!badgesAtEnd && <CarBadges car={car} primary={badgePrimary} />}
              <CopiesBadge n={copies} />
            </span>
            {badgesAtEnd && (
              <span className="shrink-0">
                <CarBadges car={car} primary={badgePrimary} />
              </span>
            )}
            {showMoney && showCost && (
              <span className="shrink-0 text-sm font-semibold tabular-nums">
                {spent ? inr(spent) : "—"}
              </span>
            )}
          </div>

          {/* WHAT KIND OF CAR */}
          <div className="truncate text-xs text-muted-foreground">{carSubLine(car)}</div>

          {/* WHO IT CAME FROM, AND WHERE IT IS.
            The seller was not on this card at all, which made a phone the one
            place you could not answer "where did I get this". */}
          {(showMoney || showStatus) && (
            <div className="flex items-end justify-between gap-3">
              {showMoney && (
                <>
                  {/* One line, not two. The seller, what was paid and how it sat
              against the MRP are three short facts about the same purchase,
              and giving the last two a line of their own made every card in
              the list a line taller to say half a sentence. */}
                  <span className="flex min-w-0 items-center gap-1 truncate text-xs text-muted-foreground">
                    <span className="truncate">{car.seller || "—"}</span>
                    {showCost && pay && (
                      <>
                        <span aria-hidden>·</span>
                        <span className="shrink-0">{pay}</span>
                      </>
                    )}
                    {showCost && showMrpNote && (
                      <>
                        <span aria-hidden>·</span>
                        <span className="shrink-0">
                          <MrpNote spent={spent} mrp={mrp} />
                        </span>
                      </>
                    )}
                  </span>
                </>
              )}
              {showStatus && (
                <span className="shrink-0">
                  <StatusPill status={car.status} />
                </span>
              )}
            </div>
          )}
        </div>
      </button>

      {/* Its own element rather than a control inside the card-wide button,
          which would be a button nested in a button. */}
      {copies > 1 && onToggleCopies && (
        <button
          type="button"
          aria-expanded={copiesExpanded}
          onClick={onToggleCopies}
          className="w-full border-t border-border/60 px-3 py-1.5 text-left text-xs font-medium text-primary hover:bg-primary/[0.06]"
        >
          {copiesExpanded ? "Hide the other copies" : `Show all ${copies} copies`}
        </button>
      )}

      {actions && (
        <div className="flex items-center justify-end gap-0.5 border-t border-border/60 px-3 py-2">
          {actions}
        </div>
      )}
    </article>
  );
}

/** Shared table used by Favourites / Collection expansion / Duplicates expansion. */
export function CarsTable({
  rows,
  showBadgeCol = true,
  badgePrimary = "favourite",
  bare = false,
  showMrp = true,
  variant = "default",
  showMoney = true,
  showStatus = true,
  badgesAtEnd = false,
  showImage = false,
}: {
  rows: Diecast[];
  showBadgeCol?: boolean;
  badgePrimary?: "favourite" | "chase";
  /** Hides the MRP and the cost-against-MRP lines under each price. */
  showMrp?: boolean;
  /** False drops the Seller and Cost columns, and the price on the phone cards. */
  showMoney?: boolean;
  /** False drops the Status column, and the status pill on the phone cards. */
  showStatus?: boolean;
  /** Phone cards: the favourite / chase marks at the right end of the name line. */
  badgesAtEnd?: boolean;
  /** Phone cards: the car's photograph at the left of each row. */
  showImage?: boolean;
  /**
   * The phone cards sit straight on the page rather than inset inside a
   * frame, so they line up with the page's own edges.
   */
  bare?: boolean;
  variant?: "default" | "collection";
}) {
  const { open } = useCarDrawer();
  return (
    <>
      {/* Phones get cards rather than a table that has to be dragged sideways. */}
      <div className={`space-y-2 md:hidden ${bare ? "" : "p-2"}`}>
        {rows.map((r, i) => (
          <CarListCard
            key={(r.id || "") + i}
            car={r}
            onOpen={() => open(r)}
            badgePrimary={badgePrimary}
            showMrp={showMrp}
            variant={variant}
            showMoney={showMoney}
            showStatus={showStatus}
            badgesAtEnd={badgesAtEnd}
            showImage={showImage}
          />
        ))}
        {rows.length === 0 && (
          <p className="p-8 text-center text-sm text-muted-foreground">No cars to show.</p>
        )}
      </div>

      <div className="hidden h-full w-full overflow-auto max-h-[calc(100vh-10.5rem)] md:block">
        <table className="w-full table-fixed text-sm">
          <colgroup>
            <col />
            <col className="w-[9rem] md:w-[11rem]" />
            <col className="hidden w-[8rem] md:table-column" />
            {showMoney && <col className="hidden w-[9rem] md:table-column" />}
            {showMoney && <col className="w-[7rem] md:w-[8rem]" />}
            {showStatus && <col className="w-[7rem] md:w-[8rem]" />}
            {showBadgeCol && <col className="w-[7.5rem]" />}
          </colgroup>
          {/* z-[1], not z-10: enough to stay over the rows it heads, and below
              a page's sticky filter bar (z-10), which it used to slide over. */}
          <thead className="sticky top-0 z-[1] bg-muted text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-3 py-2.5 font-medium md:px-4">Model</th>
              <th className="px-3 py-2.5 font-medium md:px-4">Brand / Assortment</th>
              <th className="hidden px-4 py-2.5 font-medium md:table-cell">Colour</th>
              {showMoney && (
                <th className="hidden px-4 py-2.5 font-medium md:table-cell">Seller</th>
              )}
              {showMoney && <th className="px-3 py-2.5 text-right font-medium md:px-4">Cost</th>}
              {showStatus && <th className="px-3 py-2.5 font-medium md:px-4">Status</th>}
              {showBadgeCol && <th className="px-3 py-2.5 font-medium md:px-4"></th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const pay = paymentStatusText(r);
              return (
                <tr
                  key={(r.id || "") + i}
                  onClick={() => open(r)}
                  className="cursor-pointer border-t border-border/60 hover:bg-primary/[0.06]"
                >
                  <td className="px-3 py-2.5 md:px-4">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate font-medium">{r.name || "—"}</span>
                      <ChangedDot car={r} />
                    </div>
                    {/* Brand, assortment and the car number are all in the next
                        column, so this line carries what is left: the series it
                        belongs to. Printed only when there is one -- an empty
                        second line used to hold a dash and push the name off
                        centre for no reason. */}
                    {modelLine(r) && (
                      <div className="truncate text-xs text-muted-foreground">{modelLine(r)}</div>
                    )}
                  </td>
                  <td className="px-3 py-2.5 md:px-4">
                    {/* The number sits beside the brand rather than wearing a
                        label of its own: "Hot Wheels · 142/250". */}
                    <div className="truncate">
                      {[r.brand, carNumberOf(r)].filter(Boolean).join(" · ") || "—"}
                    </div>
                    <div className="truncate text-xs text-muted-foreground">{r.assortment}</div>
                  </td>
                  <td className="hidden truncate px-4 py-2.5 text-muted-foreground md:table-cell">
                    {r.colour || "—"}
                  </td>
                  {showMoney && (
                    <td className="hidden truncate px-4 py-2.5 text-muted-foreground md:table-cell">
                      {r.seller || "—"}
                    </td>
                  )}
                  {showMoney && (
                    <td className="px-3 py-2.5 md:px-4">
                      <CostCell car={r} showMrp={showMrp} />
                    </td>
                  )}
                  {showStatus && (
                    <td className="px-3 py-2.5 md:px-4">
                      <StatusPill status={r.status} />
                      {pay && (
                        <div className="mt-1 truncate text-xs text-muted-foreground">{pay}</div>
                      )}
                    </td>
                  )}
                  {showBadgeCol && (
                    <td className="px-3 py-2.5 md:px-4">
                      <CarBadges car={r} primary={badgePrimary} />
                    </td>
                  )}
                </tr>
              );
            })}
            {rows.length === 0 && (
              <tr>
                <td
                  colSpan={variant === "collection" ? (showBadgeCol ? 5 : 4) : showBadgeCol ? 7 : 6}
                  className="p-8 text-center text-muted-foreground"
                >
                  No cars to show.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
