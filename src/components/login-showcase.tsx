/**
 * The sign-in page's car wall. On a wide screen (LoginShowcase) it fills the left half
 * as rows of cards tilted 30°, each row drifting the other way from the one above. On
 * a phone (LoginCarWall) the same wall runs across the top of the screen.
 *
 * Both draw the same fixed 50 cars (LOGIN_WALL_CARS), in the same order for everyone,
 * shipped with the app: the sign-in page reads nothing from the database to draw them.
 */
import { useMemo, useState } from "react";

import { SplashMark } from "@/components/brand-mark";
import { LOGIN_WALL_CARS } from "@/lib/login-wall-cars";
import { cn } from "@/lib/utils";

type WallCar = (typeof LOGIN_WALL_CARS)[number];

const BELT_CARS = 10;

/**
 * Rows of cards tilted 30°, each sliding the other way from the one above. Each row is
 * two copies end to end, so sliding it by half loops without a seam.
 */
function CarBelts({ rows: count, card, top }: { rows: number; card: string; top: string }) {
  // A photo that will not load takes its car off the wall, rather than leaving an outline.
  const [bad, setBad] = useState<ReadonlySet<string>>(new Set());
  const onBroken = (url: string) => setBad((prev) => new Set(prev).add(url));

  const rows = useMemo(() => {
    const good = LOGIN_WALL_CARS.filter((c) => !bad.has(c.image_url));
    if (!good.length) return [];
    return Array.from({ length: count }, (_, r) =>
      Array.from({ length: BELT_CARS }, (_, i) => good[(r * BELT_CARS + i) % good.length]),
    );
  }, [bad, count]);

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
      <div className="pointer-events-none absolute inset-y-0 -right-[35%] left-0 overflow-hidden rounded-l-[2rem] bg-[linear-gradient(160deg,#17110d,#0b0908_70%)] [mask-image:linear-gradient(to_right,#000_45%,rgba(0,0,0,.6)_65%,rgba(0,0,0,.25)_82%,transparent)]">
        <div className="absolute inset-0 [mask-image:linear-gradient(to_bottom,transparent,#000_22%,#000_62%,transparent_88%)]">
          <CarBelts rows={7} card="w-36" top="top-[42%]" />
        </div>
      </div>
      {/* Its own layer, outside the faded one: a backdrop blur inside a masked box blurs the
          whole box in Chromium, whatever its own mask says. It reaches well past the wall,
          so its own edge lands on bare background and leaves no line. */}
      <div className="pointer-events-none absolute inset-y-0 -right-[55%] left-0 backdrop-blur-xl [mask-image:linear-gradient(to_right,transparent_40%,#000_62%)]" />
    </aside>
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

function WallCard({ car, onBroken }: { car: WallCar; onBroken: (url: string) => void }) {
  return (
    <div className="absolute inset-0 bg-[#1a1817]">
      <img
        src={car.image_url}
        alt=""
        className="size-full object-cover"
        onError={() => onBroken(car.image_url)}
      />
    </div>
  );
}
