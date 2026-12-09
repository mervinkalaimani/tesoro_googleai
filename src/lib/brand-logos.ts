/**
 * One logo per brand, and one per car make.
 *
 * Read by the catalogue, where the brand filter is a row of marks rather than a
 * dropdown of 52 names, and written in Settings → Metadata → Brand logos;
 * make logos are written in the Make logos tab beside it.
 *
 * Held at module level with a hook over the top, rather than in a provider: it
 * is one small row per brand, it changes when an admin uploads a file, and the
 * two places that read it are a page and a settings screen.
 */
import { useEffect, useState } from "react";

import { supabase } from "@/integrations/supabase/client";

export type BrandLogo = { brand: string; label: string; image_url: string };
/** A car maker's mark — Ford, Toyota — where BrandLogo is the diecast maker's. */
export type MakeLogo = { make: string; label: string; image_url: string; source?: string | null };

/** The key every lookup uses: one brand (or make) however it was spelled. */
export const brandKey = (v: string) => (v || "").trim().toLowerCase();

/**
 * One logo table, read once per session. Brand and make logos are the same
 * shape in two tables, keyed by a different column.
 */
function logoStore<R extends Record<string, unknown>>(
  table: "tesoro_brand_logos" | "tesoro_make_logos",
  col: "brand" | "make",
  extra = "",
) {
  let cache: R[] | null = null;
  const waiting = new Set<(rows: R[]) => void>();
  let inFlight: Promise<R[]> | null = null;
  // The make table is newer than the generated types, so this goes untyped.
  const from = () => supabase.from(table as "tesoro_brand_logos");

  async function fetch(): Promise<R[]> {
    const { data, error } = await from().select(`${col}, label, image_url${extra}`);
    if (error) {
      // The table not existing yet is not worth a toast on every page load:
      // whatever shows a logo simply shows the name until the migration is run.
      console.warn(`${table} failed:`, error.message);
      return [];
    }
    cache = (data ?? []) as unknown as R[];
    for (const fn of waiting) fn(cache);
    return cache;
  }

  function use(): R[] {
    const [rows, setRows] = useState<R[]>(cache ?? []);
    useEffect(() => {
      if (cache) {
        setRows(cache);
        return;
      }
      waiting.add(setRows);
      // One read however many components mount before it lands.
      inFlight ??= fetch().finally(() => {
        inFlight = null;
      });
      return () => {
        waiting.delete(setRows);
      };
    }, []);
    return rows;
  }

  async function set(name: string, imageUrl: string): Promise<string | null> {
    const key = brandKey(name);
    if (!key) return "That has no name.";
    const { data: auth } = await supabase.auth.getUser();
    const { error } = await from().upsert(
      {
        [col]: key,
        label: name.trim(),
        image_url: imageUrl,
        updated_by: auth?.user?.id ?? null,
        updated_at: new Date().toISOString(),
      } as never,
      { onConflict: col },
    );
    if (error) return error.message;
    await fetch();
    return null;
  }

  /** Forgets the logo. The file itself is left in the bucket. */
  async function clear(name: string): Promise<string | null> {
    const { error } = await from()
      .delete()
      .eq(col as "brand", brandKey(name));
    if (error) return error.message;
    await fetch();
    return null;
  }

  return { fetch, use, set, clear };
}

const brands = logoStore<BrandLogo>("tesoro_brand_logos", "brand");
const makes = logoStore<MakeLogo>("tesoro_make_logos", "make", ", source");

export const fetchBrandLogos = brands.fetch;
/** The brand logos, loaded once per session. */
export const useBrandLogos = brands.use;
export const setBrandLogo = brands.set;
export const clearBrandLogo = brands.clear;

/**
 * The make logos, loaded once per session: the car maker's mark, keyed by
 * brandKey(make), so a car's title can show the logo in place of the name.
 */
export const useMakeLogos = makes.use;
export const setMakeLogo = makes.set;
export const clearMakeLogo = makes.clear;

/** key → URL, for a page that has a brand or make and wants its mark. */
export function logoMap(rows: (BrandLogo | MakeLogo)[]): Map<string, string> {
  return new Map(rows.map((r) => ["brand" in r ? r.brand : r.make, r.image_url]));
}
