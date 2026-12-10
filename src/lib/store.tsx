import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { supabase } from "@/integrations/supabase/client";
import { setCostHidden } from "@/lib/format";

/**
 * What the person chose. "system" hands the decision to the operating system,
 * and "oled" is dark with the background turned all the way off.
 *
 * OLED is a phone's answer: a screen that lights each pixel itself spends
 * nothing on a black one, which is not true of the backlit panel a laptop
 * almost certainly has. So it is offered on a phone and applied on a phone —
 * the same account on a wide screen reads it as plain dark.
 */
export type ThemePreference = "light" | "dark" | "oled" | "system";
/** What actually gets painted, once "system" and "oled" have been resolved. */
export type Theme = "light" | "dark";

export type AccentColor = "viiv" | "crimson" | "skyline" | "lamborghini" | "aston" | "suki";

export const THEME_OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "Auto" },
];

/**
 * The list a screen offers. OLED is gone as a choice: a pure-black background
 * was too stark, so dark is a deep grey on every screen. A stored "oled" still
 * reads as plain dark, so nobody who had it chosen is left without a theme.
 */
export const themeOptionsFor = (_phone: boolean) => THEME_OPTIONS;

/** What a browser that has never been told shows. */
export const DEFAULT_ACCENT: AccentColor = "viiv";

export const ACCENT_OPTIONS: { value: AccentColor; label: string }[] = [
  // The colour the logo is drawn in, and what the app looks like out of the
  // box. Crimson stays below it: it was the default until the rebrand, and
  // everybody who has one stored keeps it.
  { value: "viiv", label: "McLaren Orange" },
  // Then in the order of the rainbow's primaries: red, blue, green, yellow, purple.
  { value: "crimson", label: "Ferrari Red" },
  { value: "skyline", label: "Skyline Blue" },
  { value: "aston", label: "Vantage Green" },
  { value: "lamborghini", label: "Gallardo Yellow" },
  { value: "suki", label: "Suki Purple" },
];

export type FontSizePreference = "-2" | "-1" | "0" | "+1" | "+2";

export const FONT_SIZE_OPTIONS: {
  value: FontSizePreference;
  label: string;
  description: string;
}[] = [
  { value: "-2", label: "-2 pt", description: "Compact · 2 points smaller (Default)" },
  { value: "-1", label: "-1 pt", description: "Slightly smaller · 1 point smaller" },
  { value: "0", label: "Default", description: "Standard · Original 12 pt scale" },
  { value: "+1", label: "+1 pt", description: "Slightly larger · 1 point larger" },
  { value: "+2", label: "+2 pt", description: "Large · 2 points larger" },
];

/**
 * When the home page shows "Arriving soon".
 *
 * "auto" is the useful one: the section is a stand-in, filling the gap left by
 * Recently added and New pre-orders on a quiet week rather than competing with
 * them on a busy one. The other two are there because a preference that can
 * only mean one thing is not a preference.
 */
export type ArrivingSoonPreference = "auto" | "always" | "never" | "custom";

export const ARRIVING_SOON_OPTIONS: { value: ArrivingSoonPreference; label: string }[] = [
  { value: "auto", label: "Auto" },
  { value: "always", label: "Always" },
  { value: "never", label: "Never" },
  { value: "custom", label: "Custom" },
];

function isArrivingSoonPreference(value: unknown): value is ArrivingSoonPreference {
  return value === "auto" || value === "always" || value === "never" || value === "custom";
}

/**
 * When the home page shows "Prized possessions" — the chase, STH, TH and
 * favourite cars. "auto" shows it once you own one and stays out of the way
 * until then; "show" keeps it up with a note when it is empty.
 */
export type PrizedPreference = "auto" | "show" | "hide";

export const PRIZED_OPTIONS: { value: PrizedPreference; label: string }[] = [
  { value: "auto", label: "Auto" },
  { value: "show", label: "Show" },
  { value: "hide", label: "Hide" },
];

function isPrizedPreference(value: unknown): value is PrizedPreference {
  return value === "auto" || value === "show" || value === "hide";
}

/**
 * How far ahead "Arriving soon" looks when the preference is "custom".
 *
 * Auto and Always use a month, which is the horizon a pre-order lives on. The
 * custom window is for the other way of reading the section — not "what is
 * coming" but "what lands this week" — so it starts at three days.
 */
export const ARRIVING_WINDOW_OPTIONS: { value: string; label: string }[] = [
  { value: "3", label: "3 days" },
  { value: "7", label: "1 week" },
  { value: "14", label: "2 weeks" },
  { value: "30", label: "1 month" },
];

export const ARRIVING_WINDOW_DEFAULT = 3;

function isArrivingWindow(value: unknown): value is number {
  return ARRIVING_WINDOW_OPTIONS.some((o) => Number(o.value) === value);
}

/**
 * Whose released pre-orders the home page bothers you about.
 *
 * "All" is the shelf as news — anything the catalogue says has started
 * arriving, whoever ordered it. "Mine" narrows it to castings you are actually
 * waiting on, which is the only version that ever asks something of you. The
 * bell is unaffected either way: a pre-order of yours that has shipped is your
 * business whatever this says.
 */
export type ReleasedPreference = "all" | "mine" | "none";

export const RELEASED_OPTIONS: { value: ReleasedPreference; label: string }[] = [
  { value: "all", label: "All PO" },
  { value: "mine", label: "My PO" },
  { value: "none", label: "None" },
];

function isReleasedPreference(value: unknown): value is ReleasedPreference {
  return value === "all" || value === "mine" || value === "none";
}

type AppState = {
  query: string;
  setQuery: (q: string) => void;
  /** Resolved light/dark — what the page is currently wearing. */
  theme: Theme;
  /** The stored choice, which may be "system". */
  themePreference: ThemePreference;
  setThemePreference: (t: ThemePreference) => void;
  /** Cycles light → dark → auto. */
  toggleTheme: () => void;
  accentColor: AccentColor;
  setAccentColor: (a: AccentColor) => void;
  /** Global font size adjustment: -2pt (default), -1pt, 0 (standard), +1pt, +2pt */
  fontSize: FontSizePreference;
  setFontSize: (s: FontSizePreference) => void;
  hideInvestment: boolean;
  setHideInvestment: (b: boolean) => void;
  /** Mask every amount you paid across the app. MRP and catalogue prices stay. */
  hideCost: boolean;
  setHideCost: (b: boolean) => void;
  transitEtaDays: number;
  setTransitEtaDays: (n: number) => void;
  /** Phone only: the bottom bar shrinks while scrolling down. Per device. */
  navAnimation: boolean;
  setNavAnimation: (b: boolean) => void;
  /** The accent-coloured glow fixed behind the app. */
  showGlow: boolean;
  setShowGlow: (b: boolean) => void;
  /** Makes and brands as their logos, or as their names. */
  showLogos: boolean;
  setShowLogos: (b: boolean) => void;
  /** When the home page shows the "Arriving soon" shelf. */
  arrivingSoon: ArrivingSoonPreference;
  setArrivingSoon: (p: ArrivingSoonPreference) => void;
  /** How many days ahead it looks, once the preference is "custom". */
  arrivingDays: number;
  setArrivingDays: (n: number) => void;
  /** Whose newly released pre-orders the "Recently Released" shelf shows. */
  releasedShelf: ReleasedPreference;
  setReleasedShelf: (p: ReleasedPreference) => void;
  /** Whether the home page shows what you added in the last few days. */
  showRecentlyAdded: boolean;
  setShowRecentlyAdded: (b: boolean) => void;
  /** Whether it shows what other collectors have just pre-ordered. */
  showNewPreorders: boolean;
  setShowNewPreorders: (b: boolean) => void;
  /** Whether it shows the For you suggestions. */
  showForYou: boolean;
  setShowForYou: (b: boolean) => void;
  /** Whether the Cars Due table ends with a Total row. */
  carsDueTotal: boolean;
  setCarsDueTotal: (b: boolean) => void;
  /** Whether it shows the Cars Due table. */
  showCarsDue: boolean;
  setShowCarsDue: (b: boolean) => void;
  /** Whether it shows the chase, STH, TH and favourite cars. */
  prizedShelf: PrizedPreference;
  setPrizedShelf: (p: PrizedPreference) => void;
  /** Whether the row of counts at the top of the home page is shown at all. */
  summaryCards: boolean;
  setSummaryCards: (b: boolean) => void;
  /** Keys of the individual cards switched off (see summary-cards.ts). */
  hiddenSummary: string[];
  setSummaryCardShown: (key: string, shown: boolean) => void;
  /** What the person uses VIIV for (see use-cases.ts); null until they have been asked. */
  useCases: string[] | null;
  setUseCases: (v: string[]) => void;
  /** True once the stored settings have been read, so nothing is asked twice. */
  settingsReady: boolean;
};

const AppCtx = createContext<AppState | null>(null);

const DARK_QUERY = "(prefers-color-scheme: dark)";
/** The width the app already calls a phone, in the one place OLED needs it. */
const PHONE_QUERY = "(max-width: 767px)";

function isAccentColor(value: unknown): value is AccentColor {
  return typeof value === "string" && ACCENT_OPTIONS.some((option) => option.value === value);
}

/**
 * Blue, Amber, Emerald and Violet are gone as choices. Whoever had one stored is moved to the nearest of
 * the ones that replaced them, rather than dropped back to the default.
 */
const LEGACY_ACCENTS: Record<string, AccentColor> = {
  blue: "skyline",
  amber: "lamborghini",
  emerald: "aston",
  violet: "suki",
};
function asAccent(value: unknown): AccentColor | null {
  if (isAccentColor(value)) return value;
  return typeof value === "string" ? (LEGACY_ACCENTS[value] ?? null) : null;
}

function isThemePreference(value: unknown): value is ThemePreference {
  return value === "light" || value === "dark" || value === "oled" || value === "system";
}

function isFontSizePreference(value: unknown): value is FontSizePreference {
  return value === "-2" || value === "-1" || value === "0" || value === "+1" || value === "+2";
}

function applyTheme(theme: Theme, oled: boolean) {
  document.documentElement.classList.toggle("dark", theme === "dark");
  // An attribute rather than a second class, so the stylesheet can say "dark,
  // and blacker" in one selector and everything else keeps reading .dark.
  if (oled) document.documentElement.dataset.oled = "on";
  else delete document.documentElement.dataset.oled;
}

function applyAccent(accent: AccentColor) {
  document.documentElement.dataset.accent = accent;
}

function applyFontSize(size: FontSizePreference) {
  document.documentElement.dataset.fontSize = size;
}

function readLS<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const v = window.localStorage.getItem(key);
    if (v === null) return fallback;
    return JSON.parse(v) as T;
  } catch {
    return fallback;
  }
}

function writeLS(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private mode and full quotas both land here; the in-memory value still holds.
  }
}

// Before the first client render, so nothing paints an amount it should have
// hidden. The server never has the cars, so it has no amounts to disagree with.
setCostHidden(readLS<boolean>("dg.hideCost", false));

export function AppProvider({ children }: { children: ReactNode }) {
  const [query, setQuery] = useState("");
  const [themePreference, setThemePreferenceState] = useState<ThemePreference>("dark");
  const [systemTheme, setSystemTheme] = useState<Theme>("dark");
  const [accentColor, setAccentColorState] = useState<AccentColor>(DEFAULT_ACCENT);
  const [fontSize, setFontSizeState] = useState<FontSizePreference>("0");
  const [hideInvestment, setHideInvestmentState] = useState(true);
  const [hideCost, setHideCostState] = useState(false);
  const [transitEtaDays, setTransitEtaDaysState] = useState(21);
  const [navAnimation, setNavAnimationState] = useState(true);
  const [showGlow, setShowGlowState] = useState(true);
  const [showLogos, setShowLogosState] = useState(true);
  const [arrivingSoon, setArrivingSoonState] = useState<ArrivingSoonPreference>("auto");
  const [arrivingDays, setArrivingDaysState] = useState(ARRIVING_WINDOW_DEFAULT);
  const [releasedShelf, setReleasedShelfState] = useState<ReleasedPreference>("all");
  const [showRecentlyAdded, setShowRecentlyAddedState] = useState(true);
  const [showNewPreorders, setShowNewPreordersState] = useState(true);
  const [showForYou, setShowForYouState] = useState(true);
  const [showCarsDue, setShowCarsDueState] = useState(true);
  const [carsDueTotal, setCarsDueTotalState] = useState(true);
  const [prizedShelf, setPrizedShelfState] = useState<PrizedPreference>("auto");
  const [summaryCards, setSummaryCardsState] = useState(true);
  const [hiddenSummary, setHiddenSummaryState] = useState<string[]>([]);
  const [useCases, setUseCasesState] = useState<string[] | null>(null);
  // The server renders with the defaults above while the inline boot script in
  // __root.tsx has already painted the stored ones. Nothing is applied to the
  // document until this flips, so the first client render cannot undo it.
  const [hydrated, setHydrated] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);

  const theme: Theme =
    themePreference === "system"
      ? systemTheme
      : themePreference === "oled"
        ? "dark"
        : themePreference;

  // Load from localStorage on mount (avoids SSR hydration mismatch)
  useEffect(() => {
    const storedTheme = readLS<unknown>("dg.theme", "dark");
    const storedAccent = readLS<unknown>("dg.accentColor", DEFAULT_ACCENT);
    const storedFontSize = readLS<unknown>("dg.fontSize", "0");
    // "oled" is no longer offered; it carries on as plain dark.
    setThemePreferenceState(
      storedTheme === "oled" ? "dark" : isThemePreference(storedTheme) ? storedTheme : "dark",
    );
    setAccentColorState(asAccent(storedAccent) ?? DEFAULT_ACCENT);
    // The smaller-fonts switch is gone, so a size chosen with it is let go
    // rather than left on with no way to turn it off.
    void storedFontSize;
    setFontSizeState("0");
    setHideInvestmentState(readLS<boolean>("dg.hideInvestment", true));
    setHideCostState(readLS<boolean>("dg.hideCost", false));
    setTransitEtaDaysState(readLS<number>("dg.transitEta", 21));
    setNavAnimationState(readLS<boolean>("dg.navAnimation", true));
    setShowGlowState(readLS<boolean>("dg.showGlow", true));
    setShowLogosState(readLS<boolean>("dg.showLogos", true));
    const storedArriving = readLS<unknown>("dg.arrivingSoon", "auto");
    setArrivingSoonState(isArrivingSoonPreference(storedArriving) ? storedArriving : "auto");
    const storedDays = readLS<unknown>("dg.arrivingDays", ARRIVING_WINDOW_DEFAULT);
    setArrivingDaysState(isArrivingWindow(storedDays) ? storedDays : ARRIVING_WINDOW_DEFAULT);
    const storedReleased = readLS<unknown>("dg.releasedShelf", "all");
    setReleasedShelfState(isReleasedPreference(storedReleased) ? storedReleased : "all");
    setShowRecentlyAddedState(readLS<boolean>("dg.showRecentlyAdded", true));
    setShowNewPreordersState(readLS<boolean>("dg.showNewPreorders", true));
    setShowForYouState(readLS<boolean>("dg.showForYou", true));
    setShowCarsDueState(readLS<boolean>("dg.showCarsDue", true));
    setCarsDueTotalState(readLS<boolean>("dg.carsDueTotal", true));
    const storedPrized = readLS<unknown>("dg.prizedShelf", "auto");
    setPrizedShelfState(isPrizedPreference(storedPrized) ? storedPrized : "auto");
    setSummaryCardsState(readLS<boolean>("dg.summaryCards", true));
    const storedHidden = readLS<unknown>("dg.hiddenSummary", []);
    setHiddenSummaryState(
      Array.isArray(storedHidden)
        ? storedHidden.filter((k): k is string => typeof k === "string")
        : [],
    );
    const storedUse = readLS<unknown>("dg.useCases", null);
    setUseCasesState(
      Array.isArray(storedUse) ? storedUse.filter((k): k is string => typeof k === "string") : null,
    );
    setHydrated(true);
  }, []);

  // Follow the OS while "system" is selected. The listener stays attached
  // regardless: a person who switches to Auto at 6pm should not have to reload
  // for the evening change to reach them.
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia(DARK_QUERY);
    const sync = () => setSystemTheme(mq.matches ? "dark" : "light");
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  // Whether this screen is a phone's. Watched rather than read once, because a
  // window can be dragged narrow and a phone can be turned on its side.
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia(PHONE_QUERY);
    const sync = () => setPhone(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    if (hydrated) applyTheme(theme, false);
  }, [hydrated, theme, themePreference, phone]);

  useEffect(() => {
    if (hydrated) applyAccent(accentColor);
  }, [hydrated, accentColor]);

  useEffect(() => {
    if (hydrated) applyFontSize(fontSize);
  }, [hydrated, fontSize]);

  // Track the signed-in account rather than reading the session once: the first
  // render usually happens before Supabase has restored it, and switching
  // accounts on a shared browser has to swap the appearance with them.
  useEffect(() => {
    let active = true;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active) setUserId(session?.user?.id ?? null);
    });
    void supabase.auth.getSession().then(({ data }) => {
      if (active) setUserId(data.session?.user?.id ?? null);
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  // Pull this account's appearance from the cloud so a choice made on one device
  // shows up on the next.
  useEffect(() => {
    if (!hydrated || !userId) return;
    let active = true;

    const pull = async () => {
      // "*" rather than naming the columns: a deploy that lands before the
      // theme migration does would otherwise fail the whole query on the
      // unknown column, taking the accent colour down with it.
      const { data, error } = await supabase
        .from("app_settings")
        .select("*")
        .eq("user_id", userId)
        .maybeSingle();
      if (!active || error || !data) return;

      const serverAccent = asAccent(data.accent_color);
      if (serverAccent) {
        setAccentColorState(serverAccent);
        writeLS("dg.accentColor", serverAccent);
      }
      // A null theme means no device has chosen yet, so whatever this browser
      // already had stays — a server default must not overwrite a real choice.
      if (isThemePreference(data.theme)) {
        setThemePreferenceState(data.theme);
        writeLS("dg.theme", data.theme);
      }
    };

    void pull();

    // Returning to the tab is the cheapest moment to notice a change made
    // elsewhere. It costs one small query and covers the phone/desktop handoff
    // these settings exist for, without holding a realtime subscription open.
    const onVisible = () => {
      if (document.visibilityState === "visible") void pull();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [hydrated, userId]);

  // Both columns go up together. The row is normally created at signup, but an
  // upsert that named only one of them would reset the other to its default on
  // the day it has to insert instead.
  const pushSettings = useCallback(
    (accent: AccentColor, preference: ThemePreference) => {
      if (!userId) return;
      const base = { user_id: userId, accent_color: accent, updated_at: new Date().toISOString() };
      void (async () => {
        const { error } = await supabase
          .from("app_settings")
          .upsert({ ...base, theme: preference });
        // Same guard as the read: until the theme migration is applied the
        // column is not there, and the accent colour still has to save.
        if (error) await supabase.from("app_settings").upsert(base);
      })();
    },
    [userId],
  );

  const setThemePreference = useCallback(
    (t: ThemePreference) => {
      setThemePreferenceState(t);
      writeLS("dg.theme", t);
      pushSettings(accentColor, t);
    },
    [accentColor, pushSettings],
  );

  const setAccentColor = useCallback(
    (a: AccentColor) => {
      setAccentColorState(a);
      writeLS("dg.accentColor", a);
      pushSettings(a, themePreference);
    },
    [themePreference, pushSettings],
  );

  const toggleTheme = useCallback(() => {
    // The quick toggle stays the three everybody has. OLED is chosen on
    // purpose, in Settings, on the screen it is for.
    const order: ThemePreference[] = ["light", "dark", "system"];
    const next = order[(order.indexOf(themePreference) + 1) % order.length];
    setThemePreference(next);
  }, [themePreference, setThemePreference]);

  const setHideCost = useCallback((b: boolean) => {
    setCostHidden(b);
    setHideCostState(b);
    writeLS("dg.hideCost", b);
  }, []);

  const setHideInvestment = useCallback((b: boolean) => {
    setHideInvestmentState(b);
    writeLS("dg.hideInvestment", b);
  }, []);

  const setTransitEtaDays = useCallback((n: number) => {
    setTransitEtaDaysState(n);
    writeLS("dg.transitEta", n);
  }, []);

  const setShowGlow = useCallback((b: boolean) => {
    setShowGlowState(b);
    writeLS("dg.showGlow", b);
    if (b) delete document.documentElement.dataset.glow;
    else document.documentElement.dataset.glow = "off";
  }, []);

  const setShowLogos = useCallback((b: boolean) => {
    setShowLogosState(b);
    writeLS("dg.showLogos", b);
  }, []);

  const setNavAnimation = useCallback((b: boolean) => {
    setNavAnimationState(b);
    writeLS("dg.navAnimation", b);
  }, []);

  const setArrivingSoon = useCallback((p: ArrivingSoonPreference) => {
    setArrivingSoonState(p);
    writeLS("dg.arrivingSoon", p);
  }, []);

  const setArrivingDays = useCallback((n: number) => {
    setArrivingDaysState(n);
    writeLS("dg.arrivingDays", n);
  }, []);

  const setReleasedShelf = useCallback((p: ReleasedPreference) => {
    setReleasedShelfState(p);
    writeLS("dg.releasedShelf", p);
  }, []);

  const setShowRecentlyAdded = useCallback((b: boolean) => {
    setShowRecentlyAddedState(b);
    writeLS("dg.showRecentlyAdded", b);
  }, []);

  const setShowNewPreorders = useCallback((b: boolean) => {
    setShowNewPreordersState(b);
    writeLS("dg.showNewPreorders", b);
  }, []);

  const setShowForYou = useCallback((b: boolean) => {
    setShowForYouState(b);
    writeLS("dg.showForYou", b);
  }, []);

  const setShowCarsDue = useCallback((b: boolean) => {
    setShowCarsDueState(b);
    writeLS("dg.showCarsDue", b);
  }, []);

  const setCarsDueTotal = useCallback((b: boolean) => {
    setCarsDueTotalState(b);
    writeLS("dg.carsDueTotal", b);
  }, []);

  const setPrizedShelf = useCallback((p: PrizedPreference) => {
    setPrizedShelfState(p);
    writeLS("dg.prizedShelf", p);
  }, []);

  const setSummaryCards = useCallback((b: boolean) => {
    setSummaryCardsState(b);
    writeLS("dg.summaryCards", b);
  }, []);

  const setUseCases = useCallback((v: string[]) => {
    setUseCasesState(v);
    writeLS("dg.useCases", v);
  }, []);

  const setSummaryCardShown = useCallback((key: string, shown: boolean) => {
    setHiddenSummaryState((prev) => {
      const next = shown ? prev.filter((k) => k !== key) : [...new Set([...prev, key])];
      writeLS("dg.hiddenSummary", next);
      return next;
    });
  }, []);

  const setFontSize = useCallback((s: FontSizePreference) => {
    setFontSizeState(s);
    writeLS("dg.fontSize", s);
    applyFontSize(s);
  }, []);

  const value = useMemo<AppState>(
    () => ({
      query,
      setQuery,
      theme,
      themePreference,
      setThemePreference,
      toggleTheme,
      accentColor,
      setAccentColor,
      fontSize,
      setFontSize,
      hideInvestment,
      setHideInvestment,
      hideCost,
      setHideCost,
      transitEtaDays,
      setTransitEtaDays,
      navAnimation,
      setNavAnimation,
      showGlow,
      setShowGlow,
      showLogos,
      setShowLogos,
      arrivingSoon,
      setArrivingSoon,
      arrivingDays,
      setArrivingDays,
      releasedShelf,
      setReleasedShelf,
      showRecentlyAdded,
      setShowRecentlyAdded,
      showNewPreorders,
      setShowNewPreorders,
      showForYou,
      setShowForYou,
      showCarsDue,
      setShowCarsDue,
      carsDueTotal,
      setCarsDueTotal,
      prizedShelf,
      setPrizedShelf,
      summaryCards,
      setSummaryCards,
      hiddenSummary,
      setSummaryCardShown,
      useCases,
      setUseCases,
      settingsReady: hydrated,
    }),
    [
      useCases,
      setUseCases,
      hydrated,
      summaryCards,
      setSummaryCards,
      hiddenSummary,
      setSummaryCardShown,
      navAnimation,
      setNavAnimation,
      showGlow,
      setShowGlow,
      showLogos,
      setShowLogos,
      arrivingSoon,
      setArrivingSoon,
      arrivingDays,
      setArrivingDays,
      releasedShelf,
      setReleasedShelf,
      showRecentlyAdded,
      setShowRecentlyAdded,
      showNewPreorders,
      setShowNewPreorders,
      showForYou,
      setShowForYou,
      showCarsDue,
      setShowCarsDue,
      carsDueTotal,
      setCarsDueTotal,
      prizedShelf,
      setPrizedShelf,
      query,
      theme,
      themePreference,
      setThemePreference,
      toggleTheme,
      accentColor,
      setAccentColor,
      fontSize,
      setFontSize,
      hideInvestment,
      setHideInvestment,
      hideCost,
      setHideCost,
      transitEtaDays,
      setTransitEtaDays,
    ],
  );

  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}

export function useApp(): AppState {
  const v = useContext(AppCtx);
  if (!v) throw new Error("useApp must be used inside <AppProvider>");
  return v;
}
