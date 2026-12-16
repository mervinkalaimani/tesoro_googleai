import { useCallback, useEffect, useState } from "react";

import { supabase } from "@/integrations/supabase/client";

/**
 * Deployment-wide settings, read from `public.deployment_settings`.
 *
 * Not to be confused with `app_settings`, which despite the name holds one
 * person's preferences keyed by user_id — theme, accent colour. These are facts
 * about the install: the same for every visitor, and readable before anyone has
 * signed in, which is why they are in a table with a world-readable policy
 * rather than in localStorage or on a profile row.
 */

export type OAuthProviders = { google: boolean; apple: boolean };

const TABLE = "deployment_settings";
const OAUTH_KEY = "oauth_providers";

/**
 * Both off. A provider button rendered for a provider that has not been set up
 * in the Supabase dashboard sends the person to a Supabase error page, so the
 * safe assumption while we do not know is that neither is ready — and the
 * password form is a complete way in on its own meanwhile.
 */
export const NO_PROVIDERS: OAuthProviders = { google: false, apple: false };

/** Cached for the tab: the login screen and the settings page both ask. */
let cached: OAuthProviders | null = null;

function coerce(value: unknown): OAuthProviders {
  const v = (value ?? {}) as Record<string, unknown>;
  return { google: v.google === true, apple: v.apple === true };
}

/**
 * The generated Database types are produced from the live schema, so this table
 * is unknown to them until the migration has run and they are regenerated.
 * Narrowed to a loose client for these two calls rather than hand-editing a
 * generated file that the next regeneration would overwrite.
 */
type LooseClient = {
  from: (table: string) => {
    select: (cols: string) => {
      eq: (
        col: string,
        val: string,
      ) => { maybeSingle: () => Promise<{ data: unknown; error: unknown }> };
    };
    upsert: (
      row: Record<string, unknown>,
      opts: { onConflict: string },
    ) => Promise<{ error: { message: string } | null }>;
  };
};
const db = () => supabase as unknown as LooseClient;

export async function fetchOAuthProviders(): Promise<OAuthProviders> {
  try {
    // Through the server: this runs on the login page, before there is a token to read with.
    const res = await fetch("/api/auth/providers");
    // A failed read means not configured, which is not a reason to show a button that fails.
    if (!res.ok) return NO_PROVIDERS;
    cached = coerce(await res.json());
    return cached;
  } catch {
    return NO_PROVIDERS;
  }
}

export async function saveOAuthProviders(next: OAuthProviders): Promise<{ error?: string }> {
  const { error } = await db().from(TABLE).upsert(
    { key: OAUTH_KEY, value: next, updated_at: new Date().toISOString() },
    {
      onConflict: "key",
    },
  );
  if (error) return { error: error.message };
  cached = next;
  return {};
}

/**
 * Which providers to offer. Starts from whatever this tab already knows, so
 * navigating back to the login screen does not flash the buttons in.
 */
export function useOAuthProviders() {
  const [providers, setProviders] = useState<OAuthProviders>(cached ?? NO_PROVIDERS);
  // Until the answer is in, nothing is rendered: showing two buttons and then
  // taking them away is worse than showing them a moment late.
  const [loaded, setLoaded] = useState(cached !== null);

  useEffect(() => {
    let cancelled = false;
    void fetchOAuthProviders().then((p) => {
      if (cancelled) return;
      setProviders(p);
      setLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const save = useCallback(async (next: OAuthProviders) => {
    setProviders(next);
    const res = await saveOAuthProviders(next);
    // Put it back if the database refused, rather than leaving a toggle that
    // says one thing while the table says another.
    if (res.error) setProviders(await fetchOAuthProviders());
    return res;
  }, []);

  return { providers, loaded, save };
}

/** Whether a new signup is approved the moment it arrives. */
export const AUTO_APPROVE_KEY = "auto_approve_signups";

/** Who can see VIIV Shop (beta). Only the owner moves it. */
export const VIIV_SHOP_KEY = "viiv_shop";
export type ShopMode = "off" | "testing" | "everyone";
export const SHOP_MODES: ShopMode[] = ["off", "testing", "everyone"];
const toShopMode = (v: unknown): ShopMode =>
  v === "testing" || v === "everyone" || v === "off" ? v : v === true ? "everyone" : "off";

/** Whether the card checkout is offered at all, keys or no keys. */
export const PAY_CARD_KEY = "pay_card";

/** The card fee, as a percentage on top of the plan price. The server reads it to charge. */
export const PAY_FEE_KEY = "pay_fee_pct";

export async function savePayFee(pct: number) {
  const { error } = await db()
    .from(TABLE)
    .upsert({ key: PAY_FEE_KEY, value: pct, updated_at: new Date().toISOString() }, { onConflict: "key" });
  return { error: error?.message };
}

/**
 * A deployment-wide boolean, read and written by key.
 *
 * Same table and same shape as the providers above; the value is a bare jsonb
 * boolean rather than an object because there is nothing else to say. A missing
 * row, a missing table or a refused read all read as false — the cautious
 * answer for every flag in here, since each one opens something up.
 */
const flagCache = new Map<string, boolean | null>();
const flagInFlight = new Map<string, Promise<boolean | null | undefined>>();

/**
 * Read once per key per session, shared by every component that asks. null is
 * "no such row", kept apart from a failed read (undefined), which is not cached
 * so the next mount tries again.
 */
function readFlag(key: string): Promise<boolean | null | undefined> {
  if (flagCache.has(key)) return Promise.resolve(flagCache.get(key));
  let read = flagInFlight.get(key);
  if (!read) {
    read = (async () => {
      try {
        const { data, error } = await db().from(TABLE).select("value").eq("key", key).maybeSingle();
        if (error) return undefined;
        const got = (data as { value?: unknown } | null)?.value;
        const value = typeof got === "boolean" ? got : null;
        flagCache.set(key, value);
        return value;
      } catch {
        return undefined;
      } finally {
        flagInFlight.delete(key);
      }
    })();
    flagInFlight.set(key, read);
  }
  return read;
}

export function useDeploymentFlag(key: string, fallback = false) {
  const hit = flagCache.get(key);
  const [on, setOn] = useState(typeof hit === "boolean" ? hit : fallback);
  const [loaded, setLoaded] = useState(flagCache.has(key));

  useEffect(() => {
    let cancelled = false;
    void readFlag(key).then((got) => {
      if (cancelled) return;
      // A row that is not there has never been decided, so the caller says
      // what that means: false for a flag that opens something up, true for
      // one that hides something the app already does.
      setOn(typeof got === "boolean" ? got : fallback);
      setLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, [key, fallback]);

  const save = useCallback(
    async (next: boolean) => {
      setOn(next);
      const { error } = await db()
        .from(TABLE)
        .upsert({ key, value: next, updated_at: new Date().toISOString() }, { onConflict: "key" });
      // Put it back rather than leave a switch that says one thing while the
      // table says another.
      if (error) setOn(!next);
      else flagCache.set(key, next);
      return { error: error?.message };
    },
    [key],
  );

  return { on, loaded, save };
}

/**
 * VIIV Shop's reach, one of off, testing (admins, the demo account and the owner) or
 * everyone. Same table as the flags above, the value a bare jsonb string; a true left
 * by the earlier on/off switch reads as everyone. Anything missing reads as off.
 */
const shopCache: { mode: ShopMode | null } = { mode: null };
export function useShopMode() {
  const [mode, setMode] = useState<ShopMode>(shopCache.mode ?? "off");
  const [loaded, setLoaded] = useState(shopCache.mode !== null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const { data, error } = await db()
          .from(TABLE)
          .select("value")
          .eq("key", VIIV_SHOP_KEY)
          .maybeSingle();
        if (cancelled) return;
        const got = error ? "off" : toShopMode((data as { value?: unknown } | null)?.value);
        shopCache.mode = got;
        setMode(got);
      } catch {
        if (!cancelled) setMode("off");
      } finally {
        if (!cancelled) setLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const save = useCallback(
    async (next: ShopMode) => {
      const before = mode;
      setMode(next);
      const { error } = await db()
        .from(TABLE)
        .upsert(
          { key: VIIV_SHOP_KEY, value: next, updated_at: new Date().toISOString() },
          { onConflict: "key" },
        );
      if (error) setMode(before);
      else shopCache.mode = next;
      return { error: error?.message };
    },
    [mode],
  );

  return { mode, loaded, save };
}
