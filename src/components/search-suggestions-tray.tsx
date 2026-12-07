import { useMemo } from "react";
import { Sparkles } from "lucide-react";
import type { Diecast } from "@/lib/types";
import { filterRows, groupedSuggestions, parseQuery } from "@/lib/search";
import { carSubLine } from "@/lib/car-subline";
import { inrFull } from "@/lib/format";
import { cn } from "@/lib/utils";
import { RecentSearches } from "@/components/recent-searches";
import { CarThumb } from "@/components/car-thumb";
import { useCars } from "@/lib/cars-store";
import { rarityOf } from "@/lib/rarity";
import { isIso } from "@/lib/status";

const SEARCH_TIPS: [string, string][] = [
  ["make = toyota", "to search one field"],
  ["fav · chase · th · sth", "for marks"],
  ["+", "for “or” (red+yellow)"],
  [",", "to add another filter"],
  ["> / <", "for cost & year"],
];

const QUICK_MARKS = [
  { label: "Favourites", query: "fav", has: (c: Diecast) => Boolean(c.favourite) },
  { label: "Chase", query: "chase", has: (c: Diecast) => rarityOf(c) === "Chase" },
  { label: "Treasure Hunt (TH)", query: "th", has: (c: Diecast) => rarityOf(c) === "TH" },
  { label: "Super TH (STH)", query: "sth", has: (c: Diecast) => rarityOf(c) === "STH" },
];

/** How many makes and brands the shortcuts show. */
const TOP = 8;

/**
 * The shortcuts under an empty search come from your own collection, not from a fixed list: a mark
 * only if you own one, and the makes and brands you own the most of.
 */
function useCollectionShortcuts() {
  const mine = useCars();
  return useMemo(() => {
    const owned = mine.filter((c) => !isIso(c.status));
    const marks = QUICK_MARKS.map((m) => ({ ...m, n: owned.filter(m.has).length })).filter(
      (m) => m.n > 0,
    );
    const counts = new Map<string, { label: string; n: number }>();
    const add = (name: string | undefined, seen: Set<string>) => {
      const label = (name || "").trim();
      const k = label.toLowerCase();
      if (!k || k === "na" || k === "-" || seen.has(k)) return;
      seen.add(k);
      const at = counts.get(k);
      if (at) at.n += 1;
      else counts.set(k, { label, n: 1 });
    };
    // One car counts once for a name, whether the name is its make or its brand.
    for (const c of owned) {
      const seen = new Set<string>();
      add(c.make, seen);
      add(c.brand, seen);
    }
    const top = [...counts.values()].sort((a, b) => b.n - a.n).slice(0, TOP);
    return { marks, top };
  }, [mine]);
}

export function SearchSuggestionsTray({
  open,
  query,
  cars,
  onClose,
  onSelectQuery,
  onSelectCar,
  className,
}: {
  open: boolean;
  query: string;
  cars: Diecast[];
  onClose: () => void;
  onSelectQuery: (q: string) => void;
  onSelectCar: (car: Diecast) => void;
  className?: string;
}) {
  const trimmed = query.trim();
  const { marks, top } = useCollectionShortcuts();

  const groups = useMemo(() => (open ? groupedSuggestions(query, cars) : []), [open, query, cars]);
  const matches = useMemo(
    () => (open && trimmed.length >= 1 ? filterRows(cars, query) : []),
    [open, trimmed, query, cars],
  );
  const showCost = useMemo(() => parseQuery(query).some((g) => g.field === "spent"), [query]);

  if (!open) return null;

  return (
    <div
      role="listbox"
      aria-label="Search suggestions"
      className={cn(
        // The same glass pane as the bell's and What's new's popovers. It hangs from the field's left
        // edge and ends where the field's row ends (the avatar), so it never runs past the bar.
        "card-elevated glass-pane absolute left-0 top-full z-50 mt-2 max-h-[min(500px,70vh)] w-[var(--tray-w,28rem)] overflow-y-auto overscroll-contain !rounded-3xl p-4 animate-in fade-in slide-in-from-top-1 duration-150 scrollbar-thin",
        className,
      )}
      onMouseDown={(e) => {
        // Prevent input blur when clicking inside the tray
        e.preventDefault();
      }}
    >
      <div className="space-y-4">
        {/* Matching cars */}
        {matches.length > 0 && (
          <section>
            <div className="mb-1.5 flex items-baseline justify-between px-1">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Matching Cars ({matches.length.toLocaleString()})
              </span>
              <button
                type="button"
                onClick={onClose}
                className="text-xs font-medium text-primary hover:underline"
              >
                View all in list
              </button>
            </div>
            {/* Laid out like an order's cars on My Orders: photo, name and line, a hairline that starts
                where the text starts and runs to the pane's edge, and a hover that fills the row edge to
                edge. No frame round the list, and none round each car. */}
            <ul className="-mx-4">
              {matches.slice(0, 5).map((car) => (
                <li
                  key={car.id}
                  className="relative after:pointer-events-none after:absolute after:bottom-0 after:left-[4.75rem] after:right-0 after:h-px after:bg-border/60 last:after:hidden"
                >
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onSelectCar(car);
                    }}
                    className="group relative flex w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-primary/[0.05]"
                  >
                    <CarThumb car={car} className="size-12 shrink-0 rounded-lg" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold group-hover:text-primary">
                        {car.name || `${car.make} ${car.model}`.trim() || "Unnamed car"}
                      </span>
                      <span className="mt-0.5 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                        <span className="min-w-0 truncate">{carSubLine(car) || "—"}</span>
                        {showCost && car.spent ? (
                          <span className="shrink-0 font-medium tabular-nums text-foreground">
                            {inrFull(car.spent)}
                          </span>
                        ) : null}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Dynamic Groups from groupedSuggestions */}
        {groups.map((g) => (
          <section key={g.title}>
            <h3 className="mb-1.5 px-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              {g.title}
            </h3>
            <div className="flex flex-wrap gap-1.5">
              {g.items.map((it) => (
                <button
                  key={it.value}
                  type="button"
                  onClick={() => {
                    onSelectQuery(it.query);
                  }}
                  className="glass-btn inline-flex h-8 max-w-full items-center gap-1.5 rounded-full px-3 text-xs font-medium text-foreground transition-colors hover:!bg-primary/15 active:scale-95"
                >
                  <span className="truncate">{it.value}</span>
                  <span className="text-xs tabular-nums text-muted-foreground">{it.count}</span>
                </button>
              ))}
            </div>
          </section>
        ))}

        {/* Quick filters when query is empty or short */}
        {!trimmed && (
          <div className="space-y-3">
            <RecentSearches onPick={onSelectQuery} />

            {marks.length > 0 && (
              <section>
                <div className="mb-1.5 flex items-center gap-1 px-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  <Sparkles className="size-3 text-primary" />
                  <span>Quick Filters</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {marks.map((m) => (
                    <button
                      key={m.query}
                      type="button"
                      onClick={() => onSelectQuery(m.query)}
                      className="glass-btn inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-foreground transition-colors hover:!bg-primary/15 active:scale-95"
                    >
                      <span>{m.label}</span>
                      <span className="tabular-nums text-muted-foreground">{m.n}</span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {top.length > 0 && (
              <section>
                <h3 className="mb-1.5 px-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Your Top Makes & Brands
                </h3>
                <div className="flex flex-wrap gap-1.5">
                  {top.map((t) => (
                    <button
                      key={t.label}
                      type="button"
                      onClick={() => onSelectQuery(t.label)}
                      className="glass-btn inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-foreground transition-colors hover:!bg-primary/15 active:scale-95"
                    >
                      <span>{t.label}</span>
                      <span className="tabular-nums text-muted-foreground">{t.n}</span>
                    </button>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        {/* Empty matching notice */}
        {trimmed && matches.length === 0 && groups.length === 0 && (
          <p className="px-1 py-3 text-center text-xs text-muted-foreground">
            No cars or categories match “{trimmed}”.
          </p>
        )}

        {/* Search Syntax & Tips */}
        <div className="border-t border-white/10 px-1 pt-3">
          <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Search Syntax Tips
          </div>
          <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {SEARCH_TIPS.map(([code, text]) => (
              <li key={code}>
                <b className="font-semibold text-foreground">{code}</b> {text}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
