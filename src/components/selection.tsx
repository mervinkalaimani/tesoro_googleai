import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/** A checkbox for picking a row or card to edit with others, without opening it. */
export function Tick({
  label,
  ticked,
  onTick,
  className = "",
}: {
  label: string;
  ticked: boolean;
  onTick: () => void;
  className?: string;
}) {
  return (
    <label
      onClick={(e) => e.stopPropagation()}
      className={`-m-2 grid shrink-0 cursor-pointer place-items-center p-2 ${className}`}
    >
      <input
        type="checkbox"
        checked={ticked}
        onChange={onTick}
        aria-label={label}
        className="size-4 cursor-pointer accent-primary"
      />
    </label>
  );
}

/** The bar that follows a selection: what is picked, and what can be done with it. */
export function SelectionBar({ label, children }: { label: string; children: ReactNode }) {
  return (
    // Above the phone's tab bar, which owns the bottom edge.
    <div className="fixed inset-x-0 bottom-24 z-40 flex justify-center px-4 sm:bottom-6">
      <div
        role="toolbar"
        aria-label={label}
        className="card-elevated flex items-center gap-2 !bg-card py-2 pl-4 pr-2 text-sm shadow-lg"
      >
        {children}
      </div>
    </div>
  );
}

/** While picking, a card carries a tick and a ring. Otherwise it is left exactly as it was. */
export function Pickable({
  on,
  ticked,
  label,
  onTick,
  tickAt = "left-3 top-3",
  children,
}: {
  /** The corner the tick sits in: whichever the card leaves free. */
  tickAt?: string;
  on: boolean;
  ticked: boolean;
  label: string;
  onTick: () => void;
  children: ReactNode;
}) {
  if (!on) return <>{children}</>;
  return (
    <div className={cn("relative grid min-w-0 rounded-3xl", ticked && "ring-2 ring-primary")}>
      {children}
      <Tick
        label={label}
        ticked={ticked}
        onTick={onTick}
        className={cn(
          "!absolute z-10 drop-shadow-md [&>input]:size-5 [&>input]:[color-scheme:light]",
          tickAt,
        )}
      />
    </div>
  );
}
