/**
 * The sign-in page's car wall. On a wide screen (LoginShowcase) it fills the left half
 * as rows of cards tilted 30°, each row drifting the other way from the one above. On
 * a phone (LoginCarWall) the same wall runs across the top of the screen.
 *
 * Both use verified, photographed cars from the catalogue (blister cards, so the cards
 * stand upright). With no catalogue to hand (a first visit with the database
 * unreachable) they show coloured silhouettes rather than nothing.
 */
import { useEffect, useMemo, useState } from "react";

import { HomeScreenMark, SplashMark } from "@/components/brand-mark";
import type { CatalogCar } from "@/lib/catalog";
import { useCatalog } from "@/lib/catalog-store";
import { cn } from "@/lib/utils";

type Shown = { car: Pick<CatalogCar, "name" | "colour" | "image_url">; n: number };

/** Used only when the catalogue could not be read (a first visit with the database down). */
const STAND_INS: Shown["car"][] = [
  ["Nissan Skyline GT-R", "Blue"],
  ["Porsche 911 GT3", "White"],
  ["Ford Mustang Boss 302", "Yellow"],
  ["Lamborghini Huracán", "Orange"],
  ["Toyota Supra", "Red"],
  ["Mazda RX-7", "Silver"],
  ["Honda NSX", "Black"],
  ["Ferrari F40", "Red"],
  ["Volkswagen Golf GTI", "Green"],
  ["BMW M3", "Purple"],
  ["Mercedes-Benz G-Class", "Black"],
  ["Datsun 510", "Orange"],
  ["Audi Quattro", "White"],
  ["Lancia Delta Integrale", "Red"],
  ["Mini Cooper", "Green"],
  ["Chevrolet Camaro SS", "Yellow"],
  ["Subaru Impreza WRX", "Blue"],
  ["McLaren F1", "Silver"],
].map(([name, colour]) => ({ name, colour, image_url: null }));

/** Verified castings only (checked against the maker's site, or by an admin), with a photo. */
function useShowcasePool() {
  const { catalog } = useCatalog();
  return useMemo(() => {
    const verified = catalog.filter((c) => c.image_url && c.synced_at);
    return verified.length ? verified : STAND_INS;
  }, [catalog]);
}

const BELT_CARS = 10;

/**
 * Rows of cards tilted 30°, each sliding the other way from the one above. Each row is
 * two copies end to end, so sliding it by half loops without a seam.
 */
function CarBelts({ rows: count, card, top }: { rows: number; card: string; top: string }) {
  const pool = useShowcasePool();
  // Shuffled after mount: the shuffle (and the cached catalogue) would not match the server's render.
  const [deck, setDeck] = useState<Shown["car"][]>([]);
  useEffect(() => setDeck([...pool].sort(() => Math.random() - 0.5)), [pool]);

  // A photo that will not load takes its car off the wall, rather than leaving an outline.
  const [bad, setBad] = useState<ReadonlySet<string>>(new Set());
  const onBroken = (url: string) => setBad((prev) => new Set(prev).add(url));

  const rows = useMemo(() => {
    const good = deck.filter((c) => !c.image_url || !bad.has(c.image_url));
    if (!good.length) return [];
    return Array.from({ length: count }, (_, r) =>
      Array.from({ length: BELT_CARS }, (_, i) => good[(r * BELT_CARS + i) % good.length]),
    );
  }, [deck, bad, count]);

  return (
    <div
      className={cn(
        "absolute left-1/2 w-[170%] -translate-x-1/2 -translate-y-1/2 -rotate-[30deg] space-y-2 lg:space-y-3",
        top,
      )}
    >
      {rows.map((cars, r) => (
        <div
          key={r}
          className={cn(
            "flex w-max motion-reduce:animate-none",
            r % 2 ? "animate-[belt-right_linear_infinite]" : "animate-[belt-left_linear_infinite]",
          )}
          style={{ animationDuration: `${70 + (r % 3) * 12}s` }}
        >
          {[...cars, ...cars].map((car, i) => (
            <div
              key={i}
              className={cn(
                "relative mr-2 aspect-[534/658] shrink-0 overflow-hidden rounded-lg lg:mr-3",
                card,
              )}
            >
              <WallCard car={car} onBroken={onBroken} />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

/** The left half of the sign-in page on a wide screen. */
export function LoginShowcase({ className }: { className?: string }) {
  return (
    <aside aria-hidden className={cn("relative", className)}>
      {/* No hard right edge: the wall runs a little past the panel, blurring and fading
          out as it goes, so it bleeds part way into the form's side. */}
      <div className="pointer-events-none absolute inset-y-0 -right-[25%] left-0 overflow-hidden rounded-l-[2rem] bg-[linear-gradient(160deg,#17110d,#0b0908_70%)] [mask-image:linear-gradient(to_right,#000_45%,transparent_90%)]">
        <div className="absolute inset-0 [mask-image:linear-gradient(to_bottom,transparent,#000_22%,#000_62%,transparent_88%)]">
          <CarBelts rows={7} card="w-36" top="top-[42%]" />
        </div>
      </div>
      {/* Its own layer, outside the faded one: a backdrop blur inside a masked box blurs the
          whole box in Chromium, whatever its own mask says. It reaches well past the wall,
          so its own edge lands on bare background and leaves no line. */}
      <div className="pointer-events-none absolute inset-y-0 -right-[45%] left-0 backdrop-blur-xl [mask-image:linear-gradient(to_right,transparent_25%,#000_50%)]" />
      <HomeScreenMark className="absolute left-10 top-10 w-36 !text-white" />
      <p className="absolute bottom-10 left-10 text-5xl font-extrabold uppercase tracking-tight text-white">
        Your collection,
        <br />
        <span className="text-primary">on the shelf.</span>
      </p>
    </aside>
  );
}

const HEX: Record<string, string> = {
  red: "#d93a2f",
  white: "#e9e9ee",
  blue: "#2f6fd9",
  black: "#3a3a40",
  green: "#2f9d5b",
  silver: "#aeb4bd",
  yellow: "#f2c230",
  orange: "#ef6413",
  grey: "#80858f",
  gray: "#80858f",
  purple: "#7a4fd0",
};

/** A blister card with no photo: the car's shape in its colour, and its name. */
function Silhouette({ name, colour }: { name: string; colour?: string }) {
  const fill = HEX[(colour || "").toLowerCase().split(/[ /]/)[0]] ?? "#8b8f99";
  return (
    <div className="flex size-full flex-col justify-between bg-gradient-to-b from-white/12 to-white/[0.03] p-2">
      <span className="line-clamp-2 text-[10px] font-semibold leading-tight text-white/70">
        {name}
      </span>
      <svg viewBox="0 0 200 130" className="w-full">
        <path
          d="M20 98 L30 78 Q35 70 46 68 L76 64 L96 44 Q100 40 108 40 L134 40 Q142 40 148 48 L162 66 L176 72 Q186 76 186 90 L186 98 Z"
          fill={fill}
        />
        <path
          d="M92 48 L82 64 H124 L118 48 Z M128 48 L136 64 H154 L144 48 Z"
          fill="rgba(255,255,255,.55)"
        />
        <circle cx="58" cy="100" r="14" fill="#111" />
        <circle cx="58" cy="100" r="6" fill="#bfc3ca" />
        <circle cx="152" cy="100" r="14" fill="#111" />
        <circle cx="152" cy="100" r="6" fill="#bfc3ca" />
      </svg>
    </div>
  );
}

/** The phone's version: the same wall across the top of the screen, fading out towards the form. */
export function LoginCarWall({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={cn("pointer-events-none absolute inset-x-0 top-0 h-[38dvh]", className)}
    >
      <div className="absolute inset-0 overflow-hidden [mask-image:linear-gradient(to_bottom,#000_45%,transparent)]">
        <CarBelts rows={6} card="w-24" top="top-1/2" />
      </div>
      {/* The mark sits on the wall's faded lower edge, where the form begins. */}
      <SplashMark className="absolute bottom-0 left-1/2 w-44 -translate-x-1/2 sm:w-60" />
    </div>
  );
}

function WallCard({ car, onBroken }: { car: Shown["car"]; onBroken: (url: string) => void }) {
  const url = car.image_url;
  return (
    <div className="absolute inset-0 bg-[#1a1817]">
      {url ? (
        <img src={url} alt="" className="size-full object-cover" onError={() => onBroken(url)} />
      ) : (
        <Silhouette name={car.name} colour={car.colour} />
      )}
    </div>
  );
}
