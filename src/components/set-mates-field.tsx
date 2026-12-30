import { Check } from "lucide-react";

import { CarThumb } from "@/components/car-thumb";
import { Field, IosCard, useIosForm } from "@/components/form-parts";
import { IosGroup, IosPicker, IosRow } from "@/components/ios-field";
import { Combobox } from "@/components/ui/combobox";
import { carNumberOf } from "@/lib/car-subline";
import { makeBlankCar } from "@/lib/cars-store";
import { catalogCarToDiecast, type CatalogCar } from "@/lib/catalog";
import type { SetMate } from "@/lib/catalog-set";
import type { Diecast } from "@/lib/types";
import { cn } from "@/lib/utils";

/**
 * The set's other cars as new rows: the first car's seller, dates, status and Case / Mix, and the
 * same discount on each one's own price. `iso` is a wishlist add, which has no price yet.
 */
export function setMateCars(first: Diecast, picks: CatalogCar[], iso = false): Diecast[] {
  const ratio = first.mrp > 0 ? first.spent / first.mrp : 1;
  return picks.map((entry): Diecast => {
    const cost = iso ? 0 : Math.round((Number(entry.mrp) || 0) * ratio) || first.spent;
    const paid = first.payment === "Paid" ? cost : 0;
    return {
      ...makeBlankCar(),
      ...catalogCarToDiecast(entry),
      id: "",
      catalogId: entry.car_id,
      caseNumber: first.caseNumber,
      spent: cost,
      mrp: Number(entry.mrp) || 0,
      payment: first.payment,
      paid,
      balance: Math.max(0, cost - paid),
      seller: first.seller,
      status: first.status,
      orderDate: first.orderDate,
      orderMonth: first.orderMonth,
      expectedDate: first.expectedDate,
      date: first.date,
      month: first.month,
    };
  });
}

/**
 * The rest of the set this car comes in, offered while you add it.
 *
 * A Premium is one of five on a card back, and a Mini GT drop is one of a
 * dated batch: when you buy one you have usually bought the others, and the
 * catalogue already knows who they are. Tick the ones that came with it and
 * they are added alongside, under the same seller, dates and status. What ties
 * them together afterwards is the Case / Mix, which is the field the app
 * already has for "which carton, which set".
 */
export function SetMatesField({
  label,
  mates,
  picked,
  onChange,
  owned,
  mark,
  onMark,
  markOptions,
}: {
  /** The set's name, e.g. "Car Culture · Power Trip". */
  label: string;
  mates: SetMate[];
  /** The catalogue ids ticked. */
  picked: string[];
  onChange: (ids: string[]) => void;
  /** Catalogue ids already in your collection, upper-case. */
  owned: Set<string>;
  /** The Case / Mix every car in the set will carry. */
  mark: string;
  onMark: (v: string) => void;
  markOptions: string[];
}) {
  const chosen = new Set(picked);
  const toggle = (id: string) =>
    onChange(chosen.has(id) ? picked.filter((p) => p !== id) : [...picked, id]);
  // "All" leaves out what you already own: a second copy is a decision, not a default.
  const have = (m: SetMate) => m.ids.some((id) => owned.has(id.toUpperCase()));
  const fresh = mates.filter((m) => !have(m)).map((m) => m.car.car_id);
  const ios = useIosForm();
  const allFresh = fresh.length > 0 && fresh.every((id) => chosen.has(id));

  return (
    <div className={cn("space-y-3", ios && "space-y-4")}>
      <div className={cn("flex items-center justify-between gap-3", ios && "px-4")}>
        <p className="min-w-0 truncate text-sm font-medium">{label}</p>
        {fresh.length > 0 && (
          <button
            type="button"
            className="shrink-0 text-xs font-medium text-primary"
            onClick={() => onChange(allFresh ? [] : fresh)}
          >
            {allFresh ? "Clear" : "Select all"}
          </button>
        )}
      </div>

      <ul className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/70 bg-card">
        {mates.map((m) => {
          const id = m.car.car_id;
          const on = chosen.has(id);
          const car = catalogCarToDiecast(m.car);
          const line = [carNumberOf(car), m.car.assortment].filter(Boolean).join(" · ");
          return (
            <li key={id}>
              <button
                type="button"
                role="checkbox"
                aria-checked={on}
                onClick={() => toggle(id)}
                className="flex min-h-14 w-full items-center gap-3 px-3 py-2 text-left"
              >
                <CarThumb
                  car={car}
                  className="size-10 shrink-0 overflow-hidden rounded-lg border border-border/60 bg-white"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px]">{car.name}</span>
                  {line && (
                    <span className="block truncate text-xs text-muted-foreground">{line}</span>
                  )}
                </span>
                {have(m) && (
                  <span className="shrink-0 text-xs text-muted-foreground">In your collection</span>
                )}
                <span
                  className={cn(
                    "grid size-5 shrink-0 place-items-center rounded-full border",
                    on
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-input bg-background",
                  )}
                >
                  {on && <Check className="size-3" strokeWidth={3} />}
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      {ios ? (
        <IosCard>
          <Field label="Case / Mix">
            <Combobox
              clearable
              value={mark}
              onChange={onMark}
              options={markOptions}
              placeholder={label}
              searchPlaceholder="Search cases, or type a new one…"
              ariaLabel="Case or mix for the set"
            />
          </Field>
        </IosCard>
      ) : (
        // Outside the full form the card above clips its own label, so this is a plain row.
        <IosGroup>
          <IosRow label="Case / Mix">
            <IosPicker
              label="Case or mix"
              value={mark}
              onChange={onMark}
              options={markOptions.map((v) => ({ value: v, label: v }))}
              placeholder={label}
              allowNew
              clearable
            />
          </IosRow>
        </IosGroup>
      )}
      <p className={cn("text-xs text-muted-foreground", ios && "px-4")}>
        {picked.length > 0
          ? `Each ticked car is added with this car's seller, dates and status, at the same discount on its own price. The set is marked "${mark.trim() || label}" on all ${picked.length + 1}.`
          : "Tick the ones that came with this car and they are added together."}
      </p>
    </div>
  );
}
