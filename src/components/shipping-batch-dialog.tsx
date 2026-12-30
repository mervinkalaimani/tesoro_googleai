import { useState, useMemo, useEffect, useRef } from "react";
import {
  Truck,
  Clock,
  CheckCircle2,
  Car,
  Package,
  AlertCircle,
  Loader2,
  Plus,
  Search,
  Sparkles,
  X,
  ChevronDown,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { IosGroup, IosInput, IosPicker, IosRow } from "@/components/ios-field";
import { CarFormDialog } from "@/components/car-form-dialog";
import { CarLinkField } from "@/components/car-link-field";
import { makeBlankCar, useCars, useCarsActions, type ShippingBatchUpdates } from "@/lib/cars-store";
import { deriveMonth, toDateInputValue } from "@/lib/date-utils";
import { DELIVERY_PARTNER_NAMES } from "@/lib/tracking";
import { TrackingLink } from "@/components/tracking-link";
import { cn } from "@/lib/utils";
import { inrFull, inrPriceFull } from "@/lib/format";
import { CarThumb } from "@/components/car-thumb";
import { carNumberOf } from "@/lib/car-subline";
import {
  STATUSES,
  iconFor,
  isInHand,
  isIso,
  normaliseStatus,
  statusLabel,
  type Status,
} from "@/lib/status";
import type { Diecast } from "@/lib/types";
import { carSubLine, carSubLineParts } from "@/lib/car-subline";
import { useCatalog } from "@/lib/catalog-store";
import { catalogCarToCatalogueCar, catalogMatches, type CatalogCar } from "@/lib/catalog";

/** The way an order goes, left to right. On Hold is not a step, so it ends the line. */
const FLOW_ORDER: Status[] = ["ISO", "PO", "Ordered", "In Transit", "In Hand"];

export interface ShippingBatchDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialShippingId?: string;
  allowedShippingIds?: string[];
  /**
   * Where the dialog starts, not where it is stuck. A caller scoped to a list of
   * in-transit shipments opens with delivered cars hidden; the checkbox inside
   * lets the person reach them anyway. It used to be a hard exclusion, which is
   * why a batch that had already arrived could not be corrected at all.
   */
  excludeAvailable?: boolean;
  onUpdated?: (count: number, shippingId: string) => void;
  /**
   * Which ID this dialog batches by. A shipping ID is the parcel a car arrives
   * in; an order ID is the purchase it came from. Same dialog, same controls —
   * only the field it groups and writes changes, so a car's order can be opened
   * and edited exactly the way its shipment already could.
   */
  idField?: "shippingId" | "orderId" | "id";
  /** Two or more orders, or with idField "id" any cars, to edit together. */
  ids?: string[];
}

export function ShippingBatchDialog({
  open,
  onOpenChange,
  initialShippingId = "",
  allowedShippingIds,
  excludeAvailable = false,
  onUpdated,
  idField = "shippingId",
  ids,
}: ShippingBatchDialogProps) {
  const cars = useCars();
  const { catalog } = useCatalog();
  const { updateCarsByShippingId, bulkUpdateCars } = useCarsActions();
  const idLabel = idField === "orderId" ? "Order ID" : "Shipping ID";
  // Opened from an order's own card: it edits that order, with nothing to pick.
  // Several orders ticked on the page are edited as one batch: nothing to pick, and nothing is
  // pre-filled, so only what is typed here is written to them.
  const byCar = idField === "id";
  const many = (ids?.length ?? 0) > (byCar ? 0 : 1);
  const [newSeller, setNewSeller] = useState("");
  const [newSpent, setNewSpent] = useState("");
  const [newMrp, setNewMrp] = useState("");
  const locked = many || initialShippingId.trim() !== "";

  const [selectedShippingId, setSelectedShippingId] = useState(initialShippingId);
  const [customShippingId, setCustomShippingId] = useState("");
  const [useCustom, setUseCustom] = useState(false);
  const [hideDelivered, setHideDelivered] = useState(excludeAvailable);

  const [newExpectedDate, setNewExpectedDate] = useState("");
  // Pre-filled from the order; only written when it differs from what was
  // loaded, so opening and saving an order never flattens cars that were placed
  // on different days into one.
  const [newOrderDate, setNewOrderDate] = useState("");
  const [loadedOrderDate, setLoadedOrderDate] = useState("");
  const [newTransitInfo, setNewTransitInfo] = useState("");
  /** Whether this update also marks every car in the order paid or unpaid. */
  const [newPayment, setNewPayment] = useState<"keep" | "settle" | "clear" | "partial">("keep");
  /** For a part payment: what has been paid on the whole order. */
  const [partialAmount, setPartialAmount] = useState("");
  // The status the order is on now, and the one picked. Only a different pick is written.
  const [loadedStatus, setLoadedStatus] = useState("");
  const [newStatus, setNewStatus] = useState("");
  /** The backward move that has had its first press. */
  const [confirmedBack, setConfirmedBack] = useState("");
  const statusChanged = newStatus !== "" && newStatus !== loadedStatus;
  // A note typed here is written to every car in the order; left empty, notes stay as they are.
  const updateTransitInfo = newTransitInfo.trim() !== "";
  const [newPartner, setNewPartner] = useState("");
  const [newTrackingId, setNewTrackingId] = useState("");
  const [updateTracking, setUpdateTracking] = useState(false);

  // Cars queued to join this order — ISO rows picked below, held until Apply so
  // they take the same expected date and courier as everything else in it.
  const [pendingCars, setPendingCars] = useState<Diecast[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState("");
  // The seed is built once, when the wizard opens, and held: rebuilding it per
  // render would hand the form a new blank car — and a new id — every keystroke.
  const [newCarSeed, setNewCarSeed] = useState<Diecast | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [successMessage, setSuccessMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [carsAccordionOpen, setCarsAccordionOpen] = useState(false);

  // Showing delivered cars also lifts the caller's shipping-ID restriction:
  // that list was drawn from the same in-transit rows, so leaving it in place
  // would tick the box and still show nothing.
  const scopedIds = hideDelivered ? allowedShippingIds : undefined;

  // Gather unique shipping IDs with car counts and metadata
  const shippingIdStats = useMemo(() => {
    const map = new Map<string, { count: number; sellers: Set<string>; statuses: Set<string> }>();
    for (const car of cars) {
      if (hideDelivered && isInHand(car.status)) {
        continue;
      }
      const id = (car[idField] || "").trim();
      if (!id) continue;
      if (
        scopedIds &&
        !scopedIds.some((allowed) => allowed.trim().toLowerCase() === id.toLowerCase())
      ) {
        continue;
      }
      const existing = map.get(id) || {
        count: 0,
        sellers: new Set<string>(),
        statuses: new Set<string>(),
      };
      existing.count += 1;
      if (car.seller) existing.sellers.add(car.seller);
      if (car.status) existing.statuses.add(car.status);
      map.set(id, existing);
    }
    return Array.from(map.entries())
      .map(([id, stats]) => ({
        id,
        count: stats.count,
        sellers: Array.from(stats.sellers).slice(0, 2).join(", "),
        statuses: Array.from(stats.statuses),
      }))
      .sort((a, b) => a.id.localeCompare(b.id));
    // idField belongs here: this dialog stays mounted across opens, so without
    // it a second visit in the other mode would offer the first mode's groups.
  }, [cars, scopedIds, hideDelivered, idField]);

  // Reopening starts from the caller's scope again, whatever the last visit
  // left the checkbox on.
  useEffect(() => {
    if (open) setHideDelivered(excludeAvailable);
  }, [open, excludeAvailable]);

  // Synchronize when initialShippingId changes or dialog opens
  useEffect(() => {
    if (open) {
      setSuccessMessage("");
      setErrorMessage("");
      if (initialShippingId && initialShippingId.trim()) {
        const found = shippingIdStats.some(
          (s) => s.id.toLowerCase() === initialShippingId.trim().toLowerCase(),
        );
        if (found) {
          setSelectedShippingId(initialShippingId.trim());
          setUseCustom(false);
        } else if (!scopedIds) {
          setCustomShippingId(initialShippingId.trim());
          setUseCustom(true);
        } else if (shippingIdStats.length > 0) {
          setSelectedShippingId(shippingIdStats[0].id);
          setUseCustom(false);
        }
      } else if (shippingIdStats.length > 0) {
        // If current selection is not in list, select the first one
        if (!shippingIdStats.some((s) => s.id === selectedShippingId)) {
          setSelectedShippingId(shippingIdStats[0].id);
        }
        setUseCustom(false);
      } else {
        setSelectedShippingId("");
      }
    }
  }, [open, initialShippingId, shippingIdStats, selectedShippingId, scopedIds]);

  const activeShippingId = many
    ? ids!.join(", ")
    : useCustom
      ? customShippingId.trim()
      : selectedShippingId.trim();

  // The cars this dialog is about — and, because the same rule is handed to the
  // store on apply, exactly the cars that will be written.
  const matchedCars = useMemo(() => {
    if (!activeShippingId) return [];
    const wanted = new Set((many ? ids! : [activeShippingId]).map((id) => id.toLowerCase()));
    return cars.filter((c) => {
      if (hideDelivered && isInHand(c.status)) {
        return false;
      }
      return wanted.has((c[idField] || "").trim().toLowerCase());
    });
  }, [cars, activeShippingId, hideDelivered, idField, many, ids]);

  // What the ticked cars hold now, shown in the empty fields: typing is still what writes.
  const sellers = new Set(matchedCars.map((c) => (c.seller || "").trim()));
  const sellerNow =
    sellers.size > 1 ? `Mixed · ${sellers.size} sellers` : [...sellers][0] || "Not set";
  const priceNow = (key: "spent" | "mrp") => {
    const values = matchedCars.map((c) => Number(c[key]) || 0);
    // Cost is masked when "Hide cost information" is on; MRP is not the person's own price.
    const money = key === "spent" ? inrFull : inrPriceFull;
    const low = Math.min(...values);
    const high = Math.max(...values);
    if (low !== high) return `Mixed · ${money(low)} to ${money(high)}`;
    return low ? `${money(low)} each` : "Not set";
  };

  // Pre-fill from whatever the batch already carries, but only when the batch
  // itself changes. Keyed on matchedCars it re-ran on every background refresh —
  // a new array identity every 15 seconds — and wiped what was half typed.
  const matchedRef = useRef(matchedCars);
  matchedRef.current = matchedCars;
  useEffect(() => {
    const batch = matchedRef.current;
    if (batch.length === 0) return;
    const first = <K extends keyof Diecast>(key: K) =>
      many ? undefined : batch.map((c) => c[key]).find((v) => Boolean(v));

    setNewExpectedDate(toDateInputValue(String(first("expectedDate") ?? "")));
    const placed = toDateInputValue(String(first("orderDate") ?? ""));
    setNewOrderDate(placed);
    setLoadedOrderDate(placed);
    setNewTransitInfo("");
    // Payment is never carried from one order, or one visit, to the next.
    setNewPayment("keep");
    setPartialAmount("");
    // Across several orders a status is only "current" when every car has it.
    const statuses = new Set(batch.map((c) => normaliseStatus(c.status)));
    const current = many
      ? statuses.size === 1
        ? [...statuses][0]
        : ""
      : normaliseStatus(String(first("status") ?? ""));
    setLoadedStatus(current);
    setNewStatus(current);
    setNewPartner(String(first("deliveryPartner") ?? ""));
    setNewTrackingId(String(first("trackingId") ?? ""));
  }, [activeShippingId, hideDelivered, open, many]);

  // A queue belongs to one order and one visit: switching batches, or reopening
  // the dialog, must not quietly carry cars into somewhere they were never
  // meant to go.
  useEffect(() => {
    setPendingCars([]);
    setNewSeller("");
    setNewSpent("");
    setNewMrp("");
    setPickerOpen(false);
    setPickerQuery("");
    setNewCarSeed(null);
    setCarsAccordionOpen(false);
    setConfirmedBack("");
  }, [activeShippingId, open]);

  // Tiles: any status the order is on that is not a known step leads the line, so
  // staying put is still a choice.
  const statusFlow: Status[] = [
    ...(STATUSES as readonly Status[]).filter((s) => s !== "On Hold" && !FLOW_ORDER.includes(s)),
    ...FLOW_ORDER,
  ];
  const statusTiles: Status[] = [...statusFlow, "On Hold"];

  // Going back a step rewrites every car in the order, so it takes a second press.
  const movesBack =
    statusChanged &&
    statusFlow.indexOf(newStatus as Status) >= 0 &&
    matchedCars.some(
      (c) =>
        statusFlow.indexOf(newStatus as Status) <
        statusFlow.indexOf(normaliseStatus(c.status) as Status),
    );

  const orderDateChanged = Boolean(newOrderDate) && newOrderDate !== loadedOrderDate;

  /** The row the order's own details are read from when filling gaps. */
  const template = matchedCars[0] as Diecast | undefined;

  /**
   * What you can put in the order: your own ISO entries first, then the rest of
   * the catalogue.
   *
   * The ISO list used to be the only way in, which meant a car you had simply
   * forgotten to log could not be added without retyping the batch ID by hand.
   * The two are one list because from here they are the same question — which
   * car — and they differ only in what happens next: an ISO row already exists
   * and joins the order, a catalogue entry has to be bought first.
   */
  const isoCandidates = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase();
    const queued = new Set(pendingCars.map((c) => c.id));
    return cars
      .filter((c) => isIso(c.status) && !queued.has(c.id))
      .filter((c) => {
        if (!q) return true;
        return [c.name, c.make, c.model, c.variant, c.brand, c.series, c.carNumber]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
          .includes(q);
      })
      .slice(0, 50);
  }, [cars, pickerQuery, pendingCars]);

  const catalogCandidates = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase();
    // Unfiltered, the whole catalogue is 1,400 rows of nothing you asked for.
    if (q.length < 2) return [];
    // Any field, every word of the query: the colour, the year, the car number
    // and the ID find a casting as readily as its name does.
    const words = q.split(/\s+/).filter(Boolean);
    const already = new Set(
      isoCandidates.map((c) => (c.catalogId || "").toUpperCase()).filter(Boolean),
    );
    const out: CatalogCar[] = [];
    for (const c of catalog) {
      if (already.has(c.car_id.toUpperCase())) continue;
      if (catalogMatches(c, words)) out.push(c);
      if (out.length >= 25) break;
    }
    return out;
  }, [catalog, pickerQuery, isoCandidates]);

  /**
   * What a car joining this order inherits: the batch ID, the status the order
   * is moving to, and the dates and courier being set alongside it. Anything the
   * car already knows — its own seller, its own order date — is kept.
   */
  const joinOrder = (car: Diecast): Diecast => {
    const status = statusChanged ? newStatus : template?.status || car.status;
    const expected = newExpectedDate || template?.expectedDate || car.expectedDate || "";
    const partner = updateTracking
      ? newPartner.trim()
      : template?.deliveryPartner || car.deliveryPartner || "";
    const trackingId = updateTracking
      ? newTrackingId.trim()
      : template?.trackingId || car.trackingId || "";
    const note = updateTransitInfo
      ? newTransitInfo.trim()
      : template?.transitInfo || car.transitInfo || "";
    const orderDate =
      (orderDateChanged ? newOrderDate : "") ||
      car.orderDate ||
      template?.orderDate ||
      new Date().toISOString().slice(0, 10);
    // Only a delivered car has an arrival date; everything else carries the
    // estimate in expectedDate alone.
    const arrivedOn = isInHand(status) ? expected || car.date || orderDate : "";

    return {
      ...car,
      status,
      // Whichever ID this dialog is grouping by. A car joining an order takes
      // that order's ID; its shipping ID is then derived as usual.
      [idField]: activeShippingId,
      seller: car.seller || template?.seller || "",
      orderDate,
      orderMonth: deriveMonth(orderDate) || car.orderMonth,
      expectedDate: expected,
      deliveryPartner: partner || undefined,
      trackingId: trackingId || undefined,
      transitInfo: note,
      date: arrivedOn,
      month: arrivedOn ? deriveMonth(arrivedOn) || car.month : "",
    };
  };

  /** Seeds the add-a-car wizard with everything the order already knows. */
  const seedNewCar = (): Diecast =>
    joinOrder({ ...makeBlankCar(), status: template?.status || "In Transit" });

  /**
   * The same seed with a casting already chosen, so the wizard opens on step two
   * with nothing left to answer but what this copy cost. What you paid starts at
   * the retail price, the way picking a catalogue entry does everywhere else.
   */
  const seedFromCatalog = (c: CatalogCar): Diecast => {
    const fields = catalogCarToCatalogueCar(c);
    return joinOrder({
      ...makeBlankCar(),
      ...fields,
      mrp: Number(fields.mrp) || 0,
      spent: Number(fields.mrp) || 0,
      status: template?.status || "In Transit",
    });
  };

  /** Everything this Apply would write: the batch, plus anything joining it. */
  const affected = matchedCars.length + pendingCars.length;

  const handleQuickDate = (offsetDays: number) => {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    setNewExpectedDate(d.toISOString().slice(0, 10));
  };

  const handleApply = async () => {
    if (!activeShippingId) {
      setErrorMessage(`Please select or enter ${idField === "orderId" ? "an" : "a"} ${idLabel}.`);
      return;
    }
    if (matchedCars.length === 0 && pendingCars.length === 0) {
      setErrorMessage(`No cars found matching ${idLabel} "${activeShippingId}".`);
      return;
    }
    const changesFields =
      statusChanged ||
      newPayment !== "keep" ||
      orderDateChanged ||
      Boolean(newExpectedDate) ||
      updateTransitInfo ||
      updateTracking ||
      Boolean(newSeller) ||
      Boolean(newSpent) ||
      Boolean(newMrp);
    if (!changesFields && pendingCars.length === 0) {
      setErrorMessage(
        "Please choose at least one field to change (Status, Order Date, Expected Date, Tracking, or Notes), or add a car to this order.",
      );
      return;
    }

    if (newPayment === "partial" && !(Number(partialAmount) > 0)) {
      setErrorMessage("Enter how much has been paid so far, or pick Pending or Paid.");
      return;
    }

    if (movesBack && confirmedBack !== newStatus) {
      setConfirmedBack(newStatus);
      return;
    }

    setIsSubmitting(true);
    setErrorMessage("");

    try {
      const updates: ShippingBatchUpdates = {};
      if (statusChanged) updates.status = newStatus;
      if (newPayment === "partial") updates.payment = { partial: Number(partialAmount) || 0 };
      else if (newPayment !== "keep") updates.payment = newPayment;
      if (orderDateChanged) {
        updates.orderDate = newOrderDate;
      }
      if (newExpectedDate) {
        updates.expectedDate = newExpectedDate;
      }
      if (newSeller) updates.seller = newSeller;
      if (newSpent) updates.spent = Number(newSpent) || 0;
      if (newMrp) updates.mrp = Number(newMrp) || 0;
      if (updateTransitInfo) {
        updates.transitInfo = newTransitInfo;
      }
      if (updateTracking) {
        updates.deliveryPartner = newPartner;
        updates.trackingId = newTrackingId;
      }

      // Joiners are written first, and written whole: they need the order's ID
      // before a batch update could ever find them, and the fields the form is
      // setting are applied to them here rather than in a second pass.
      const joined = pendingCars.map(joinOrder);
      if (joined.length) bulkUpdateCars(joined);

      // bulkUpdateCars takes whole Diecast rows, not (ids, patch): calling it
      // that way passed an array of id strings as the cars and dropped the
      // updates entirely, which is why saved changes never reached the table.
      //
      // The scope goes with it so the store writes the same set this dialog
      // counted, rather than every car sharing the ID.
      const count = changesFields
        ? await updateCarsByShippingId(many ? ids! : activeShippingId, updates, {
            excludeAvailable: hideDelivered,
            idField,
            label: many ? `updating ${matchedCars.length} cars` : undefined,
          })
        : 0;
      const total = count + joined.length;
      setSuccessMessage(
        joined.length
          ? `Added ${joined.length} car${joined.length === 1 ? "" : "s"} to "${activeShippingId}"${
              count ? ` and updated ${count} more` : ""
            }.`
          : byCar
            ? `Updated ${count} car${count === 1 ? "" : "s"}.`
            : `Successfully updated ${count} car${count === 1 ? "" : "s"} in ${idLabel.toLowerCase()} "${activeShippingId}".`,
      );
      setPendingCars([]);
      onUpdated?.(total, activeShippingId);

      setTimeout(() => {
        onOpenChange(false);
      }, 1400);
    } catch (err) {
      setErrorMessage((err as Error)?.message || "Failed to update cars.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Two columns from lg, like the edit-car dialog: what you are changing
          on the left, the order it will be applied to on the right. They used
          to be stacked, with the cars folded away behind a "View cars" toggle —
          so the one thing that told you whether you had the right batch was the
          one thing not on screen. */}
      {/* Dressed like Update status: the same dialog frame, the same header
          chip, the same borders and type sizes. Only the contents differ. */}
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl lg:max-w-5xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span className="grid size-6 shrink-0 place-items-center rounded-md bg-sky-500/15 text-sky-500">
              <Truck className="size-3.5" />
            </span>
            {byCar
              ? `Update ${ids!.length} car${ids!.length === 1 ? "" : "s"}`
              : many
                ? `Update ${ids!.length} orders`
                : "Update order"}
          </DialogTitle>
          <DialogDescription>
            {byCar ? (
              "Change their status, seller, cost, MRP, dates, payment, tracking and notes. Only what you change is written."
            ) : locked ? (
              <>
                Move <span className="font-mono text-foreground">{activeShippingId}</span> to a new
                status, change its dates, tracking and notes across every car in{" "}
                {many ? "them. Only what you change is written." : "it, or add cars."}
              </>
            ) : (
              <>
                Pick {idField === "orderId" ? "an order ID" : "a shipping ID"} to change its status,
                dates, tracking and notes across every car in it — or add cars to the order.
              </>
            )}
          </DialogDescription>
        </DialogHeader>

        {successMessage ? (
          <div className="my-6 flex flex-col items-center justify-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-6 text-center text-emerald-600 animate-in fade-in zoom-in-95 dark:text-emerald-400">
            <CheckCircle2 className="size-8" />
            <p className="text-sm font-semibold">{successMessage}</p>
          </div>
        ) : (
          <div className="space-y-4 py-2 text-sm">
            {errorMessage && (
              <p className="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                <AlertCircle className="size-4 shrink-0" />
                {errorMessage}
              </p>
            )}

            {/* Explicit grid placement rather than reordered markup: the order
                on a phone is still the order you work in — pick the batch, see
                what is in it, then say what changes. On a desktop the cars move
                to a rail on the right and stay visible for both halves. */}
            <div className="grid gap-4 lg:grid-cols-2 lg:grid-rows-[auto_1fr]">
              {/* Batch selector — shipping ID or order ID, per idField. */}
              {!locked && (
                <div className="space-y-1.5 lg:col-start-1 lg:row-start-1">
                  <IosGroup>
                    <IosRow label={idLabel}>
                      {useCustom ? (
                        <IosInput
                          label={idLabel}
                          placeholder={
                            idField === "orderId" ? "e.g. FIRY-2026-06-001" : "e.g. FIRY/02"
                          }
                          value={customShippingId}
                          onChange={setCustomShippingId}
                        />
                      ) : (
                        <IosPicker
                          label={idLabel}
                          placeholder="Select"
                          value={selectedShippingId}
                          onChange={setSelectedShippingId}
                          options={shippingIdStats.map((item) => ({
                            value: item.id,
                            label: `${item.id} (${item.count} car${item.count === 1 ? "" : "s"}${item.sellers ? ` · ${item.sellers}` : ""})`,
                          }))}
                        />
                      )}
                    </IosRow>
                    {/* Delivered cars were previously filtered out with no way back,
                    so a batch that had already arrived could not be corrected. */}
                    <IosRow label="Include delivered cars">
                      <Switch
                        checked={!hideDelivered}
                        onCheckedChange={(v) => setHideDelivered(!v)}
                      />
                    </IosRow>
                  </IosGroup>
                  {!allowedShippingIds && (
                    <button
                      type="button"
                      onClick={() => setUseCustom(!useCustom)}
                      className="px-1 text-xs text-primary hover:underline"
                    >
                      {useCustom ? "Choose from list" : "+ Enter custom ID"}
                    </button>
                  )}
                </div>
              )}

              {locked && !byCar && activeShippingId && (
                <div className="flex items-center gap-1.5 lg:col-start-1 lg:row-start-1">
                  <Package className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 truncate text-base font-semibold text-foreground">
                    {matchedCars.length} car{matchedCars.length === 1 ? "" : "s"} in{" "}
                    <span className="font-mono text-primary">{activeShippingId}</span>
                  </span>
                </div>
              )}

              {/* THE ORDER ITSELF — what is in it, and how to put more in.
                A rail on the right from lg, the way the edit-car dialog keeps
                the record beside the fields. */}
              {activeShippingId && (
                <aside className="space-y-2 self-start rounded-xl border border-border bg-muted/40 p-3 lg:col-start-2 lg:row-span-2 lg:row-start-1">
                  {/* A car joins one order, so there is nowhere to add it with several ticked. */}
                  {!many && (
                    <>
                      {/* Adding to the order comes first, above the list. It is the
                    thing you came here to do that the list cannot do for you,
                    and at the bottom of a panel of fourteen cars it was below
                    the fold on every screen.

                    An order grows: a car you forgot, or one you had been hunting
                    for and have now actually bought, had no way in short of
                    editing it and retyping the batch ID by hand. */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="mr-auto text-xs text-muted-foreground">Add a car</span>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 gap-1 px-2 text-xs"
                          onClick={() => setPickerOpen((v) => !v)}
                        >
                          <Sparkles className="size-3" />
                          From Catalogue
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 gap-1 px-2 text-xs"
                          onClick={() => setNewCarSeed(seedNewCar())}
                        >
                          <Plus className="size-3" />
                          Add New
                        </Button>
                      </div>

                      {/* A link to the car's page: the wizard opens with what it read. */}
                      <CarLinkField
                        onFound={({ fields, imageUrl }) =>
                          setNewCarSeed({
                            ...seedNewCar(),
                            ...fields,
                            mrp: Number(fields.mrp) || 0,
                            spent: Number(fields.mrp) || 0,
                            expectedDate: fields.expectedDate ?? "",
                            ...(imageUrl ? { imageUrl } : {}),
                          })
                        }
                      />

                      {pickerOpen && (
                        <div className="space-y-1.5 rounded-lg border border-border bg-background p-2">
                          <div className="relative">
                            <Search className="pointer-events-none absolute left-2 top-1/2 size-3 -translate-y-1/2 text-muted-foreground" />
                            <Input
                              value={pickerQuery}
                              onChange={(e) => setPickerQuery(e.target.value)}
                              placeholder="Search the catalogue…"
                              className="h-8 pl-7 text-xs"
                              autoComplete="off"
                            />
                          </div>
                          <div className="max-h-40 space-y-1 overflow-y-auto pr-1">
                            {/* Your own ISO entries lead, because one of them being
                          the car you just bought is the likeliest reason you
                          opened this — and because picking one updates the row
                          you already have instead of filing a second. */}
                            {isoCandidates.map((car) => (
                              <button
                                key={car.id}
                                type="button"
                                onClick={() => setPendingCars((prev) => [...prev, car])}
                                className="flex w-full items-center justify-between gap-2 rounded bg-muted/40 px-2 py-1.5 text-left text-xs hover:bg-muted"
                              >
                                {/* Name on its own line, brand and series under it:
                              side by side this row was wider than a phone and
                              the name was the half that got truncated. */}
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate font-medium text-foreground">
                                    {car.name || `${car.make} ${car.model}`.trim() || "Unnamed car"}
                                  </span>
                                  {carSubLineParts(car).length > 0 && (
                                    <span className="block truncate text-xs text-muted-foreground">
                                      {carSubLine(car)}
                                    </span>
                                  )}
                                </span>
                                <span className="shrink-0 rounded-full bg-primary/15 px-1.5 py-0.5 text-xs font-bold uppercase tracking-wide text-primary">
                                  Wishlist
                                </span>
                                <Plus className="size-3 shrink-0 text-muted-foreground" />
                              </button>
                            ))}
                            {/* Everything else. Picking one opens the wizard rather
                          than queueing a row: the catalogue says what the car
                          is, not what you paid for it. */}
                            {catalogCandidates.map((c) => (
                              <button
                                key={c.car_id}
                                type="button"
                                onClick={() => setNewCarSeed(seedFromCatalog(c))}
                                className="flex w-full items-center justify-between gap-2 rounded bg-muted/40 px-2 py-1.5 text-left text-xs hover:bg-muted"
                              >
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate font-medium text-foreground">
                                    {c.name || `${c.make} ${c.model}`.trim() || "Unnamed casting"}
                                  </span>
                                  <span className="block truncate text-xs text-muted-foreground">
                                    {carSubLine(catalogCarToCatalogueCar(c))}
                                  </span>
                                </span>
                                <Plus className="size-3 shrink-0 text-muted-foreground" />
                              </button>
                            ))}
                            {isoCandidates.length === 0 && catalogCandidates.length === 0 && (
                              <p className="px-1 py-2 text-center text-xs text-muted-foreground">
                                {pickerQuery.trim().length >= 2
                                  ? "Nothing on your wishlist or in the catalogue matches that."
                                  : "Type a name to search — your wishlist shows first."}
                              </p>
                            )}
                          </div>
                        </div>
                      )}
                    </>
                  )}

                  {pendingCars.length > 0 && (
                    <div className="space-y-1 rounded-lg border border-emerald-500/30 bg-emerald-500/[0.07] p-2">
                      <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                        Joining on save — takes this order&apos;s status, dates and courier
                      </p>
                      {pendingCars.map((car) => (
                        <div
                          key={car.id}
                          className="flex items-center justify-between gap-2 rounded bg-background/60 px-2 py-1 text-xs"
                        >
                          <span className="min-w-0 truncate font-medium text-foreground">
                            {car.name || `${car.make} ${car.model}`.trim() || "Unnamed car"}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setPendingCars((prev) => prev.filter((c) => c.id !== car.id))
                            }
                            aria-label={`Remove ${car.name || "car"} from this order`}
                            className="grid size-5 shrink-0 place-items-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
                          >
                            <X className="size-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Mobile Accordion Toggle for Cars List (Closed by default on mobile) */}
                  <button
                    type="button"
                    onClick={() => setCarsAccordionOpen((v) => !v)}
                    className="flex w-full items-center justify-between rounded-lg border border-border bg-background/80 px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted lg:hidden"
                  >
                    <span className="flex items-center gap-1.5">
                      <Package className="size-3.5 text-muted-foreground" />
                      <span>
                        {matchedCars.length} car{matchedCars.length === 1 ? "" : "s"} in order
                      </span>
                    </span>
                    <span className="flex items-center gap-1 text-xs text-muted-foreground">
                      <span>{carsAccordionOpen ? "Hide list" : "View list"}</span>
                      <ChevronDown
                        className={cn(
                          "size-3.5 transition-transform duration-200",
                          carsAccordionOpen && "rotate-180",
                        )}
                      />
                    </span>
                  </button>

                  <div
                    className={cn(
                      "border-t border-border pt-2",
                      carsAccordionOpen ? "block" : "hidden lg:block",
                    )}
                  >
                    <ul className="grid max-h-[22rem] content-start gap-1.5 overflow-y-auto">
                      {matchedCars.map((car) => (
                        <li
                          key={car.id}
                          className="flex items-center gap-2 rounded bg-background/60 p-1.5 text-xs"
                        >
                          <CarThumb
                            car={car}
                            className="aspect-[4/3] w-14 shrink-0 rounded"
                            fallback={<Car className="size-5 text-muted-foreground" />}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="font-medium text-foreground">
                              {car.name || `${car.make} ${car.model}`.trim() || "Unnamed car"}
                            </div>
                            <div className="mt-0.5 text-xs text-muted-foreground">
                              {[car.brand || car.make, carNumberOf(car), car.assortment]
                                .filter(Boolean)
                                .join(" · ")}
                            </div>
                            {many && (
                              <div className="mt-0.5 text-xs tabular-nums text-muted-foreground">
                                {[
                                  car.seller,
                                  car.spent ? `Paid ${inrFull(car.spent)}` : "",
                                  car.mrp ? `MRP ${inrPriceFull(car.mrp)}` : "",
                                ]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </div>
                            )}
                          </div>
                        </li>
                      ))}
                      {matchedCars.length === 0 && (
                        <li className="px-1 py-3 text-center text-xs text-muted-foreground">
                          Nothing carries this shipping ID yet.
                        </li>
                      )}
                    </ul>
                  </div>
                </aside>
              )}

              {/* Form Updates */}
              <div className="min-w-0 space-y-4 lg:col-start-1 lg:row-start-2">
                {/* Where it is, as tiles in one line in the order an order goes. The steps
                  up to the picked one are outlined; On Hold, which is not a step, ends it. */}
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold">Status</div>
                  <div
                    className="grid gap-1.5"
                    style={{
                      gridTemplateColumns: `repeat(${statusTiles.length}, minmax(0, 1fr))`,
                    }}
                  >
                    {statusTiles.map((s) => {
                      const Icon = iconFor(s);
                      const selected = newStatus === s;
                      const reached =
                        s !== "On Hold" &&
                        statusFlow.indexOf(newStatus as Status) >= statusFlow.indexOf(s);
                      return (
                        <button
                          key={s}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => {
                            setNewStatus(s);
                            // A courier and tracking ID are what an order in transit needs.
                            if (s === "In Transit") setUpdateTracking(true);
                          }}
                          className={`relative flex flex-col items-center justify-center gap-1 rounded-lg border px-1.5 py-2 text-center text-xs font-medium transition-colors ${
                            selected
                              ? "border-primary bg-primary/10 font-semibold text-primary shadow-xs"
                              : reached
                                ? "border-primary/40 bg-background text-foreground hover:bg-muted/60"
                                : "border-border bg-background text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                          }`}
                        >
                          <Icon className="size-3.5 shrink-0" />
                          <span className="leading-tight">
                            {isInHand(s) ? "Delivered" : statusLabel(s)}
                          </span>
                          {s === loadedStatus && (
                            <span className="text-[9px] font-semibold uppercase leading-none tracking-wide text-muted-foreground">
                              Current
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                  {movesBack && (
                    <p role="status" className="text-xs text-amber-700 dark:text-amber-500">
                      This moves {affected} car{affected === 1 ? "" : "s"} back to{" "}
                      {statusLabel(newStatus)}.
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <IosGroup>
                    {many && (
                      <IosRow label="Seller">
                        <IosPicker
                          label="Seller"
                          placeholder={sellerNow}
                          allowNew
                          clearable
                          value={newSeller}
                          onChange={setNewSeller}
                          options={[...new Set(cars.map((c) => (c.seller || "").trim()))]
                            .filter((v) => v && v.toUpperCase() !== "NA" && v !== "—")
                            .sort()
                            .map((v) => ({ value: v, label: v }))}
                        />
                      </IosRow>
                    )}
                    {many &&
                      (
                        [
                          ["Cost paid", newSpent, setNewSpent, "spent"],
                          ["MRP", newMrp, setNewMrp, "mrp"],
                        ] as const
                      ).map(([label, value, set, key]) => (
                        <IosRow key={label} label={label}>
                          <IosInput
                            label={label}
                            inputMode="decimal"
                            placeholder={priceNow(key)}
                            value={value}
                            onChange={(v) => set(v.replace(/[^0-9.]/g, ""))}
                          />
                        </IosRow>
                      ))}
                    <IosRow label="Order date">
                      <div className="flex items-center justify-end gap-2">
                        {orderDateChanged && (
                          <button
                            type="button"
                            onClick={() => setNewOrderDate(loadedOrderDate)}
                            className="shrink-0 text-xs text-primary"
                          >
                            Reset
                          </button>
                        )}
                        <div className="min-w-0 flex-1">
                          <IosInput
                            type="date"
                            label="Order date"
                            value={newOrderDate}
                            onChange={setNewOrderDate}
                          />
                        </div>
                      </div>
                    </IosRow>
                    <IosRow label="Expected date">
                      <div className="flex items-center justify-end gap-2">
                        {newExpectedDate && (
                          <button
                            type="button"
                            onClick={() => setNewExpectedDate("")}
                            className="shrink-0 text-xs text-primary"
                          >
                            Clear
                          </button>
                        )}
                        <div className="min-w-0 flex-1">
                          <IosInput
                            type="date"
                            label="Expected date"
                            value={newExpectedDate}
                            onChange={setNewExpectedDate}
                          />
                        </div>
                      </div>
                    </IosRow>
                  </IosGroup>
                  {/* Quick Date Presets */}
                  <div className="flex flex-wrap items-center gap-1.5 px-1">
                    <Clock className="size-3.5 text-muted-foreground" />
                    {[
                      ["Today", 0],
                      ["+7 days", 7],
                      ["+14 days", 14],
                      ["+1 month", 30],
                    ].map(([label, days]) => (
                      <button
                        key={label}
                        type="button"
                        onClick={() => handleQuickDate(days as number)}
                        className="rounded-full border px-2.5 py-1 text-xs font-medium transition-colors border-border bg-muted/50 text-foreground hover:bg-muted"
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Payment: a group of its own under the dates, a row that opens the choices, and for a part
                    payment the amount paid so far on the whole order. */}
                <div className="space-y-1.5">
                  <IosGroup>
                    <IosRow label="Payment">
                      <IosPicker
                        label="Payment"
                        value={newPayment === "keep" ? "" : newPayment}
                        onChange={(v) => {
                          setNewPayment((v || "keep") as "keep" | "settle" | "clear" | "partial");
                          if (v !== "partial") setPartialAmount("");
                        }}
                        options={[
                          { value: "clear", label: "Pending" },
                          { value: "partial", label: "Partial" },
                          { value: "settle", label: "Paid" },
                        ]}
                        placeholder="Leave as it is"
                        clearable
                      />
                    </IosRow>
                    {newPayment === "partial" && (
                      <IosRow label="Paid so far">
                        <IosInput
                          label="Paid so far"
                          inputMode="decimal"
                          placeholder="₹ paid on the whole order"
                          value={partialAmount}
                          onChange={(v) => setPartialAmount(v.replace(/[^0-9.]/g, ""))}
                        />
                      </IosRow>
                    )}
                  </IosGroup>
                  {newPayment === "partial" && (
                    <p className="px-1 text-xs text-muted-foreground">
                      Shared across the {matchedCars.length} car
                      {matchedCars.length === 1 ? "" : "s"} by what each cost.
                    </p>
                  )}
                </div>

                {/* Delivery partner + tracking ID. Together they are a link, so
                  they are set together or not at all. */}
                <div className="space-y-2">
                  <IosGroup>
                    <IosRow label="Update tracking">
                      <Switch checked={updateTracking} onCheckedChange={setUpdateTracking} />
                    </IosRow>
                    {updateTracking && (
                      <>
                        <IosRow label="Courier">
                          <IosPicker
                            label="Courier"
                            placeholder="Select"
                            allowNew
                            clearable
                            value={newPartner}
                            onChange={setNewPartner}
                            options={DELIVERY_PARTNER_NAMES.map((n) => ({ value: n, label: n }))}
                          />
                        </IosRow>
                        <IosRow label="Tracking ID">
                          <IosInput
                            label="Tracking ID"
                            placeholder="AWB number"
                            value={newTrackingId}
                            onChange={setNewTrackingId}
                          />
                        </IosRow>
                      </>
                    )}
                  </IosGroup>
                  {updateTracking && (
                    <div className="px-1">
                      <TrackingLink partner={newPartner} trackingId={newTrackingId} />
                    </div>
                  )}
                </div>

                {/* Notes (Optional) */}
                <IosGroup>
                  <IosRow label="Notes">
                    <div className="flex items-center justify-end gap-2">
                      <div className="min-w-0 flex-1">
                        <IosInput
                          label="Notes"
                          placeholder="Add a note for every car"
                          value={newTransitInfo}
                          onChange={setNewTransitInfo}
                        />
                      </div>
                      {newTransitInfo && (
                        <button
                          type="button"
                          aria-label="Clear notes"
                          onClick={() => setNewTransitInfo("")}
                          className="shrink-0 text-xs text-primary"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </IosRow>
                </IosGroup>
              </div>
            </div>
          </div>
        )}

        <DialogFooter className="flex flex-row items-center justify-between gap-2 border-t border-border pt-3 sm:justify-between">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onOpenChange(false)}
            className="text-muted-foreground hover:text-foreground"
            disabled={isSubmitting}
          >
            Cancel
          </Button>

          <Button
            type="button"
            size="sm"
            onClick={handleApply}
            disabled={isSubmitting || affected === 0}
            className="gap-1.5"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="size-3.5 animate-spin" /> Updating {affected} cars...
              </>
            ) : (
              <>
                <CheckCircle2 className="size-3.5" />
                {movesBack && confirmedBack === newStatus ? "Confirm: save" : "Save"} {affected} car
                {affected === 1 ? "" : "s"}
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>

      {/* Stacked over this dialog: a car added to an order still deserves the
          full wizard, and cancelling out of it leaves the order untouched. The
          batch it belongs to is filled in already. */}
      {newCarSeed && (
        <CarFormDialog
          open
          onOpenChange={(v) => {
            if (!v) setNewCarSeed(null);
          }}
          mode="add"
          initial={newCarSeed}
        />
      )}
    </Dialog>
  );
}
