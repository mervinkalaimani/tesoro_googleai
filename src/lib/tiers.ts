import { parseDMY } from "@/lib/format";

/**
 * What a free account gets, what a Pro one gets, and the two clocks between.
 *
 * Every rule about the tiers is here: which sections are Pro, how many cars a
 * free account may keep, when the subscription is about to end, and when a
 * collection that is over the line gets trimmed. The database enforces the
 * walls — the RLS insert policy and the sweep — and this is what the screen
 * says about them. Two places would drift, and the half that drifts is the one
 * that promises a date.
 */

export const FREE_CAR_LIMIT = 50;
/** What Plus buys: the free ceiling and another hundred on top of it. */
export const PLUS_EXTRA_CARS = 100;
export const PLUS_CAR_LIMIT = FREE_CAR_LIMIT + PLUS_EXTRA_CARS;

/** The two plans somebody can ask for. Free is not asked for; it is where you start. */
export type PaidPlan = "plus" | "pro";

/** How long a plan is bought for. The three the app shipped with. */
export type PlanTerm = "month" | "half" | "year";

/**
 * A length as it is stored, from a number of months.
 *
 * The three original names are kept for the lengths that have them, because
 * rows were written with them and an admin screen reads them back. Anything
 * else is the number, as text: the prices table decides what lengths exist, so
 * this has to be able to say "three" without a name being invented for it.
 */
export function termFromMonths(months: number): string {
  if (months === 1) return "month";
  if (months === 6) return "half";
  if (months === 12) return "year";
  return String(months);
}

/** And back. Anything unrecognised reads as one month rather than as nothing. */
export function monthsFromTerm(term: string | null | undefined): number {
  if (term === "month") return 1;
  if (term === "half") return 6;
  if (term === "year") return 12;
  const n = Number(term);
  return Number.isFinite(n) && n >= 1 ? Math.round(n) : 1;
}

/** What an account is on today. Free is where everybody starts. */
export type Plan = "free" | PaidPlan;

/**
 * Which plan an account is on, from its own row.
 *
 * The same three rules the database applies in tesoro_plan(): the owner is
 * always Pro, a plan with no start date never expires, and the last day it
 * works is pro_until rather than the day before. Both exist because the policy
 * cannot ask the browser and the screen should not wait for the database to
 * say what it can already see.
 */
export function planOf(p: TierFields | null | undefined, today: Date = new Date()): Plan {
  // A paid plan before a trial, deliberately: somebody who buys Plus halfway
  // through a trial is on Plus. Reading the trial first would quietly give
  // them Pro for the rest of the fortnight and take it away when it ended.
  const paid = paidPlanOf(p, today);
  if (paid !== "free") return paid;
  return trialDaysLeft(p, today) === null ? "free" : "pro";
}

/**
 * What this account has actually paid for, ignoring any trial.
 *
 * The ceiling is read off this rather than off the tier, and that is the whole
 * point of having two answers: a trial opens the Pro sections, and leaving the
 * car limit where it is means a trial that is not taken up cannot leave
 * somebody with cars to lose. tesoro_paid_plan() in the database.
 */
export function paidPlanOf(p: TierFields | null | undefined, today: Date = new Date()): Plan {
  if (p?.is_owner) return "pro";
  if (p?.is_pro && (p.pro_plan === "plus" || p.pro_plan === "pro")) {
    const until = parseDMY(p.pro_until);
    if (!until || wholeDays(today, until) >= 0) return p.pro_plan;
  }
  return "free";
}

/** The columns every tier question is answered from. */
export type TierFields = {
  is_pro?: boolean | null;
  is_owner?: boolean | null;
  pro_plan?: string | null;
  pro_until?: string | null;
  trial_started_on?: string | null;
};

/**
 * Days of trial left, counting today. Null when none is running.
 *
 * The day it starts counts as the first, so a trial started today has all
 * fifteen and one started fifteen days ago has none — which is the sixteenth
 * day, the one the account is free again on. Nothing expires it: the
 * arithmetic stops saying Pro, the same way the database does.
 */
export function trialDaysLeft(
  p: { trial_started_on?: string | null } | null | undefined,
  today: Date = new Date(),
): number | null {
  const over = trialOverOn(p);
  if (!over) return null;
  const left = wholeDays(today, over);
  return left > 0 ? left : null;
}

/** The first day a trial does not work. Null when there never was one. */
export function trialOverOn(
  p: { trial_started_on?: string | null } | null | undefined,
): Date | null {
  const start = parseDMY(p?.trial_started_on);
  if (!start) return null;
  return new Date(start.getFullYear(), start.getMonth(), start.getDate() + TRIAL_DAYS);
}

/** The last day it does work — what a date on the screen should say. */
export function trialLastDay(
  p: { trial_started_on?: string | null } | null | undefined,
): Date | null {
  const over = trialOverOn(p);
  if (!over) return null;
  return new Date(over.getFullYear(), over.getMonth(), over.getDate() - 1);
}

/**
 * Whether this account may start one.
 *
 * Once ever, and only while nothing better is running: the column is never
 * cleared, so it is both the start date and the record that a trial was used.
 */
export function canStartTrial(p: TierFields | null | undefined): boolean {
  return !p?.trial_started_on && planOf(p) === "free";
}

/** How many cars this plan may hold. Null is no ceiling. */
export function ceilingFor(plan: Plan): number | null {
  if (plan === "pro") return null;
  return plan === "plus" ? PLUS_CAR_LIMIT : FREE_CAR_LIMIT;
}

export type PlanPrice = {
  term: PlanTerm;
  /** What it is called on the button. */
  label: string;
  /** Rupees, whole. */
  price: number;
  months: number;
};

/**
 * What each plan costs, by how long it is bought for.
 *
 * Monthly first, and it is the only one the comparison shows: three prices in
 * a column somebody is still deciding between two plans in is three decisions
 * at once. The longer terms are the second question, asked once the plan is
 * chosen.
 */
export const PLAN_PRICES: Record<PaidPlan, PlanPrice[]> = {
  plus: [
    { term: "month", label: "Monthly", price: 49, months: 1 },
    { term: "half", label: "6 months", price: 249, months: 6 },
    { term: "year", label: "A year", price: 499, months: 12 },
  ],
  pro: [
    { term: "month", label: "Monthly", price: 99, months: 1 },
    { term: "half", label: "6 months", price: 499, months: 6 },
    { term: "year", label: "A year", price: 999, months: 12 },
  ],
};

/** The monthly price, which is the one the comparison prints. */
export function monthlyPrice(plan: PaidPlan): number {
  return PLAN_PRICES[plan][0]!.price;
}

/**
 * What a longer term saves against paying monthly, in rupees.
 *
 * Worked out rather than written down, so a price change cannot leave a saving
 * behind claiming something that is no longer true. Zero or less is no saving,
 * and the screen says nothing rather than "save ₹0".
 */
export function savingVsMonthly(plan: PaidPlan, term: PlanTerm): number {
  const option = PLAN_PRICES[plan].find((p) => p.term === term);
  if (!option || option.months < 2) return 0;
  return Math.max(0, monthlyPrice(plan) * option.months - option.price);
}
/**
 * Card scans a month, by tier. Null is no limit.
 *
 * Every scan spends an API key, so the database counts them — tesoro_claim_scan()
 * — and this is only what the screen says about it. A scanner nobody free may
 * touch was a feature most people never saw; ten a month is enough to find out
 * whether it is worth paying for.
 */
export const SCANS_PER_MONTH: Record<Plan, number | null> = {
  free: 10,
  plus: 20,
  pro: null,
};

/** How many scans are left this month. Null is unlimited; 0 is none. */
export function scansLeft(
  p: (TierFields & { scan_month?: string | null; scans_used?: number | null }) | null | undefined,
  today: Date = new Date(),
): number | null {
  const allowance = SCANS_PER_MONTH[planOf(p, today)];
  if (allowance === null) return null;
  // A count from another month is a count of nothing: the database zeroes it
  // on the next claim, and showing it until then would be showing last month's.
  const month = parseDMY(p?.scan_month ?? null);
  const stale =
    !month || month.getMonth() !== today.getMonth() || month.getFullYear() !== today.getFullYear();
  const used = stale ? 0 : (p?.scans_used ?? 0);
  return Math.max(0, allowance - used);
}

/**
 * What a card payment adds on top, as a percentage.
 *
 * The gateway takes a cut of every transaction, and the plan prices are what
 * the plan is worth rather than what the card costs. Paying directly is the
 * way round it, which is why that way is offered beside this one rather than
 * buried.
 *
 * Lives here, with no React and no browser in sight, because the server works
 * out the real amount from it and the screen only says what the server will
 * charge. Two copies of a percentage is how a receipt stops matching a price.
 */
export const GATEWAY_FEE_PCT = 2;

/** The most an admin can set the card fee to: a typo of 20 for 2 is caught, 200 is refused. */
export const MAX_GATEWAY_FEE_PCT = 20;

/** Whatever was stored or typed, as a usable percentage; the default when it is not one. */
export function cleanFeePct(v: unknown): number {
  const n = typeof v === "string" ? Number(v.trim()) : v;
  return typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= MAX_GATEWAY_FEE_PCT
    ? Math.round(n * 100) / 100
    : GATEWAY_FEE_PCT;
}

/** A price with the card fee on it, in whole rupees. The fee is the admin's setting; 2 until set. */
export function withGatewayFee(rupees: number, pct: number = GATEWAY_FEE_PCT): number {
  return Math.round(rupees * (1 + pct / 100));
}

/**
 * How long a sent receipt still means anything.
 *
 * "Receipt received" is true for a day or two and then stops being news: an
 * admin who was going to act on it has, and one who did not is not about to.
 * After this the screen forgets it and offers the upload again, so somebody
 * paying next month is not told their payment is already in hand.
 *
 * Twenty-five days rather than a month, so it has always lapsed before the
 * next monthly payment is due.
 */
export const RECEIPT_GOOD_FOR_DAYS = 25;

/** Whether a receipt is recent enough to still be worth showing. */
export function receiptInDate(
  p: { pay_receipt_at?: string | null } | null | undefined,
  today: Date = new Date(),
): boolean {
  const sent = parseDMY(p?.pay_receipt_at ?? null);
  if (!sent) return false;
  // No lower bound: a receipt dated an hour into the future is a clock that
  // is a little fast, not a receipt to throw away.
  return wholeDays(sent, today) <= RECEIPT_GOOD_FOR_DAYS;
}

/** Days of notice before Pro ends. */
export const EXPIRY_WARNING_DAYS = 5;
/** How long a trial runs, counting the day it starts. tesoro_trial_days() in the database. */
export const TRIAL_DAYS = 15;
/** The last days of a trial, when the screen starts asking for a decision. */
export const TRIAL_REMIND_DAYS = 2;
/** Days between dropping to free over the limit and the trim. */
export const TRIM_GRACE_DAYS = 15;

/** The sections Pro pays for. Prefixes — `/orders/9` is `/orders`. */
export const PRO_PATHS = [
  "/favourites",
  "/collection",
  "/duplicates",
  "/habits",
  "/sellers",
  "/orders",
  "/preorders",
] as const;

/**
 * Whether this route is behind Pro.
 *
 * Exact match or a path segment below it, never a bare `startsWith`. Every
 * section here is listed on its own — `/preorders` is Pro because it is in the
 * list, not because `/orders` happens to be a prefix of it. A bare prefix test
 * would also lock a future `/ordersomething`, which nobody put there.
 */
export function isProPath(pathname: string): boolean {
  return under(PRO_PATHS, pathname);
}

/**
 * The paid sections Plus opens as well.
 *
 * Plus was a bigger shelf and nothing else, which made it the plan nobody
 * could name a reason for. My Orders is the reason: what you have bought and
 * what is still on its way, which is what somebody with a hundred and fifty
 * cars actually wants to look at. The rest stays Pro.
 */
export const PLUS_PATHS = ["/orders"] as const;

/** Whether this plan opens that route. A route nobody paid for is open. */
export function planOpensPath(plan: Plan, pathname: string): boolean {
  if (plan === "pro") return true;
  if (!isProPath(pathname)) return true;
  return plan === "plus" && under(PLUS_PATHS, pathname);
}

/** The cheapest plan that opens a route, or null when it is open to everyone. */
export function planForPath(pathname: string): PaidPlan | null {
  if (!isProPath(pathname)) return null;
  return under(PLUS_PATHS, pathname) ? "plus" : "pro";
}

/** Whether a plan is the one asked for or better. free < plus < pro. */
export function planIncludes(plan: Plan, need: PaidPlan): boolean {
  return plan === "pro" || plan === need;
}

/** Exact match or a path segment below it, never a bare `startsWith`. */
function under(paths: readonly string[], pathname: string): boolean {
  return paths.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

export type ProState =
  /** Pro with no end date — the accounts that predate the tiers. */
  "comped" | "active" | "expiring" | "lapsed";

export type ProStatus = {
  state: ProState;
  /** Days until Pro ends, inclusive of the last day. Null when nothing is counting. */
  daysLeft: number | null;
};

/**
 * Where a subscription stands today.
 *
 * `pro_until` is the last day it works, not the first day it does not: a
 * subscription that reads "until 6 November" is still Pro all of the 6th. That
 * is the off-by-one this whole file exists to have in one place.
 */
export function proStatus(
  profile: { is_pro?: boolean | null; pro_until?: string | null } | null | undefined,
  today: Date = new Date(),
): ProStatus {
  if (!profile?.is_pro) return { state: "lapsed", daysLeft: null };
  const until = parseDMY(profile.pro_until);
  if (!until) return { state: "comped", daysLeft: null };
  const daysLeft = wholeDays(today, until);
  if (daysLeft < 0) return { state: "lapsed", daysLeft };
  if (daysLeft <= EXPIRY_WARNING_DAYS) return { state: "expiring", daysLeft };
  return { state: "active", daysLeft };
}

export type TrimWarning = {
  /** The day the excess is archived. */
  on: Date;
  /** Days until then. 0 is today; negative means the sweep has not run yet. */
  daysLeft: number;
  /** How many cars go. Never below 1 — no warning is shown without one. */
  goes: number;
};

/**
 * The countdown on a free collection that is over the limit.
 *
 * Null unless there is something to say: no clock running, or already down to
 * the limit. The clock is the database's — `over_limit_since` is set by the
 * sweep and cleared by it — so this only reads it.
 */
export function trimWarning(
  overLimitSince: string | null | undefined,
  liveCars: number,
  today: Date = new Date(),
): TrimWarning | null {
  const started = parseDMY(overLimitSince);
  if (!started) return null;
  const goes = liveCars - FREE_CAR_LIMIT;
  if (goes < 1) return null;
  const on = new Date(started);
  on.setDate(on.getDate() + TRIM_GRACE_DAYS);
  return { on, daysLeft: wholeDays(today, on), goes };
}

/**
 * Whole days from one date to another, counting calendar days rather than
 * 24-hour spans.
 *
 * Not `daysBetween` from format.ts, which floors: these are two local midnights
 * and an hour's drift between them — a clock change, or a Date built in one
 * offset and compared in another — turns 24 hours into 23 and a day into none.
 * Rounding cannot be wrong by less than twelve hours.
 */
function wholeDays(from: Date, to: Date): number {
  const a = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  const b = new Date(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}
