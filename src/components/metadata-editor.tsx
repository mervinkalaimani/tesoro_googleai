/**
 * Everything the catalogue is described with, in one place.
 *
 * It was three rows in Advanced — Assortments, Catalogue Entries, Brand logos —
 * and the vocabulary those entries actually use, the brands and makes and
 * models and colours, could not be edited at all: a spelling lived on the cars
 * and nowhere else, so a typo was permanent. They are tabs of one editor now,
 * because they are all the same job.
 *
 * A rename rewrites every catalogue entry and every car that used the old
 * spelling, which is also how two spellings become one.
 */
import { useMemo, useState } from "react";
import {
  ArrowDownAZ,
  ArrowDownWideNarrow,
  Check,
  Loader2,
  Pencil,
  Plus,
  Search,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SegmentControl } from "@/components/segment-control";
import { AdminImageRefresh } from "@/components/admin-image-refresh";
import { AssortmentManager } from "@/components/assortment-manager";
import { BrandLogoManager } from "@/components/brand-logo-manager";
import { CataloguePhotos } from "@/components/catalogue-photos";
import { useCatalog } from "@/lib/catalog-store";
import {
  byNameSort,
  META_LABEL,
  metaValues,
  renameMetaValue,
  type MetaField,
  type NameSort,
} from "@/lib/metadata-fields";

type Tab = MetaField | "assortments" | "entries" | "photos";

const TABS: { value: Tab; label: string }[] = [
  { value: "brand", label: "Brands" },
  { value: "make", label: "Makes" },
  { value: "model", label: "Models" },
  { value: "colour", label: "Colours" },
  { value: "assortments", label: "Assortments" },
  { value: "entries", label: "Entries" },
  { value: "photos", label: "Photos" },
];

const isMetaField = (t: Tab): t is MetaField =>
  t !== "assortments" && t !== "entries" && t !== "photos";

/** One field's spellings, with a rename each. */
function ValueList({ field, q, sort }: { field: MetaField; q: string; sort: NameSort }) {
  const { catalog, refreshCatalog } = useCatalog();
  const [editing, setEditing] = useState<{ key: string; value: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const values = useMemo(() => metaValues(catalog, field), [catalog, field]);
  const shown = useMemo(() => {
    const want = q.trim().toLowerCase();
    const hits = want ? values.filter((v) => v.label.toLowerCase().includes(want)) : values;
    return hits.map((v) => ({ ...v, n: v.count })).sort(byNameSort(sort));
  }, [values, q, sort]);

  const save = async (key: string, from: string) => {
    const to = (editing?.value || "").trim();
    if (!to || to === from) {
      setEditing(null);
      return;
    }
    setBusy(key);
    const res = await renameMetaValue(field, from, to);
    setBusy(null);
    if ("error" in res) {
      toast.error(res.error);
      return;
    }
    setEditing(null);
    toast.success(`${from} → ${to} · ${res.moved} row${res.moved === 1 ? "" : "s"} rewritten`);
    // The catalogue in memory still says the old thing until it is re-read.
    await refreshCatalog();
  };

  return (
    <div className="space-y-1.5">
      <div className="card-elevated overflow-hidden">
        <ul className="max-h-[calc(100svh-21.5rem)] min-h-56 sm:max-h-[calc(100svh-18rem)] divide-y divide-border/60 overflow-y-auto">
          {shown.map((v) => {
            const open = editing?.key === v.key;
            const working = busy === v.key;
            return (
              <li key={v.key} className="flex items-center gap-3 px-4 py-2.5">
                {open ? (
                  <>
                    <Input
                      autoFocus
                      value={editing.value}
                      onChange={(e) => setEditing({ key: v.key, value: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void save(v.key, v.label);
                        if (e.key === "Escape") setEditing(null);
                      }}
                      className="h-8 text-sm"
                    />
                    <Button
                      size="icon"
                      variant="ghost"
                      className="size-8 text-emerald-600"
                      onClick={() => void save(v.key, v.label)}
                    >
                      <Check className="size-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="size-8 text-muted-foreground"
                      onClick={() => setEditing(null)}
                    >
                      <X className="size-4" />
                    </Button>
                  </>
                ) : (
                  <>
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">{v.label}</span>
                    <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                      {v.count}
                    </span>
                    {working ? (
                      <Loader2 className="size-4 animate-spin text-muted-foreground" />
                    ) : (
                      <Button
                        size="icon"
                        variant="ghost"
                        className="size-8 text-muted-foreground"
                        title={`Rename ${v.label}`}
                        onClick={() => setEditing({ key: v.key, value: v.label })}
                      >
                        <Pencil className="size-3.5" />
                      </Button>
                    )}
                  </>
                )}
              </li>
            );
          })}
          {shown.length === 0 && (
            <li className="p-6 text-center text-sm text-muted-foreground">Nothing matches.</li>
          )}
        </ul>
      </div>
      <p className="px-1 pt-1 text-xs text-muted-foreground">
        <span className="tabular-nums">
          {shown.length}/{values.length}
        </span>{" "}
        · Renaming rewrites every catalogue entry and every car that used the old spelling — which
        is also how two spellings become one.
      </p>
    </div>
  );
}

export function MetadataEditor() {
  const [tab, setTab] = useState<Tab>("brand");
  const [q, setQ] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [sort, setSort] = useState<NameSort>("count");
  const searchable = isMetaField(tab) || tab === "assortments";
  const tabControl = (
    <SegmentControl<Tab>
      value={tab}
      onChange={(t) => {
        setTab(t);
        setQ("");
        setAddOpen(false);
      }}
      className="h-9 w-auto"
      options={TABS}
    />
  );

  return (
    <div className="space-y-4">
      {/* The Entries page has its own search and filter, so it takes the field
          picker into its row, after them. */}
      {tab === "entries" ? (
        <CataloguePhotos trailing={tabControl} />
      ) : (
        <>
          {/* The search sits with the field picker, to its left, on the lists it
          searches. */}
          <div className="flex items-center gap-2">
            {searchable && (
              <label className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-full border border-border bg-muted/40 px-3">
                <Search className="size-3.5 shrink-0 text-muted-foreground" />
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder={`Search ${(isMetaField(tab)
                    ? META_LABEL[tab]
                    : "assortments"
                  ).toLowerCase()}…`}
                  className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
                />
              </label>
            )}
            {isMetaField(tab) && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                title={sort === "name" ? "Sorted A to Z" : "Sorted by most castings"}
                onClick={() => setSort((s) => (s === "name" ? "count" : "name"))}
                className="h-9 shrink-0 gap-1.5 rounded-full"
              >
                {sort === "name" ? (
                  <ArrowDownAZ className="size-3.5" />
                ) : (
                  <ArrowDownWideNarrow className="size-3.5" />
                )}
                {sort === "name" ? "Name" : "Castings"}
              </Button>
            )}
            {tab === "assortments" && (
              <Button
                type="button"
                size="icon"
                aria-label="Add an assortment"
                title="Add an assortment"
                onClick={() => setAddOpen((v) => !v)}
                className="size-9 shrink-0 rounded-full"
              >
                <Plus className={`size-4 transition-transform ${addOpen ? "rotate-45" : ""}`} />
              </Button>
            )}
            {tabControl}
          </div>

          {/* Brands and makes have a logo as well as a spelling. */}
          {(tab === "brand" || tab === "make") && (
            <BrandLogoManager key={tab} q={q} kind={tab} sort={sort} />
          )}
          {isMetaField(tab) && tab !== "brand" && tab !== "make" && (
            <ValueList key={tab} field={tab} q={q} sort={sort} />
          )}
          {tab === "assortments" && (
            <AssortmentManager q={q} addOpen={addOpen} onAdded={() => setAddOpen(false)} />
          )}
          {/* Finding photographs for castings is work on the catalogue, not on
          anybody’s account. It sat at the bottom of the Users screen because
          that was the only admin page there was. */}
          {tab === "photos" && <AdminImageRefresh />}
        </>
      )}
    </div>
  );
}
