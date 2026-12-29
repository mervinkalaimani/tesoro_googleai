import type { ReactNode } from "react";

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
