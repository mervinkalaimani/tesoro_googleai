import { isIso } from "@/lib/status";
import { Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { ChevronRight, Eye, EyeOff, Settings, Sparkles, Table, Wrench, X } from "lucide-react";
import { MorphIcon } from "@/components/motion";

import { openProDialog } from "@/components/pro-dialog";
import { paidPlanOf } from "@/lib/tiers";
import { TierAvatar } from "@/components/tier-avatar";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { UserMenu } from "@/components/user-menu";
import { PersonaPicker } from "@/components/persona-picker";
import { usePersona } from "@/lib/persona";
import { useCars } from "@/lib/cars-store";
import { useAuth, fullName } from "@/lib/auth-store";
import { useApp } from "@/lib/store";
import { filterRows } from "@/lib/search";
import { inrFull } from "@/lib/format";

/** "Mervin Kalaimani" -> "MK"; a single name gives one letter. */
function initialsOf(name: string, fallback: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return (fallback.trim()[0] || "?").toUpperCase();
  if (parts.length === 1) return parts[0][0].toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/**
 * The avatar in the top bar's corner. A bare face, no label: on a desktop it
 * opens the account dropdown, on a phone the menu sheet that used to hang off
 * the bottom bar.
 */
export function AccountButton() {
  return (
    <>
      <span className="hidden md:inline-flex">
        <UserMenu />
      </span>
      <span className="inline-flex md:hidden">
        <MobileAccountMenu />
      </span>
    </>
  );
}

function MobileAccountMenu() {
  const [menuOpen, setMenuOpen] = useState(false);
  const { profile, isAdmin, isOwner, isGuest, isPro } = useAuth();
  const { hideInvestment, setHideInvestment, query } = useApp();
  const { persona, enabled: personasOn } = usePersona();
  const allCars = useCars();
  const [localReveal, setLocalReveal] = useState(false);

  const name = fullName(profile);
  const display = name || profile?.email_id || "Signed in";

  // ISO rows are wishlist entries, not cars owned — the same exclusion the
  // sidebar's totals make.
  const stats = useMemo(() => {
    const rows = filterRows(allCars, query).filter((r) => !isIso(r.status));
    return {
      total: rows.length,
      spent: rows.reduce((s, r) => s + (r.spent || 0), 0),
    };
  }, [allCars, query]);

  const hidden = hideInvestment && !localReveal;
  const close = () => setMenuOpen(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setMenuOpen(true)}
        aria-label={`Menu — signed in as ${display}`}
        aria-expanded={menuOpen}
        className="size-9 rounded-full outline-none ring-offset-background transition-transform active:scale-95 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 shrink-0 flex items-center justify-center"
      >
        <TierAvatar
          url={profile?.avatar_url}
          initials={initialsOf(name, display)}
          className="size-9 border border-border"
          fallbackClassName="bg-muted text-xs font-semibold"
        />
      </button>

      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetContent
          side="bottom"
          hideClose
          className="max-h-[85svh] overflow-y-auto rounded-t-[2.5rem] border-t border-border bg-background/92 p-4 backdrop-blur-2xl pb-[max(2rem,calc(env(safe-area-inset-bottom)+1rem))]"
        >
          <SheetHeader className="sr-only">
            <SheetTitle>Menu</SheetTitle>
          </SheetHeader>

          {/* 1. User Details */}
          <div className="flex items-center gap-3.5 card-elevated p-3.5">
            <TierAvatar
              url={profile?.avatar_url}
              initials={initialsOf(name, display)}
              className="size-12 border border-border shadow-xs"
              fallbackClassName="bg-muted text-sm font-semibold"
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="truncate text-sm font-semibold text-foreground">{display}</span>
                {isOwner && (
                  <span className="shrink-0 rounded-full border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-xs font-medium text-primary">
                    Owner
                  </span>
                )}
                {!isOwner && isAdmin && (
                  <span className="shrink-0 rounded-full border border-sky-500/30 bg-sky-500/10 px-1.5 py-0.5 text-xs font-medium text-sky-500">
                    Admin
                  </span>
                )}
                {isGuest && (
                  <span className="shrink-0 rounded-full border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-xs font-medium text-amber-500">
                    Demo
                  </span>
                )}
              </div>
              {profile?.email_id && (
                <div className="truncate text-xs text-muted-foreground">{profile.email_id}</div>
              )}
            </div>
            <SheetClose
              aria-label="Close"
              className="grid size-8 shrink-0 cursor-pointer place-items-center self-start rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <X className="size-4" />
            </SheetClose>
          </div>

          {/* The same offer the sidebar makes, in the only place a phone has
              a sidebar: under the name, above everything it is not unlocking. */}
          {paidPlanOf(profile) !== "pro" && !isGuest && (
            <button
              type="button"
              onClick={() => {
                close();
                openProDialog();
              }}
              className="group/pro relative mt-2.5 block w-full rounded-2xl text-left"
            >
              <span aria-hidden className="pro-sheen pointer-events-none absolute inset-0" />
              <span className="relative flex items-center gap-2.5 rounded-2xl px-3.5 py-3 transition-colors group-hover/pro:bg-muted/40">
                <Sparkles className="size-4 shrink-0 text-primary" />
                <span className="min-w-0 flex-1 truncate text-sm font-semibold">Subscribe now</span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
              </span>
            </button>
          )}

          {/* 2. Cars list & Cost details */}
          <div className="mt-3 grid grid-cols-2 gap-2.5">
            <Link
              to="/inventory"
              onClick={close}
              className="group block card-elevated p-3.5 transition-colors hover:bg-primary/[0.06] active:scale-[0.98]"
            >
              <div className="flex items-center justify-between">
                <div className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Cars list
                </div>
                <Table className="size-3.5 text-muted-foreground transition-colors group-hover:text-primary" />
              </div>
              <div className="text-display mt-1 text-xl font-bold tabular-nums text-foreground">
                {stats.total.toLocaleString()}
              </div>
              <div className="mt-0.5 text-xs text-muted-foreground">View diecast inventory</div>
            </Link>

            <div className="card-elevated p-3.5">
              <div className="flex items-center justify-between gap-1">
                <div className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Cost details
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  className="-mr-1 size-6 shrink-0"
                  onClick={() => {
                    if (hideInvestment) setLocalReveal((v) => !v);
                    else setHideInvestment(true);
                  }}
                  aria-label={hidden ? "Show cost details" : "Hide cost details"}
                >
                  <MorphIcon
                    on={hidden}
                    off={<Eye className="size-3.5" />}
                    onIcon={<EyeOff className="size-3.5" />}
                  />
                </Button>
              </div>
              <div className="text-display mt-1 truncate text-xl font-bold tabular-nums text-foreground">
                {hidden ? "••••••" : inrFull(stats.spent)}
              </div>
              <div className="mt-0.5 text-xs text-muted-foreground">Total spent on cars</div>
            </div>
          </div>

          {/* Personas are for testing only: with the picker off there is nothing to put in a frame. */}
          {personasOn && (
            <div className="mt-2.5 card-elevated px-3.5 py-3">
              <PersonaPicker />
            </div>
          )}

          {isAdmin && persona === "admin" && (
            <Link
              to="/settings"
              search={{ tab: "advanced" }}
              onClick={close}
              className="group mt-2.5 flex items-center gap-3.5 card-elevated px-3.5 py-3 transition-colors hover:bg-primary/[0.06] active:scale-[0.98]"
            >
              <div className="flex size-8 shrink-0 items-center justify-center rounded-[10px] bg-primary/12 text-primary">
                <Wrench className="size-4" />
              </div>
              <span className="min-w-0 flex-1 text-sm font-semibold text-primary">
                Admin Console
              </span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
            </Link>
          )}

          {/* 3. Settings */}
          <div className="mt-3 overflow-hidden card-elevated">
            <Link
              to="/settings"
              onClick={close}
              className="group flex w-full items-center gap-3.5 px-4 py-3.5 text-left transition-colors hover:bg-primary/[0.06] active:bg-muted/60"
            >
              <div className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground transition-colors group-hover:bg-primary/10 group-hover:text-primary">
                <Settings className="size-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium text-foreground">Settings</div>
                <div className="text-xs text-muted-foreground">
                  Account, display, notifications &amp; admin controls
                </div>
              </div>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground/50 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
            </Link>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
