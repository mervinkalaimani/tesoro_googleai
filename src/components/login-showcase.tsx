/**
 * The left half of the sign-in page on a wide screen: a lit display shelf that
 * fills itself with verified, photographed cars from the catalogue, one at a time,
 * in no order, and then keeps swapping one out for another.
 *
 * Catalogue photos are blister cards, so the shelf holds cards upright the way a
 * collector's does. With no catalogue to hand (a first visit with the database
 * unreachable) it shows coloured silhouettes rather than an empty shelf.
 */
import { useEffect, useMemo, useState } from "react";

import { HomeScreenMark } from "@/components/brand-mark";
import type { CatalogCar } from "@/lib/catalog";
import { useCatalog } from "@/lib/catalog-store";
import { cn } from "@/lib/utils";

const ROWS = 3;
const PER_ROW = 5;
const SLOTS = ROWS * PER_ROW;
/** How often a car lands while the shelf fills, and how often one is swapped once it is full. */
const FILL_MS = 650;
const SWAP_MS = 2200;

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

const pick = <T,>(arr: T[]) => arr[Math.floor(Math.random() * arr.length)];

export function LoginShowcase({ className }: { className?: string }) {
  const { catalog } = useCatalog();
  // Verified castings only (checked against the maker's site, or by an admin), and only
  // those with a photo: the shelf is the catalogue at its best.
  const pool = useMemo(() => {
    const verified = catalog.filter((c) => c.image_url && c.synced_at);
    return verified.length ? verified : STAND_INS;
  }, [catalog]);

  const [slots, setSlots] = useState<(Shown | null)[]>(() => Array(SLOTS).fill(null));

  useEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let n = 0;
    const next = (taken: (Shown | null)[]): Shown => {
      const onShelf = new Set(taken.map((s) => s?.car.name));
      const fresh = pool.filter((c) => !onShelf.has(c.name));
      return { car: pick(fresh.length ? fresh : pool), n: ++n };
    };
    if (still) {
      setSlots((prev) => prev.reduce<(Shown | null)[]>((acc) => [...acc, next(acc)], []));
      return;
    }
    let timer = 0;
    const tick = () => {
      let full = false;
      setSlots((prev) => {
        const empty = prev.flatMap((s, i) => (s ? [] : [i]));
        full = empty.length <= 1;
        const at = empty.length ? pick(empty) : Math.floor(Math.random() * SLOTS);
        const out = [...prev];
        out[at] = next(prev);
        return out;
      });
      timer = window.setTimeout(tick, full ? SWAP_MS : FILL_MS);
    };
    timer = window.setTimeout(tick, 300);
    return () => window.clearTimeout(timer);
  }, [pool]);

  return (
    <aside
      aria-hidden
      className={cn(
        "relative flex-col overflow-hidden rounded-[2rem] bg-[radial-gradient(120%_80%_at_20%_0%,color-mix(in_oklab,var(--primary)_28%,transparent),transparent_60%),linear-gradient(160deg,#17110d,#0b0908_70%)] p-10 text-white",
        className,
      )}
    >
      <HomeScreenMark className="w-24 !text-white" />

      <div className="my-auto space-y-7 py-8">
        {Array.from({ length: ROWS }, (_, r) => (
          <div key={r} className="relative">
            <div className="grid grid-cols-5 items-end gap-4 px-3">
              {slots.slice(r * PER_ROW, r * PER_ROW + PER_ROW).map((s, i) => (
                <div key={i} className="aspect-[534/658]">
                  {s && <ShelfCard key={s.n} car={s.car} />}
                </div>
              ))}
            </div>
            {/* The shelf: a lit glass edge with the cards' shadow on it. */}
            <div className="mt-2 h-2.5 rounded-full bg-gradient-to-b from-white/30 to-white/5 shadow-[0_10px_24px_-6px_rgba(0,0,0,0.8),inset_0_1px_0_rgba(255,255,255,0.45)]" />
          </div>
        ))}
      </div>

      <p className="text-4xl font-extrabold uppercase leading-[1.05] tracking-tight">
        Your collection,
        <br />
        <span className="text-primary">on the shelf.</span>
      </p>
    </aside>
  );
}

function ShelfCard({ car }: { car: Shown["car"] }) {
  const [broken, setBroken] = useState(false);
  return (
    <div className="shelf-drop size-full overflow-hidden rounded-lg bg-white/5 shadow-[0_8px_18px_-6px_rgba(0,0,0,0.7)] ring-1 ring-white/10">
      {car.image_url && !broken ? (
        <img
          src={car.image_url}
          alt=""
          className="size-full object-cover"
          onError={() => setBroken(true)}
        />
      ) : (
        <Silhouette name={car.name} colour={car.colour} />
      )}
    </div>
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
