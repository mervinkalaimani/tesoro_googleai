import { useMemo, useState, type ReactNode } from "react";
import { Check, Copy, Loader2, Pencil, Search, TriangleAlert } from "lucide-react";
import { MorphIcon } from "@/components/motion";
import { toast } from "sonner";

import { useCatalog } from "@/lib/catalog-store";
import { catalogCarToDiecast, type CatalogCar } from "@/lib/catalog";
import { carSubLine } from "@/lib/car-subline";
import { parseQuery, matchesQuery } from "@/lib/search";
import { CarThumb } from "@/components/car-thumb";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { SegmentControl } from "@/components/segment-control";
import { CatalogFormDialog } from "@/components/catalog-form-dialog";
import { cn } from "@/lib/utils";

/** How many rows are drawn at once; the rest arrive on Show more. */
const PAGE = 40;

type Filter = "missing" | "all" | "shared";

const FILTERS: { value: Filter; label: string }[] = [
  { value: "missing", label: "No photo" },
  { value: "shared", label: "Shared" },
  { value: "all", label: "All" },
];

const clean = (v: string | null | undefined) => (v || "").trim();

/**
 * The casting as a line of plain text, for pasting into an image search.
 *
 * Name, colour, brand, car number, assortment, series, sub-series, in that
 * order and separated by spaces. Colour sits straight after the name because
 * that is how the listing you are hunting for is titled — "Skyline GT-R R34
 * Bayside Blue", not "Skyline GT-R R34 … Bayside Blue" with four fields in
 * between.
 */
function searchWords(c: CatalogCar): string {
  return [
    c.name || `${c.make} ${c.model}`.trim(),
    c.colour,
    c.brand,
    c.car_number,
    c.assortment,
    c.series,
    c.sub_series,
  ]
    .map((v) => clean(v))
    .filter(Boolean)
    .join(" ");
}

/**
 * Every casting with a box for its photo, so a hundred of them can be filled
 * in during one sitting.
 *
 * This exists because catalogue photos have been wrong in bulk twice: once
 * from a shared image_url that put one Mini GT shot on 63 castings, and once
 * from /api/sync-images writing a photo to every row sharing a make and a
 * model. Both are fixed, but a list of empty entries is left behind and there
 * was no way to work through it except opening each casting's edit dialog in
 * turn.
 *
 * Nothing is bulk-applied. Each row saves on its own the moment you leave the
 * box, because a mistake should cost one casting rather than a screenful.
 */
export function CataloguePhotos({ trailing }: { trailing?: ReactNode } = {}) {
  const { catalog, updateCatalogCar } = useCatalog();
  /** The entry whose full details are open, if any. */
  const [editing, setEditing] = useState<CatalogCar | null>(null);
  const [filter, setFilter] = useState<Filter>("missing");
  const [q, setQ] = useState("");
  const [visible, setVisible] = useState(PAGE);
  /** What is typed but not yet saved, keyed by car_id. */
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [saved, setSaved] = useState<Record<string, boolean>>({});
  const [copied, setCopied] = useState<Record<string, boolean>>({});

  const copy = async (c: CatalogCar) => {
    const text = searchWords(c);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Clipboard access is refused outside a secure context and in some
      // embedded browsers; the words are short enough to read off the toast.
      toast.error("Could not copy", { description: text });
      return;
    }
    setCopied((s) => ({ ...s, [c.car_id]: true }));
    window.setTimeout(() => setCopied((s) => ({ ...s, [c.car_id]: false })), 1400);
  };

  /**
   * Photos used by more than one casting. Two entries wearing one picture is
   * the fault this page exists to clear, so they get their own filter and a
   * mark on the row.
   */
  const sharedPhotos = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of catalog) {
      const u = clean(c.image_url);
      if (u) counts.set(u, (counts.get(u) ?? 0) + 1);
    }
    return new Set([...counts.entries()].filter(([, n]) => n > 1).map(([u]) => u));
  }, [catalog]);

  /**
   * The same parser the main search box uses, so "brand: mini gt, colour: red"
   * means here what it means everywhere else. Free text still works on its own.
   */
  const groups = useMemo(() => parseQuery(q), [q]);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const out = catalog.filter((c) => {
      const url = clean(c.image_url);
      if (filter === "missing" && url) return false;
      if (filter === "shared" && !sharedPhotos.has(url)) return false;
      if (!groups.length) return true;
      // The catalogue id is not one of the fields the shared search knows, and
      // it is the one thing you would paste in here, so it is matched beside it.
      if (needle && c.car_id.toLowerCase().includes(needle)) return true;
      return matchesQuery(catalogCarToDiecast(c), groups);
    });
    // Alphabetical by what you would search for, so the list is stable while
    // you work down it and a saved row does not jump.
    return out.sort((a, b) =>
      `${a.brand} ${a.make} ${a.model}`.localeCompare(
        `${b.brand} ${b.make} ${b.model}`,
        undefined,
        {
          numeric: true,
          sensitivity: "base",
        },
      ),
    );
  }, [catalog, filter, q, groups, sharedPhotos]);

  const missingCount = useMemo(() => catalog.filter((c) => !clean(c.image_url)).length, [catalog]);

  const save = async (c: CatalogCar) => {
    const next = clean(drafts[c.car_id]);
    if (next === clean(c.image_url)) return;
    setBusy((b) => ({ ...b, [c.car_id]: true }));
    const ok = await updateCatalogCar({ ...c, image_url: next || undefined });
    setBusy((b) => ({ ...b, [c.car_id]: false }));
    if (!ok) {
      toast.error("Could not save that photo");
      return;
    }
    setSaved((s) => ({ ...s, [c.car_id]: true }));
    setDrafts((d) => {
      const { [c.car_id]: _drop, ...rest } = d;
      return rest;
    });
    window.setTimeout(() => setSaved((s) => ({ ...s, [c.car_id]: false })), 1600);
  };

  const shown = rows.slice(0, visible);

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setVisible(PAGE);
            }}
            placeholder="Search, or brand: mini gt, colour: red"
            className="pl-9"
            aria-label="Search castings"
          />
        </div>
        <SegmentControl
          value={filter}
          onChange={(v) => {
            setFilter(v);
            setVisible(PAGE);
          }}
          options={FILTERS}
          className="h-9 text-sm"
        />
        {trailing}
      </div>

      <div className="card-elevated divide-y divide-border/60 overflow-hidden">
        {shown.map((c) => {
          const url = clean(c.image_url);
          const draft = drafts[c.car_id];
          const value = draft === undefined ? url : draft;
          const isShared = Boolean(url) && sharedPhotos.has(url);
          return (
            <div key={c.car_id} className="flex items-start gap-3 p-3">
              {/* The preview reads the typed value, not the saved one, so a
                  bad link shows itself before it is committed. */}
              <div className="relative size-16 shrink-0 overflow-hidden rounded-lg border border-border/60 bg-muted/30">
                <CarThumb
                  car={{ ...catalogCarToDiecast(c), imageUrl: value || undefined }}
                  className="size-full"
                />
              </div>

              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-sm font-medium text-foreground">
                      {c.name || `${c.make} ${c.model}`.trim()}
                    </span>
                    {/* Colour rides beside the name rather than in the sub-line,
                        because it is what tells two otherwise identical castings
                        apart — and picking the right photo is the whole job
                        here. A casting with none says so, since that is a gap
                        worth noticing while you are already looking. */}
                    <span
                      className={cn(
                        "shrink-0 rounded-full border px-1.5 py-0.5 text-xs font-semibold",
                        clean(c.colour)
                          ? "border-border bg-muted/50 text-foreground"
                          : "border-dashed border-border/70 text-muted-foreground/70",
                      )}
                    >
                      {clean(c.colour) || "no colour"}
                    </span>
                    {isShared && (
                      <span
                        title="Another casting uses this same photo"
                        className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-500/15 px-1.5 py-0.5 text-xs font-semibold text-amber-500"
                      >
                        <TriangleAlert className="size-2.5" />
                        shared
                      </span>
                    )}
                  </div>
                  <p className="truncate text-xs text-muted-foreground">
                    {carSubLine(catalogCarToDiecast(c))}
                  </p>
                  <p className="truncate font-mono text-xs text-muted-foreground/70">{c.car_id}</p>
                </div>

                <div className="flex items-center gap-2">
                  {/* The casting in words, ready to paste into an image search.
                      Name, brand, number, assortment, series, sub-series —
                      what a listing's own title is written from, which is what
                      makes it findable. */}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 shrink-0 gap-1.5 px-2"
                    title={searchWords(c)}
                    onClick={() => void copy(c)}
                  >
                    <MorphIcon
                      on={Boolean(copied[c.car_id])}
                      off={<Copy className="size-3.5" />}
                      onIcon={<Check className="size-3.5 text-emerald-500" />}
                    />
                    <span className="sr-only">Copy search words for {c.name || c.car_id}</span>
                  </Button>
                  {/* Everything else about the casting. The box beside it
                      is the fast path for the one field this page exists for;
                      this is the rest of them, in the dialog that already
                      knows how to save a catalogue entry. */}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 shrink-0 gap-1.5 px-2"
                    title={`Edit every detail of ${c.name || c.car_id}`}
                    onClick={() => setEditing(c)}
                  >
                    <Pencil className="size-3.5" />
                    <span className="sr-only">Edit {c.name || c.car_id}</span>
                  </Button>
                  <Input
                    value={value}
                    onChange={(e) => setDrafts((d) => ({ ...d, [c.car_id]: e.target.value }))}
                    onBlur={() => void save(c)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") e.currentTarget.blur();
                    }}
                    placeholder="https://…"
                    aria-label={`Photo link for ${c.name || c.car_id}`}
                    className={cn(
                      "h-8 font-mono text-xs",
                      draft !== undefined && draft !== url && "border-primary/60",
                    )}
                  />
                  <span className="w-4 shrink-0">
                    {busy[c.car_id] ? (
                      <Loader2 className="size-4 animate-spin text-muted-foreground" />
                    ) : saved[c.car_id] ? (
                      <Check className="size-4 text-emerald-500" />
                    ) : null}
                  </span>
                </div>
              </div>
            </div>
          );
        })}

        {shown.length === 0 && (
          <p className="p-6 text-center text-sm text-muted-foreground">
            Nothing here — try another filter.
          </p>
        )}
      </div>

      {/* The counts and what to do, under the list the way a footnote sits
          under a grouped list in iOS Settings. */}
      <p className="px-1 text-xs text-muted-foreground">
        {rows.length.toLocaleString()} shown · {missingCount.toLocaleString()} of{" "}
        {catalog.length.toLocaleString()} castings have no photo. Paste a link and it saves when you
        leave the box — the preview on the left is what everyone will see.
      </p>

      {visible < rows.length && (
        <Button variant="outline" className="w-full" onClick={() => setVisible((v) => v + PAGE)}>
          Show {Math.min(PAGE, rows.length - visible)} more
        </Button>
      )}

      {/* Saving here overwrites the shared entry and propagates to every car
          filed under it, which is what an admin opening this page is for. */}
      <CatalogFormDialog
        open={editing !== null}
        entry={editing}
        catalog={catalog}
        onClose={() => setEditing(null)}
        onSave={async (car) => {
          const ok = await updateCatalogCar(car);
          if (ok) setEditing(null);
          return ok;
        }}
      />
    </div>
  );
}
