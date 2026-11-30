import { MoreHorizontal, Pencil, RefreshCw } from "lucide-react";

import { useCarDrawer } from "@/components/car-details-drawer";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { Diecast } from "@/lib/types";

/**
 * Update order and Update status for a group of cars: one order's, one
 * shipment's, or everything from a seller.
 *
 * The two dialogs already exist and take an ID or a list of cars; this is only
 * the way to reach them from a row that stands for several cars.
 */
export function useGroupActions({
  cars,
  id,
  field = "orderId",
  seller,
}: {
  cars: Diecast[];
  /** The order or shipment this group is, when it is one. */
  id?: string;
  field?: "orderId" | "shippingId";
  /** The seller this group is, when it is one. */
  seller?: string;
}) {
  const { openBatch, openStatus, openSeller } = useCarDrawer();
  // A seller's row is one order only if every car shares it.
  const ids = [...new Set(cars.map((c) => (c[field] || "").trim()).filter(Boolean))];
  const target = id && id !== "—" ? id : ids.length === 1 ? ids[0] : "";
  return {
    /** Which order a tap goes to; with several it opens the seller's page, which lists them. */
    updateOrder: target
      ? () => openBatch(target, field)
      : seller
        ? () => openSeller(seller)
        : undefined,
    several: !target && ids.length > 1,
    updateStatus: cars.length ? () => openStatus(cars) : undefined,
  };
}

/** A "⋯" menu with both, for a table row. */
export function GroupActionsMenu(props: Parameters<typeof useGroupActions>[0]) {
  const a = useGroupActions(props);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Update order or status"
          onClick={(e) => e.stopPropagation()}
          className="grid size-7 cursor-pointer place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <MoreHorizontal className="size-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
        <DropdownMenuItem disabled={!a.updateOrder} onSelect={() => a.updateOrder?.()}>
          <Pencil className="size-4" />
          {a.several ? "Update order… (pick one)" : "Update order"}
        </DropdownMenuItem>
        <DropdownMenuItem disabled={!a.updateStatus} onSelect={() => a.updateStatus?.()}>
          <RefreshCw className="size-4" />
          Update status
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The same two as buttons, for the inside of an open group. */
export function GroupActionButtons(props: Parameters<typeof useGroupActions>[0]) {
  const a = useGroupActions(props);
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={!a.updateOrder}
        onClick={(e) => {
          e.stopPropagation();
          a.updateOrder?.();
        }}
        className="h-8 cursor-pointer gap-1.5 rounded-full"
      >
        <Pencil className="size-3.5" />
        Update order
      </Button>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={!a.updateStatus}
        onClick={(e) => {
          e.stopPropagation();
          a.updateStatus?.();
        }}
        className="h-8 cursor-pointer gap-1.5 rounded-full"
      >
        <RefreshCw className="size-3.5" />
        Update status
      </Button>
    </div>
  );
}
