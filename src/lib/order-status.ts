import { normaliseStatus, styleFor } from "@/lib/status";

/**
 * The shipment's pill colour. It is the app's one status palette (`styleFor`), the same as Cars Due
 * and the car pages, so a status is the same colour wherever it is seen; a delivered shipment is In Hand.
 */
export function statusTone(status: string, delivered: boolean): string {
  return styleFor(delivered ? "In Hand" : status);
}

export function statusLabel(status: string, delivered: boolean): string {
  if (delivered) return "Delivered";
  return normaliseStatus(status) || status;
}
