/**
 * What's new, twice: a window with the latest build the first time the app opens
 * after an update, and the whole list in Settings.
 *
 * Only the newest build, never the history: whoever missed three builds wants to
 * know where things stand now, and Settings has the rest behind "View all".
 */
import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useTourSettled } from "@/components/feature-tour";
import { useAuth } from "@/lib/auth-store";
import { cn } from "@/lib/utils";
import {
  LATEST_BUILD,
  readSeen,
  releasesFor,
  releasesSince,
  stamp,
  writeSeen,
  type Release,
} from "@/lib/whats-new";

export function WhatsNewModal() {
  const { isAdmin } = useAuth();
  // Waits for the first-visit tour, so the two never open over each other.
  const tourSettled = useTourSettled();
  const [open, setOpen] = useState(false);
  const latest = releasesFor(isAdmin)[0];

  useEffect(() => {
    if (tourSettled && latest && releasesSince(readSeen()).length > 0) setOpen(true);
  }, [tourSettled, latest]);

  const close = () => {
    writeSeen(LATEST_BUILD);
    setOpen(false);
  };

  if (!latest) return null;
  return (
    <Dialog open={open} onOpenChange={(v) => !v && close()}>
      <DialogContent className="max-h-[min(36rem,calc(100svh-3rem))] gap-0 overflow-hidden p-0 sm:max-w-md">
        <div className="border-b border-border/60 px-5 pb-3 pt-5">
          <DialogTitle className="text-lg font-bold tracking-tight">What&apos;s new</DialogTitle>
          <DialogDescription className="mt-0.5 text-xs">
            Build {latest.build} · {stamp(latest.at)}
          </DialogDescription>
        </div>
        <div className="min-h-0 overflow-y-auto px-5 py-4">
          <ChangeList release={latest} />
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-border/60 px-5 py-3">
          <Button asChild variant="ghost" size="sm" onClick={close}>
            <Link to="/settings" search={{ tab: "whats_new" }}>
              View all
            </Link>
          </Button>
          <Button size="sm" className="rounded-full px-5" onClick={close}>
            Got it
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Every build, for the Settings page. */
export function WhatsNewList() {
  const { isAdmin } = useAuth();
  return (
    <div className="space-y-4">
      {releasesFor(isAdmin).map((r) => (
        <div
          key={r.build}
          className="rounded-2xl border border-border/80 bg-card px-4 py-3.5 shadow-xs"
        >
          <ReleaseBlock release={r} />
        </div>
      ))}
    </div>
  );
}

function ReleaseBlock({ release }: { release: Release }) {
  return (
    <div>
      <h3 className="text-sm font-semibold text-foreground">Build {release.build}</h3>
      <ChangeList release={release} className="mt-2" />
    </div>
  );
}

function ChangeList({ release, className }: { release: Release; className?: string }) {
  return (
    <ul className={cn("space-y-1.5", className)}>
      {release.changes.map((c, i) => (
        <li key={i} className="flex gap-2">
          <span
            aria-hidden="true"
            className={cn(
              "mt-1.5 size-1.5 shrink-0 rounded-full",
              c.key ? "bg-primary" : "bg-muted-foreground/40",
            )}
          />
          <span
            className={cn(
              "text-xs leading-relaxed",
              c.key ? "font-medium text-foreground" : "text-muted-foreground",
            )}
          >
            {c.text}
          </span>
        </li>
      ))}
    </ul>
  );
}
