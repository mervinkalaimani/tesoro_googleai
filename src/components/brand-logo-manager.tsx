/**
 * The Brands (Hot Wheels, Mini GT) or Makes (Ford, Toyota) tab: every spelling
 * the catalogue uses, commonest first, each with a rename and a logo.
 *
 * The names are not a list somebody keeps — they are whatever the catalogue
 * spells — so a rename rewrites every entry and car that used the old one,
 * which is also how two spellings become one; the logo goes with it. A logo
 * uploaded ahead of its first casting is listed too. Whatever is uploaded is
 * stored as a 200×72 transparent WebP.
 */
import { useMemo, useRef, useState } from "react";
import {
  Check,
  ClipboardPaste,
  Globe,
  Link2,
  Loader2,
  Pencil,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useCatalog } from "@/lib/catalog-store";
import { WebImageSearchDialog } from "@/components/web-image-search-dialog";
import { BRAND_LOGO_ACCEPT, uploadBrandLogo, uploadLogoFromUrl } from "@/lib/car-photos";
import {
  brandKey,
  clearBrandLogo,
  clearMakeLogo,
  logoMap,
  setBrandLogo,
  setMakeLogo,
  useBrandLogos,
  useMakeLogos,
} from "@/lib/brand-logos";
import { byNameSort, metaValues, renameMetaValue, type NameSort } from "@/lib/metadata-fields";
import { readClipboardImage } from "@/lib/paste-image";

export function BrandLogoManager({
  q = "",
  kind = "brand",
  sort = "count",
}: {
  q?: string;
  kind?: "brand" | "make";
  sort?: NameSort;
}) {
  const { catalog, refreshCatalog } = useCatalog();
  const brandRows = useBrandLogos();
  const makeRows = useMakeLogos();
  const isMake = kind === "make";
  const rows = isMake ? makeRows : brandRows;
  const setLogo = isMake ? setMakeLogo : setBrandLogo;
  const clearLogo = isMake ? clearMakeLogo : clearBrandLogo;
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ key: string; value: string } | null>(null);
  // The row a web search is finding a logo for.
  const [finding, setFinding] = useState<{ key: string; label: string } | null>(null);
  // A logo somebody else is already hosting. One row at a time, the way the
  // assortment list renames: 52 inputs to hold one URL is 51 too many.
  const [linking, setLinking] = useState<{ key: string; url: string } | null>(null);
  // One input, pointed at whichever brand was clicked: 52 hidden file inputs is
  // 52 elements to hold one value.
  const picker = useRef<HTMLInputElement>(null);
  const target = useRef<string>("");

  const logos = useMemo(() => logoMap(rows), [rows]);

  const brands = useMemo(() => {
    const list = metaValues(catalog, kind).map((v) => ({
      key: brandKey(v.label),
      label: v.label,
      n: v.count,
    }));
    const have = new Set(list.map((b) => b.key));
    for (const r of rows) {
      const k = "brand" in r ? r.brand : r.make;
      if (!have.has(k)) list.push({ key: k, label: r.label || k, n: 0 });
    }
    return list.sort(byNameSort(sort));
  }, [catalog, rows, kind, sort]);

  const want = q.trim().toLowerCase();
  const shownBrands = want ? brands.filter((b) => b.label.toLowerCase().includes(want)) : brands;

  const pick = (key: string) => {
    target.current = key;
    picker.current?.click();
  };

  const onFile = async (file: File | undefined, forKey = target.current) => {
    const key = forKey;
    if (!file || !key) return;
    const label = brands.find((b) => b.key === key)?.label ?? key;

    setBusy(key);
    const up = await uploadBrandLogo(file, kind);
    if ("error" in up) {
      setBusy(null);
      toast.error(up.error);
      return;
    }
    const err = await setLogo(label, up.url);
    setBusy(null);
    if (err) toast.error(err);
    else toast.success(`${label} has a logo`);
  };

  // A logo is usually already copied off the brand's own page. There are 52
  // rows and a bare Ctrl+V could not say which one it meant, so this is a
  // button on the row rather than a listener on the window.
  const pasteFor = async (key: string) => {
    const res = await readClipboardImage();
    if ("error" in res) {
      toast.error(res.error);
      return;
    }
    await onFile(res.file, key);
  };

  const saveLink = async (key: string, label: string) => {
    const url = (linking?.url || "").trim();
    if (!url) return;
    if (!/^https?:\/\//i.test(url)) {
      toast.error("That needs to be a http or https link.");
      return;
    }
    if (await fromWeb(key, label, url)) setLinking(null);
  };

  /** A logo from the web — a search result or a link — kept as our own 200×72 WebP. */
  const fromWeb = async (key: string, label: string, url: string): Promise<boolean> => {
    setBusy(key);
    const up = await uploadLogoFromUrl(url, kind);
    const err = "error" in up ? up.error : await setLogo(label, up.url);
    setBusy(null);
    if (err) {
      toast.error(err);
      return false;
    }
    toast.success(`${label} has a logo`);
    return true;
  };

  const rename = async (key: string, from: string) => {
    const to = (editing?.value || "").trim();
    if (!to || to === from) {
      setEditing(null);
      return;
    }
    setBusy(key);
    const res = await renameMetaValue(kind, from, to);
    if ("error" in res) {
      setBusy(null);
      toast.error(res.error);
      return;
    }
    // The logo follows the name, unless the new name already has its own.
    const src = logos.get(key);
    if (src && brandKey(to) !== key) {
      if (!logos.has(brandKey(to))) await setLogo(to, src);
      await clearLogo(from);
    }
    setBusy(null);
    setEditing(null);
    toast.success(`${from} → ${to} · ${res.moved} row${res.moved === 1 ? "" : "s"} rewritten`);
    // The catalogue in memory still says the old thing until it is re-read.
    await refreshCatalog();
  };

  const remove = async (key: string, label: string) => {
    setBusy(key);
    const err = await clearLogo(label);
    setBusy(null);
    if (err) toast.error(err);
    else toast.success(`${label}'s logo removed`);
  };

  return (
    <div className="space-y-1.5">
      <div className="card-elevated overflow-hidden">
        <input
          ref={picker}
          type="file"
          accept={BRAND_LOGO_ACCEPT}
          className="hidden"
          onChange={(e) => {
            void onFile(e.target.files?.[0]);
            // Cleared, so choosing the same file twice still fires a change.
            e.target.value = "";
          }}
        />
        <WebImageSearchDialog
          open={!!finding}
          onOpenChange={(v) => !v && setFinding(null)}
          initialQuery={finding ? `${finding.label} logo png` : ""}
          title={finding ? `Find ${finding.label}'s logo` : "Find a logo"}
          description="Tap a logo to use it. It is saved as a 200×72 WebP, transparent where the picture is."
          onPick={(url) => {
            const at = finding;
            if (at) void fromWeb(at.key, at.label, url);
          }}
        />

        <ul className="max-h-[calc(100svh-21.5rem)] min-h-56 divide-y divide-border/60 overflow-y-auto sm:max-h-[calc(100svh-18rem)]">
          {shownBrands.map((b) => {
            const src = logos.get(b.key);
            const working = busy === b.key;
            const open = linking?.key === b.key;
            // What the frame shows while a link is being typed: the thing being
            // pasted, not the thing it is about to replace. A URL is not a
            // picture until something draws it, and finding that out after
            // saving is the wrong order.
            const typed = open ? (linking?.url ?? "").trim() : "";
            const preview = typed || src;
            return (
              <li key={b.key} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
                {/* Light chip behind a logo: most are black and vanish on the dark theme. */}
                <span
                  className={`grid h-9 w-16 shrink-0 place-items-center rounded-md ${preview ? "bg-white/90" : "bg-muted/40"}`}
                >
                  {preview ? (
                    <img
                      key={preview}
                      src={preview}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      className="max-h-7 max-w-14 object-contain"
                      onError={(e) => {
                        e.currentTarget.style.visibility = "hidden";
                      }}
                      onLoad={(e) => {
                        e.currentTarget.style.visibility = "visible";
                      }}
                    />
                  ) : (
                    <span className="text-xs uppercase text-muted-foreground">none</span>
                  )}
                </span>
                {editing?.key === b.key ? (
                  <span className="flex min-w-0 flex-1 items-center gap-1">
                    <Input
                      autoFocus
                      value={editing.value}
                      onChange={(e) => setEditing({ key: b.key, value: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void rename(b.key, b.label);
                        if (e.key === "Escape") setEditing(null);
                      }}
                      className="h-8 text-sm"
                    />
                    <Button
                      size="icon"
                      variant="ghost"
                      className="size-8 text-emerald-600"
                      title="Rename"
                      onClick={() => void rename(b.key, b.label)}
                    >
                      <Check className="size-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="size-8 text-muted-foreground"
                      title="Cancel"
                      onClick={() => setEditing(null)}
                    >
                      <X className="size-4" />
                    </Button>
                  </span>
                ) : (
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{b.label}</span>
                    <span className="text-xs text-muted-foreground">
                      {b.n} {b.n === 1 ? "casting" : "castings"}
                    </span>
                  </span>
                )}
                {working ? (
                  <Loader2 className="size-4 animate-spin text-muted-foreground" />
                ) : (
                  <>
                    {/* A name with no casting has nothing in the catalogue to rename. */}
                    {b.n > 0 && editing?.key !== b.key && (
                      <Button
                        size="icon"
                        variant="ghost"
                        className="size-8 text-muted-foreground"
                        title={`Rename ${b.label}`}
                        onClick={() => setEditing({ key: b.key, value: b.label })}
                      >
                        <Pencil className="size-3.5" />
                      </Button>
                    )}
                    <Button
                      size="icon"
                      variant="ghost"
                      className="size-8 text-muted-foreground"
                      title={`Find ${b.label}'s logo on the web`}
                      onClick={() => setFinding({ key: b.key, label: b.label })}
                    >
                      <Globe className="size-3.5" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="size-8 text-muted-foreground"
                      title={`Paste a link to ${b.label}'s logo`}
                      onClick={() =>
                        setLinking((at) => (at?.key === b.key ? null : { key: b.key, url: "" }))
                      }
                    >
                      <Link2 className="size-3.5" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="size-8 text-muted-foreground"
                      title={`Paste a copied image as ${b.label}'s logo`}
                      onClick={() => void pasteFor(b.key)}
                    >
                      <ClipboardPaste className="size-3.5" />
                    </Button>
                    {src && (
                      <Button
                        size="icon"
                        variant="ghost"
                        className="size-8 text-muted-foreground hover:text-destructive"
                        title={`Remove ${b.label}'s logo`}
                        onClick={() => void remove(b.key, b.label)}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      className="gap-1.5"
                      onClick={() => pick(b.key)}
                    >
                      <Upload className="size-3.5" />
                      {src ? "Replace" : "Upload"}
                    </Button>
                  </>
                )}
                {open && (
                  <span className="flex w-full items-center gap-2 pl-[4.75rem] pt-2 sm:w-auto sm:flex-1">
                    <Input
                      autoFocus
                      value={linking?.url ?? ""}
                      placeholder="https://…/logo.svg"
                      onChange={(e) => setLinking({ key: b.key, url: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void saveLink(b.key, b.label);
                        if (e.key === "Escape") setLinking(null);
                      }}
                      className="h-8 text-xs"
                    />
                    <Button
                      size="icon"
                      variant="ghost"
                      className="size-8 text-emerald-600"
                      onClick={() => void saveLink(b.key, b.label)}
                      title="Use this link"
                    >
                      <Check className="size-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="size-8 text-muted-foreground"
                      onClick={() => setLinking(null)}
                      title="Cancel"
                    >
                      <X className="size-4" />
                    </Button>
                  </span>
                )}
              </li>
            );
          })}
          {shownBrands.length === 0 && (
            <li className="p-6 text-center text-sm text-muted-foreground">
              {brands.length === 0
                ? `The catalogue has no ${isMake ? "makes" : "brands"} yet.`
                : "Nothing matches."}
            </li>
          )}
        </ul>
      </div>
      <p className="px-1 pt-1 text-xs text-muted-foreground">
        <span className="tabular-nums">
          {shownBrands.length}/{brands.length}
        </span>{" "}
        · Renaming rewrites every catalogue entry and every car that used the old spelling — which
        is also how two spellings become one — and the logo moves with it.{" "}
        {isMake
          ? "A make's logo can stand in for its name. "
          : "These logos are what the catalogue's brand filter shows. "}
        Find one on the web, upload a PNG, SVG, JPG or WebP, paste a copied image or paste a link:
        whichever, it is stored as a 200×72 WebP, transparent where the logo is.
      </p>
    </div>
  );
}
