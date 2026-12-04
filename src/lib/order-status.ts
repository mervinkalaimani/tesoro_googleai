import { normaliseStatus } from "@/lib/status";

/** One colour for each stage a shipment can be in, so the pill says which at a glance. */
const TONES = {
  delivered:
    "border-emerald-600/50 bg-emerald-500/15 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-400",
  "In Transit":
    "border-blue-600/50 bg-blue-500/15 text-blue-800 dark:border-blue-500/40 dark:bg-blue-500/10 dark:text-blue-400",
  Ordered:
    "border-violet-600/50 bg-violet-500/15 text-violet-800 dark:border-violet-500/40 dark:bg-violet-500/10 dark:text-violet-400",
  "On Hold":
    "border-amber-600/50 bg-amber-500/20 text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-400",
  PO: "border-rose-600/50 bg-rose-500/15 text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-400",
} as const;

const OTHER =
  "border-slate-500/50 bg-slate-500/15 text-slate-800 dark:border-slate-400/40 dark:bg-slate-400/10 dark:text-slate-300";

/** Colour the status pill by what the shipment is actually doing. */
export function statusTone(status: string, delivered: boolean): string {
  if (delivered) return TONES.delivered;
  const s = normaliseStatus(status);
  return s in TONES ? TONES[s as keyof typeof TONES] : OTHER;
}

export function statusLabel(status: string, delivered: boolean): string {
  if (delivered) return "Delivered";
  return normaliseStatus(status) || status;
}
