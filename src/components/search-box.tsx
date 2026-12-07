import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRouterState } from "@tanstack/react-router";
import { X, Camera, SlidersHorizontal } from "lucide-react";

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useApp } from "@/lib/store";
import { useCars } from "@/lib/cars-store";
import { useCatalog } from "@/lib/catalog-store";
import type { Diecast } from "@/lib/types";
import { useCarDrawer } from "@/components/car-details-drawer";
import { ImageSearchDialog } from "@/components/image-search-dialog";
import { useRecentSearches } from "@/lib/recent-searches";
import { SearchSuggestionsTray } from "@/components/search-suggestions-tray";

/**
 * The desktop search field. Live: every keystroke filters the page behind it,
 * with no suggestion list in the way.
 */
export function SearchBox({
  className,
  autoFocus = false,
  onEscape,
}: {
  className?: string;
  /** Focus the field as it mounts: it was opened to be typed in. */
  autoFocus?: boolean;
  /** Escape was pressed in the field. */
  onEscape?: () => void;
}) {
  const { query, setQuery } = useApp();
  const cars = useCars();
  const { open: openCar } = useCarDrawer();
  const pathname = useRouterState({ select: (r) => r.location.pathname });
  const onUsers = pathname === "/admin";
  const onCatalog = pathname === "/catalog";
  const { catalog } = useCatalog();

  const catalogCars = useMemo(() => {
    if (!onCatalog) return [];
    return catalog.map(
      (c) =>
        ({
          id: c.car_id,
          name: c.name || `${c.make} ${c.model}`.trim(),
          make: c.make,
          model: c.model,
          variant: c.variant || "",
          year: c.year || "",
          colour: c.colour || "",
          type: c.type || "",
          brand: c.brand,
          assortment: c.assortment,
          series: c.series,
          subSeries: c.sub_series,
          carNumber: c.car_number,
          size: c.size || "1:64",
          mrp: c.mrp,
          spent: c.mrp,
          imageUrl: c.image_url || undefined,
          rarity: c.rarity || "Normal",
          chase: (c.rarity || "Normal") !== "Normal",
        }) as unknown as Diecast,
    );
  }, [onCatalog, catalog]);

  const activeCars = onCatalog ? catalogCars : cars;

  const { recent, remember } = useRecentSearches();
  const [scanOpen, setScanOpen] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);

  // "/" or Ctrl/⌘+K from anywhere that is not already a text field.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = t?.closest("input, textarea, select, [contenteditable='true']");
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing)) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Dismiss suggestions tray when clicking outside
  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setAdvancedOpen(false);
        setIsFocused(false);
      }
    };
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, []);

  // An empty box used to show nothing until you typed. It still shows nothing
  // on a first visit — but once there is a history, clicking into the box is
  // exactly when you want to see it.
  const showTray =
    !onUsers && (advancedOpen || (isFocused && (query.trim().length > 0 || recent.length > 0)));

  // The tray runs from the field's left edge to the end of the row the field sits in (the avatar on
  // the top bar), so it never reaches past the bar's last button.
  useLayoutEffect(() => {
    if (!showTray) return;
    const el = containerRef.current;
    const row = el?.parentElement;
    if (!el || !row) return;
    const size = () =>
      el.style.setProperty(
        "--tray-w",
        `${row.getBoundingClientRect().right - el.getBoundingClientRect().left}px`,
      );
    size();
    // The row, not the window: the bar re-lays itself out after a resize (Add car turning into an
    // icon), and only then is the row's end where it will stay.
    const ro = new ResizeObserver(size);
    ro.observe(row);
    ro.observe(el);
    return () => ro.disconnect();
  }, [showTray]);

  return (
    <div ref={containerRef} className={cn("relative max-w-2xl flex-1", className)}>
      <Input
        ref={inputRef}
        value={query}
        onFocus={() => setIsFocused(true)}
        // What gets kept is the search you settled on, not every keystroke on
        // the way to it: pressing Enter, or leaving the field with something in
        // it. Clicking inside the tray does not blur, so choosing a suggestion
        // does not file the half-typed word behind it.
        onBlur={() => remember(query)}
        onChange={(e) => {
          setQuery(e.target.value);
          setIsFocused(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") remember(query);
          if (e.key === "Escape") {
            inputRef.current?.blur();
            setAdvancedOpen(false);
            setIsFocused(false);
            onEscape?.();
          }
        }}
        // The visible hint is the animated overlay below; a real placeholder
        // would sit on top of it.
        placeholder=""
        aria-label={onUsers ? "Search users" : "Search cars"}
        className={cn("search-glass h-11 rounded-full pl-4", query ? "pr-24" : "pr-18")}
      />
      {!query && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-y-0 left-4 flex items-center text-sm text-foreground/70"
        >
          {onUsers ? "Search users" : "Search"}
        </div>
      )}

      <div className="absolute right-1.5 top-1/2 flex -translate-y-1/2 items-center gap-0.5">
        {query && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              setQuery("");
              inputRef.current?.focus();
            }}
            className="grid size-6 cursor-pointer place-items-center rounded-full text-foreground/70 transition-colors hover:bg-muted hover:text-foreground"
          >
            <X className="size-3.5" />
          </button>
        )}
        {!onUsers && (
          <>
            <button
              type="button"
              aria-label="Advanced search filters and suggestions"
              title="Advanced search filters and suggestions"
              aria-expanded={showTray}
              // Opens the panel and keeps it open: it is not a switch. Escape or a click outside the
              // field closes it.
              onClick={() => {
                setAdvancedOpen(true);
                inputRef.current?.focus();
              }}
              className={cn(
                "grid size-8 cursor-pointer place-items-center rounded-full transition-colors active:scale-95",
                showTray
                  ? "bg-primary/15 text-primary"
                  : "text-foreground/70 hover:bg-muted hover:text-foreground",
              )}
            >
              <SlidersHorizontal className="size-4" />
            </button>
            <button
              type="button"
              aria-label="Search by image"
              title="Scan to search with VIIV Scan, or read a barcode"
              onClick={() => setScanOpen(true)}
              className="grid size-8 cursor-pointer place-items-center rounded-full text-foreground/70 transition-colors hover:bg-muted hover:text-foreground active:scale-95"
            >
              <Camera className="size-4" />
            </button>
          </>
        )}
      </div>

      <SearchSuggestionsTray
        open={showTray}
        query={query}
        cars={activeCars}
        onClose={() => {
          setAdvancedOpen(false);
          setIsFocused(false);
        }}
        onSelectQuery={(q) => {
          setQuery(q);
          inputRef.current?.focus();
        }}
        onSelectCar={(car) => {
          if (onCatalog) {
            setQuery(car.name || `${car.make} ${car.model}`);
          } else {
            openCar(car);
          }
          setAdvancedOpen(false);
          setIsFocused(false);
        }}
      />
      <ImageSearchDialog open={scanOpen} onOpenChange={setScanOpen} />
    </div>
  );
}
